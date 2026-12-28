"""Lectures de l'arbre pour l'affichage : personnes, événements de toute la base, recherche. La fiche complète d'une personne : `fiche`."""

from datetime import date

from rapprochement.texte import neutraliser

RECHERCHE_MAX = 50
_CARTE = "id, ref, nom, prenoms, sexe, branche, naissance, signe_naissance, lieu_naissance, deces, signe_deces, deces_connu"


def trouver(connexion, ref: str) -> int:
    """Personne d'une adresse « fichier-identifiant » ; celle de n'importe laquelle de ses fiches réunies convient."""
    fichier, _, xref = ref.partition("-")
    ligne = connexion.execute("SELECT personne FROM individus WHERE fichier = ? AND xref = ?",
                              (int(fichier), f"@{xref}@")).fetchone() if fichier.isdecimal() and len(fichier) < 10 else None
    if not ligne:
        raise LookupError("Personne inconnue dans la base actuelle")
    return ligne[0]


def centrale(connexion, designation: tuple[int, str] | None) -> str | None:
    """Personne centrale par défaut : celle désignée, sinon un descendant récent du couple de jonction, sinon la première du fichier."""
    trouvee = designation and connexion.execute(
        "SELECT ref FROM personnes WHERE id = (SELECT personne FROM individus WHERE fichier = ? AND xref = ?)", designation).fetchone()
    trouvee = trouvee or connexion.execute("SELECT ref FROM personnes ORDER BY branche <> 0, id LIMIT 1").fetchone()
    return trouvee[0] if trouvee else None


def est_vivant(ligne, seuil_vivant: int) -> bool:
    """Vivant présumé : sans décès ni inhumation, et né (ou estimé né) il y a moins de `seuil_vivant` ans."""
    return not ligne["deces_connu"] and ligne["naissance"] is not None and date.today().year - ligne["naissance"] < seuil_vivant


def _carte(ligne, seuil_vivant: int) -> dict:
    d = {c: ligne[c] for c in ("ref", "nom", "prenoms", "sexe", "branche", "naissance", "signe_naissance", "lieu_naissance", "deces",
                               "signe_deces")}
    d["vivant"] = est_vivant(ligne, seuil_vivant)
    d["deces_connu"] = bool(ligne["deces_connu"])
    return d


def par_paquets(connexion, sql: str, numeros) -> list:
    """Requête « … IN (?) » sur une liste de numéros, par paquets."""
    numeros, lignes = list(numeros), []
    for k in range(0, len(numeros), 500):
        paquet = numeros[k:k + 500]
        lignes += connexion.execute(sql.replace("(?)", f"({','.join('?' * len(paquet))})"), paquet).fetchall()
    return lignes


def toutes(connexion, seuil_vivant: int) -> dict[int, dict]:
    return {li["id"]: _carte(li, seuil_vivant) for li in connexion.execute(f"SELECT {_CARTE} FROM personnes")}


def annees(connexion) -> dict[str, int] | None:
    """Pour la frise : première naissance, et début de l'échelle. Celle-ci laisse de côté les quelques personnes les plus anciennes (1 sur 200),
    qui prendraient à elles seules le quart de la piste."""
    naissances = "FROM personnes WHERE naissance IS NOT NULL"
    premiere, nombre = connexion.execute(f"SELECT min(naissance), count(*) {naissances}").fetchone()
    if not nombre:
        return None
    debut = connexion.execute(f"SELECT naissance {naissances} ORDER BY naissance LIMIT 1 OFFSET ?", (nombre // 200,)).fetchone()[0]
    return {"premiere": premiere, "debut": max(premiere, debut // 10 * 10)}


def cartes(connexion, personnes, seuil_vivant: int) -> dict[int, dict]:
    return {li["id"]: _carte(li, seuil_vivant) for li in par_paquets(connexion, f"SELECT {_CARTE} FROM personnes WHERE id IN (?)", personnes)}


# --- Carte ------------------------------------------------------------------------------------------

def lieux(connexion) -> list:
    return connexion.execute("SELECT id, commune, code, departement, pays, latitude, longitude FROM lieux ORDER BY id").fetchall()


def evenements(connexion):
    """Tous les événements, ceux d'une personne puis ceux d'un couple."""
    champs = "e.type, e.debut, e.fin, e.precision, e.lieu"
    yield from connexion.execute(f"SELECT i.personne, NULL AS couple, {champs} FROM evenements e JOIN individus i ON i.id = e.individu")
    yield from connexion.execute(f"SELECT NULL AS personne, u.couple, {champs} FROM evenements e JOIN unions u ON u.id = e.union_id")


def metiers(connexion) -> list[tuple[int, str]]:
    return connexion.execute("SELECT i.personne, e.valeur FROM evenements e JOIN individus i ON i.id = e.individu WHERE e.type = 'OCCU' ORDER BY e.id").fetchall()


# --- Recherche --------------------------------------------------------------------------------------

def rechercher(connexion, texte: str, seuil_vivant: int) -> list[dict]:
    """Chaque mot est le début d'un prénom, d'un nom ou d'une commune de naissance. D'abord ceux dont les mots sont des noms ou prénoms
    entiers, puis les plus récents."""
    mots = neutraliser(texte).split()[:8]
    if not mots:
        return []
    demande = " AND ".join(f'"{m}"*' for m in mots)
    entiers = " + ".join("((' ' || r.nom || ' ' || r.prenoms || ' ') LIKE ?)" for _ in mots)
    lignes = connexion.execute(
        f"SELECT {', '.join('p.' + c for c in _CARTE.split(', '))} FROM recherche r JOIN personnes p ON p.id = r.rowid WHERE recherche MATCH ? "
        f"ORDER BY {entiers} DESC, p.naissance DESC, p.id LIMIT {RECHERCHE_MAX}", (demande, *(f"% {m} %" for m in mots)))
    return [_carte(li, seuil_vivant) for li in lignes]
