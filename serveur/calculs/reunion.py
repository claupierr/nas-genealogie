"""Réunion des fiches fusionnées en une personne : regroupement, valeurs affichées, désaccords entre fichiers."""

from collections import defaultdict
from typing import NamedTuple

from gedcom import dates


class Fait(NamedTuple):
    """Événement réduit à ce que l'arbre et les calculs utilisent."""
    date: str
    debut: str | None
    fin: str | None
    precision: str
    commune: str


class Membre(NamedTuple):
    individu: int
    fichier: int
    xref: str
    nom: str
    prenoms: str
    sexe: str
    faits: dict[str, Fait]  # BIRT, BAPM, DEAT, BURI


def regrouper(individus, paires) -> dict[int, int]:
    """Individu → plus petit individu de son groupe. Une fusion est transitive (A = B et B = C : une seule personne)."""
    chef = {i: i for i in individus}

    def racine(i: int) -> int:
        while chef[i] != i:
            chef[i] = chef[chef[i]]
            i = chef[i]
        return i

    for a, b in paires:
        a, b = sorted((racine(a), racine(b)))
        chef[b] = a
    return {i: racine(i) for i in chef}


def reference(membre: Membre) -> str:
    """Adresse d'une personne dans les pages : « 2-I12 » (fichier, identifiant sans @)."""
    return f"{membre.fichier}-{membre.xref.strip('@')}"


def _choisir(membres: list[Membre], retenues: dict[str, int], champ: str, lire):
    """Valeur du fichier retenu par l'utilisateur pour ce champ, sinon la première valeur non vide, dans l'ordre des fichiers."""
    ordre = sorted(membres, key=lambda m: m.individu != retenues.get(champ))
    return next((v for v in map(lire, ordre) if v), None)


def _fait_utile(membre: Membre, type_: str) -> Fait | None:
    fait = membre.faits.get(type_)
    return fait if fait and (fait.date or fait.commune) else None


SIGNES = {"approximative": "v", "intervalle": "v", "avant": "av", "apres": "ap"}  # sinon : année sûre


def _annee(principal: Fait | None, substitut: Fait | None, signe_substitut: str) -> tuple[int | None, str]:
    """Année et signe ; le baptême ou l'inhumation ne remplacent la date que si elle manque ou n'est qu'une borne."""
    for fait, signe in ((principal, ""), (substitut, signe_substitut)):
        if fait and fait.precision in dates.CONNUES:
            return dates.annee(dates.Bornes(*fait[1:4])), signe or SIGNES.get(fait.precision, "")
    for fait in (principal, substitut):
        if fait and fait.precision in ("avant", "apres"):
            return dates.annee(dates.Bornes(*fait[1:4])), SIGNES[fait.precision]
    return None, ""


def composer(membres: list[Membre], retenues: dict[str, int]) -> dict:
    """Personne affichée. `retenues` : champ (nom, prenoms, sexe, BIRT…) → individu dont la valeur est retenue."""
    faits = {t: _choisir(membres, retenues, t, lambda m, t=t: _fait_utile(m, t)) for t in ("BIRT", "BAPM", "DEAT", "BURI")}
    naissance, signe_naissance = _annee(faits["BIRT"], faits["BAPM"], "b")
    deces, signe_deces = _annee(faits["DEAT"], faits["BURI"], "i")
    return {
        "ref": reference(membres[0]),
        "nom": _choisir(membres, retenues, "nom", lambda m: m.nom) or "",
        "prenoms": _choisir(membres, retenues, "prenoms", lambda m: m.prenoms) or "",
        "sexe": _choisir(membres, retenues, "sexe", lambda m: m.sexe) or "",
        "naissance": naissance, "signe_naissance": signe_naissance,
        "lieu_naissance": next((f.commune for f in (faits["BIRT"], faits["BAPM"]) if f and f.commune), ""),
        "deces": deces, "signe_deces": signe_deces,
        "deces_connu": int(any(t in m.faits for m in membres for t in ("DEAT", "BURI", "CREM"))),
    }


def lire_membres(connexion, personne: int | None = None) -> dict[int, Membre]:
    """Individus de la base (ou d'une seule personne), avec leurs dates et lieux de naissance et de décès."""
    filtre, valeurs = ("WHERE individus.personne = ?", (personne,)) if personne else ("", ())
    faits: dict[int, dict[str, Fait]] = defaultdict(dict)
    for i, type_, *fait in connexion.execute(
            "SELECT individu, type, date, debut, fin, precision, COALESCE(commune, '') FROM evenements LEFT JOIN lieux ON lieux.id = lieu "
            f"JOIN individus ON individus.id = individu {filtre + ' AND' if filtre else 'WHERE'} type IN ('BIRT', 'BAPM', 'DEAT', 'BURI', 'CREM') "
            "ORDER BY evenements.id", valeurs):
        faits[i].setdefault(type_, Fait(*fait))
    return {i: Membre(i, *reste, faits.get(i, {})) for i, *reste in connexion.execute(
        f"SELECT id, fichier, xref, nom, prenoms, sexe FROM individus {filtre} ORDER BY id", valeurs)}
