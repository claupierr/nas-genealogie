"""Identité d'une personne (nom, prénoms, dates, lieu, parents, conjoints) et comparaison de deux identités."""

import json
from collections import defaultdict
from datetime import date
from typing import NamedTuple

from .texte import neutraliser


class Identites:
    """Identités de tous les individus d'une base de l'arbre, ou de `seuls` quelques-uns (quelques millisecondes au lieu de secondes)."""

    def __init__(self, connexion, seuls: set[int] | None = None):
        def lire(requete: str, filtre: str, individus: set[int] | None):
            if individus is None:
                return connexion.execute(requete)
            liste = "(SELECT value FROM json_each(:liste))"
            return connexion.execute(f"{requete} AND ({filtre.format(liste=liste)})", {"liste": json.dumps(sorted(individus))})

        self.parents: dict[int, tuple] = {}
        self.conjoints: dict[int, list[int]] = defaultdict(list)
        for mari, femme in lire("SELECT mari, femme FROM unions WHERE mari IS NOT NULL AND femme IS NOT NULL", "mari IN {liste} OR femme IN {liste}", seuls):
            self.conjoints[mari].append(femme)
            self.conjoints[femme].append(mari)
        for enfant, mari, femme in lire("SELECT individu, mari, femme FROM enfants JOIN unions ON unions.id = union_id WHERE TRUE", "individu IN {liste}", seuls):
            self.parents.setdefault(enfant, (mari, femme))
        # l'identité cite les parents et les conjoints par leur nom
        nommes = None if seuls is None else seuls | {p for i in seuls for p in (*self.parents.get(i, ()), *self.conjoints.get(i, ())) if p}
        self.noms: dict[int, tuple[str, str, str]] = {}
        self.fiches: dict[int, tuple[int, str]] = {}
        for i, fichier, xref, nom, prenoms, sexe in lire("SELECT id, fichier, xref, nom, prenoms, sexe FROM individus WHERE TRUE", "id IN {liste}", nommes):
            self.noms[i] = (neutraliser(nom), neutraliser(prenoms), sexe)
            self.fiches[i] = (fichier, xref)
        self.dates: dict[int, dict[str, tuple]] = defaultdict(dict)
        self.communes: dict[int, str] = {}
        for i, type_, debut, fin, commune in lire(
                "SELECT individu, type, debut, fin, commune FROM evenements LEFT JOIN lieux ON lieux.id = lieu "
                "WHERE type IN ('BIRT', 'BAPM', 'DEAT', 'BURI') AND individu IS NOT NULL", "individu IN {liste}", seuls):
            if debut or fin:
                self.dates[i].setdefault(type_, (debut, fin))
            if commune and type_ in ("BIRT", "BAPM"):
                self.communes.setdefault(i, neutraliser(commune))

    def nom_complet(self, i: int | None) -> str:
        return " ".join(self.noms[i][:2]).strip() if i else ""

    def naissance(self, i: int) -> tuple | None:
        """Bornes de la naissance, à défaut du baptême."""
        dates = self.dates.get(i, {})
        return dates.get("BIRT") or dates.get("BAPM")

    def de(self, i: int) -> dict:
        nom, prenoms, sexe = self.noms[i]
        dates = self.dates.get(i, {})
        return {"nom": nom, "prenoms": prenoms, "sexe": sexe,
                "naissance": self.naissance(i), "deces": dates.get("DEAT") or dates.get("BURI"),
                "commune": self.communes.get(i, ""), "parents": [self.nom_complet(p) for p in self.parents.get(i, (None, None))],
                "conjoints": sorted(self.nom_complet(c) for c in self.conjoints.get(i, ()))}


class Comparaison(NamedTuple):
    score: int
    motifs: list[str]


def _jours(bornes) -> tuple[int, int]:
    return (date.fromisoformat(bornes[0]).toordinal() if bornes[0] else 0,
            date.fromisoformat(bornes[1]).toordinal() if bornes[1] else 10**7)


def _comparer_dates(a, b) -> int | None:
    """4 : même jour ; 1 : compatibles ; -1 : à moins de deux ans ; None : incompatibles."""
    (a1, a2), (b1, b2) = _jours(a), _jours(b)
    if a1 == a2 == b1 == b2:
        return 4
    ecart = max(a1, b1) - min(a2, b2)
    return 1 if ecart <= 0 else -1 if ecart <= 730 else None


def comparer(a: dict, b: dict) -> Comparaison | None:
    """Ressemblance de deux identités, ou None si un sexe ou une date les distingue à coup sûr."""
    if a["sexe"] and b["sexe"] and a["sexe"] != b["sexe"]:
        return None
    score, motifs = 0, []
    if a["nom"] == b["nom"]:
        score += 2
        motifs.append("nom")
    else:
        score -= 2
    if a["prenoms"] == b["prenoms"]:
        score += 2
        motifs.append("prénoms")
    elif set(a["prenoms"].split()) & set(b["prenoms"].split()):
        score += 1
        motifs.append("un prénom commun")
    elif a["prenoms"] and b["prenoms"]:
        score -= 2
    for champ, libelle in (("naissance", "naissance"), ("deces", "décès")):
        if a[champ] and b[champ]:
            points = _comparer_dates(a[champ], b[champ])
            if points is None:
                return None
            score += points
            if points > 0:
                motifs.append(f"même jour de {libelle}" if points == 4 else f"dates de {libelle} compatibles")
    if a["commune"] and b["commune"]:
        memes = a["commune"] == b["commune"]
        score += 1 if memes else -2
        if memes:
            motifs.append("commune de naissance")
    for role, x, y in zip(("père", "mère"), a["parents"], b["parents"]):
        if x and y:
            score += 2 if x == y else -2
            if x == y:
                motifs.append(role)
    if set(filter(None, a["conjoints"])) & set(b["conjoints"]):
        score += 2
        motifs.append("conjoint")
    return Comparaison(score, motifs)
