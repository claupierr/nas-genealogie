"""Choix de l'utilisateur : fichiers et branches, fusions, valeurs retenues, lieux corrigés, écritures regroupées, personne centrale, réglages.

Une personne y est désignée par une `reference` : son fichier, son identifiant dans ce fichier, et son identité (nom, dates, parents),
qui permet de la retrouver si le logiciel renumérote ses exports. `version` augmente à chaque choix qui demande de refaire les calculs.
"""

import json
import sqlite3
from pathlib import Path

SCHEMA = """
CREATE TABLE IF NOT EXISTS meta (cle TEXT PRIMARY KEY, valeur TEXT NOT NULL) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS fichiers (id INTEGER PRIMARY KEY, nom TEXT NOT NULL UNIQUE, branche TEXT NOT NULL,
    ignore INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS personnes (id INTEGER PRIMARY KEY, fichier INTEGER NOT NULL, xref TEXT NOT NULL, identite TEXT NOT NULL,
    UNIQUE (fichier, xref));
CREATE TABLE IF NOT EXISTS rapprochements (a INTEGER NOT NULL, b INTEGER NOT NULL, meme INTEGER NOT NULL, PRIMARY KEY (a, b)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS valeurs (personne INTEGER NOT NULL, champ TEXT NOT NULL, PRIMARY KEY (personne, champ)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS lieux (cle TEXT PRIMARY KEY, latitude REAL, longitude REAL) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS regroupements (domaine TEXT NOT NULL, variante TEXT NOT NULL, vers TEXT, PRIMARY KEY (domaine, variante)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS reglages (cle TEXT PRIMARY KEY, valeur TEXT NOT NULL) WITHOUT ROWID;
INSERT OR IGNORE INTO meta VALUES ('version', '0');
"""
REGLAGES_DEFAUT = {"seuil_vivant": 105, "fratries": False, "conjoints": True,
                   "distance_min": 10}  # carte
_BORNES = {"seuil_vivant": (80, 130, "Seuil des vivants présumés : de 80 à 130 ans"), "distance_min": (1, 500, "Distance minimale : de 1 à 500 km")}


def ouvrir(chemin: Path) -> sqlite3.Connection:
    chemin.parent.mkdir(parents=True, exist_ok=True)
    connexion = sqlite3.connect(chemin, check_same_thread=False)
    connexion.row_factory = sqlite3.Row
    connexion.executescript(SCHEMA)
    _retirer_teintes(connexion)
    return connexion


def _retirer_teintes(connexion) -> None:
    """Jusqu'à la version 1.1, chaque fichier avait une couleur, obligatoire : tant que la colonne existe, aucun fichier ne peut plus s'ajouter."""
    def presente() -> bool:
        return any(c["name"] == "teinte" for c in connexion.execute("PRAGMA table_info(fichiers)"))

    if presente():
        with connexion:
            connexion.execute("BEGIN IMMEDIATE")
            if presente():  # une autre page a pu le faire à l'instant
                connexion.execute("ALTER TABLE fichiers DROP COLUMN teinte")


def version(connexion) -> int:
    return int(connexion.execute("SELECT valeur FROM meta WHERE cle = 'version'").fetchone()[0])


def _nouvelle_version(connexion) -> None:
    connexion.execute("UPDATE meta SET valeur = CAST(valeur AS INTEGER) + 1 WHERE cle = 'version'")


# --- Fichiers et branches ---------------------------------------------------------------------------

def fichiers(connexion) -> list[dict]:
    return [dict(ligne) for ligne in connexion.execute("SELECT * FROM fichiers ORDER BY id")]


def ajouter_fichier(connexion, nom: str) -> int:
    """Nouvelle branche, nommée d'après le fichier (« MOREL_export.ged » → « Morel »)."""
    branche = Path(nom).stem.replace("_", " ").split(" ")[0].capitalize() or nom
    return connexion.execute("INSERT INTO fichiers (nom, branche) VALUES (?, ?)", (nom, branche)).lastrowid


def renommer_fichier(connexion, fichier: int, nom: str) -> None:
    connexion.execute("UPDATE fichiers SET nom = ? WHERE id = ?", (nom, fichier))


def modifier_fichier(connexion, fichier: int, champs: dict) -> None:
    if not champs or not set(champs) <= {"branche", "ignore"}:
        raise ValueError("branche ou ignore attendus")
    if not connexion.execute("SELECT 1 FROM fichiers WHERE id = ?", (fichier,)).fetchone():
        raise LookupError("Fichier inconnu")
    if "branche" in champs:
        nom = champs["branche"].strip() if isinstance(champs["branche"], str) else ""
        if not 1 <= len(nom) <= 30:
            raise ValueError("Nom de branche : de 1 à 30 caractères")
        champs = {**champs, "branche": nom}
    if not isinstance(champs.get("ignore", False), bool):
        raise ValueError("ignore : vrai ou faux")
    with connexion:
        for champ, valeur in champs.items():
            connexion.execute(f"UPDATE fichiers SET {champ} = ? WHERE id = ?", (valeur, fichier))


# --- Personnes désignées par un choix ----------------------------------------------------------------

def designer(connexion, fichier: int, xref: str, identite: dict) -> int:
    connexion.execute("INSERT INTO personnes (fichier, xref, identite) VALUES (?, ?, ?) "
                      "ON CONFLICT (fichier, xref) DO UPDATE SET identite = excluded.identite",
                      (fichier, xref, json.dumps(identite, ensure_ascii=False)))
    return connexion.execute("SELECT id FROM personnes WHERE fichier = ? AND xref = ?", (fichier, xref)).fetchone()[0]


def designees(connexion) -> list[dict]:
    """Personnes utilisées par au moins un choix, avec leur identité."""
    centrale = lire_reglage(connexion, "centrale")
    lignes = connexion.execute(
        "SELECT * FROM personnes WHERE id IN (SELECT a FROM rapprochements UNION SELECT b FROM rapprochements "
        "UNION SELECT personne FROM valeurs) OR id = ? ORDER BY id", (centrale,))
    return [{**dict(ligne), "identite": json.loads(ligne["identite"])} for ligne in lignes]


def redesigner(connexion, personne: int, fichier: int, xref: str, identite: dict) -> None:
    """Rattache un choix à une autre fiche (export renuméroté). Si cette fiche était déjà désignée, les deux désignations n'en font qu'une."""
    autre = connexion.execute("SELECT id FROM personnes WHERE fichier = ? AND xref = ? AND id <> ?", (fichier, xref, personne)).fetchone()
    if autre:
        connexion.execute("UPDATE OR IGNORE valeurs SET personne = ? WHERE personne = ?", (personne, autre[0]))
        for a, b, meme in connexion.execute("SELECT a, b, meme FROM rapprochements WHERE ? IN (a, b)", (autre[0],)).fetchall():
            paire = sorted(personne if p == autre[0] else p for p in (a, b))
            if paire[0] != paire[1]:
                connexion.execute("INSERT OR IGNORE INTO rapprochements VALUES (?, ?, ?)", (*paire, meme))
        if lire_reglage(connexion, "centrale") == autre[0]:
            ecrire_reglage(connexion, "centrale", personne)
        _oublier(connexion, autre[0])
    connexion.execute("UPDATE personnes SET fichier = ?, xref = ?, identite = ? WHERE id = ?",
                      (fichier, xref, json.dumps(identite, ensure_ascii=False), personne))


def redesigner_toutes(connexion, fiches: dict[int, tuple[int, str, dict]], perdues: list[int]) -> None:
    """Fait suivre tous les choix à la numérotation d'une nouvelle base. Dans la transaction de l'appelant.

    Les anciens identifiants sont tous libérés d'abord : l'export a pu les donner à d'autres personnes. Un choix perdu garde le sien,
    marqué (« @I5@ 12 », l'espace étant impossible dans un identifiant) : il aide encore à retrouver la personne, sans désigner
    la fiche qui porte ce numéro aujourd'hui.
    """
    connexion.executemany("UPDATE personnes SET xref = xref || ' ' || id WHERE id = ? AND instr(xref, ' ') = 0", ((p,) for p in [*fiches, *perdues]))
    for personne, fiche in fiches.items():
        redesigner(connexion, personne, *fiche)


def _oublier(connexion, personne: int) -> None:
    connexion.execute("DELETE FROM rapprochements WHERE ? IN (a, b)", (personne,))
    connexion.execute("DELETE FROM valeurs WHERE personne = ?", (personne,))
    connexion.execute("DELETE FROM personnes WHERE id = ?", (personne,))


def rattacher(connexion, personne: int, fichier: int, xref: str, identite: dict) -> None:
    """Décision de l'utilisateur sur un choix orphelin."""
    if not connexion.execute("SELECT 1 FROM personnes WHERE id = ?", (personne,)).fetchone():
        raise LookupError("Choix inconnu")
    with connexion:
        redesigner(connexion, personne, fichier, xref, identite)
        _nouvelle_version(connexion)


def abandonner(connexion, personne: int) -> None:
    """Supprime tous les choix qui portent sur cette personne."""
    with connexion:
        if lire_reglage(connexion, "centrale") == personne:
            connexion.execute("DELETE FROM reglages WHERE cle = 'centrale'")
        _oublier(connexion, personne)
        _nouvelle_version(connexion)


# --- Fusions et valeurs retenues ---------------------------------------------------------------------

def decider(connexion, a: int, b: int, meme: bool | None) -> None:
    """Même personne, personnes différentes, ou décision retirée (None). Dans la transaction de l'appelant."""
    a, b = sorted((a, b))
    if meme is None:
        connexion.execute("DELETE FROM rapprochements WHERE a = ? AND b = ?", (a, b))
    else:
        connexion.execute("INSERT OR REPLACE INTO rapprochements VALUES (?, ?, ?)", (a, b, meme))
    _nouvelle_version(connexion)


def rapprochements(connexion) -> list[tuple[int, int, bool]]:
    return [(a, b, bool(meme)) for a, b, meme in connexion.execute("SELECT a, b, meme FROM rapprochements")]


def valeurs(connexion) -> list[tuple[int, str]]:
    """(personne désignée, champ) : pour ce champ, c'est la valeur du fichier de cette personne qui s'affiche."""
    return [tuple(ligne) for ligne in connexion.execute("SELECT personne, champ FROM valeurs")]


def retenir_valeur(connexion, personne: int, champ: str, rivales: list[int]) -> None:
    with connexion:
        for rivale in rivales:
            connexion.execute("DELETE FROM valeurs WHERE personne = ? AND champ = ?", (rivale, champ))
        connexion.execute("INSERT OR IGNORE INTO valeurs VALUES (?, ?)", (personne, champ))


# --- Lieux corrigés -----------------------------------------------------------------------------------

def lieux(connexion) -> dict[str, tuple[float, float] | None]:
    """Commune (clé de calculs/localisation) → position choisie ; None si elle est volontairement laissée hors de la carte."""
    return {cle: None if latitude is None else (latitude, longitude) for cle, latitude, longitude in connexion.execute("SELECT * FROM lieux")}


def corriger_lieux(connexion, corrections: list[dict]) -> None:
    """[{cle, point}] : point [latitude, longitude], « ecarte » pour laisser le lieu hors de la carte, ou null pour retirer la correction."""
    lignes = []
    for c in corrections:
        point = c.get("point")
        if point is not None and point != "ecarte":
            if not (isinstance(point, list) and len(point) == 2 and all(isinstance(x, int | float) and not isinstance(x, bool) for x in point)
                    and -90 <= point[0] <= 90 and -180 <= point[1] <= 180):
                raise ValueError("Position invalide")
        lignes.append((c["cle"], point))
    with connexion:
        for cle, point in lignes:
            if point is None:
                connexion.execute("DELETE FROM lieux WHERE cle = ?", (cle,))
            else:
                connexion.execute("INSERT OR REPLACE INTO lieux VALUES (?, ?, ?)", (cle, *((None, None) if point == "ecarte" else point)))


# --- Écritures regroupées ------------------------------------------------------------------------------

def regroupements(connexion, domaine: str) -> dict[str, str | None]:
    """Variante → valeur qui la représente ; None si l'utilisateur a décidé de les garder séparées."""
    return dict(connexion.execute("SELECT variante, vers FROM regroupements WHERE domaine = ? ORDER BY variante", (domaine,)))


def regrouper(connexion, domaine: str, decisions: list[tuple[str, str | None]]) -> None:
    with connexion:
        connexion.executemany("INSERT OR REPLACE INTO regroupements VALUES (?, ?, ?)", ((domaine, variante, vers) for variante, vers in decisions))


def oublier_regroupements(connexion, domaine: str, variantes: list[str]) -> None:
    with connexion:
        connexion.executemany("DELETE FROM regroupements WHERE domaine = ? AND variante = ?", ((domaine, v) for v in variantes))


# --- Réglages ----------------------------------------------------------------------------------------

def lire_reglage(connexion, cle: str):
    ligne = connexion.execute("SELECT valeur FROM reglages WHERE cle = ?", (cle,)).fetchone()
    return json.loads(ligne[0]) if ligne else REGLAGES_DEFAUT.get(cle)


def seuil_vivant(connexion) -> int:
    """Âge au-delà duquel une personne sans décès connu n'est plus présumée vivante."""
    return lire_reglage(connexion, "seuil_vivant")


def ecrire_reglage(connexion, cle: str, valeur) -> None:
    connexion.execute("INSERT OR REPLACE INTO reglages VALUES (?, ?)", (cle, json.dumps(valeur)))


def reglages(connexion) -> dict:
    return {cle: lire_reglage(connexion, cle) for cle in REGLAGES_DEFAUT}


def modifier_reglages(connexion, champs: dict) -> dict:
    for cle, valeur in champs.items():
        if cle in _BORNES:
            mini, maxi, message = _BORNES[cle]
            if isinstance(valeur, bool) or not isinstance(valeur, int) or not mini <= valeur <= maxi:
                raise ValueError(message)
        elif cle not in REGLAGES_DEFAUT or not isinstance(valeur, bool):
            raise ValueError(f"Réglage inconnu ou invalide : {cle}")
    with connexion:
        for cle, valeur in champs.items():
            ecrire_reglage(connexion, cle, valeur)
    return reglages(connexion)


def designation_centrale(connexion) -> tuple[int, str] | None:
    ligne = connexion.execute("SELECT fichier, xref FROM personnes WHERE id = ?", (lire_reglage(connexion, "centrale"),)).fetchone()
    return tuple(ligne) if ligne else None


def definir_centrale(connexion, personne: int) -> None:
    with connexion:
        ecrire_reglage(connexion, "centrale", personne)
