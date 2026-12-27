"""Faits datés et localisés de chaque personne, et déplacements qu'ils attestent.

Un déplacement relie deux faits successifs d'une même personne, dans deux communes assez éloignées. Sa date est celle du second : on sait
seulement que la personne était là cette année-là, pas quand elle a quitté le lieu précédent.
"""

from collections import defaultdict
from typing import NamedTuple

from gedcom import dates

from .localisation import Point, distance

NAISSANCE, UNION, ENFANT, AUTRE, DECES = "naissance", "union", "enfant", "autre", "deces"
_TYPES = {"BIRT": NAISSANCE, "BAPM": NAISSANCE, "CHR": NAISSANCE, "DEAT": DECES, "BURI": DECES, "MARR": UNION, "MARC": UNION}
_SECONDS = ("BAPM", "CHR", "BURI")  # à défaut de l'événement lui-même : un corps ramené au village n'est pas un déplacement
_SIGNES = {"approximative": "v", "intervalle": "v", "avant": "av", "apres": "ap"}
_AU_JOUR = ("jour", "mois")


class Fait(NamedTuple):
    type: str
    ordre: str           # date de classement, vide si inconnue
    annee: int | None
    signe: str           # « v » vers, « av » avant, « ap » après
    site: int | None
    mois: int | None = None  # s'il est connu


def _fait(li, type_: str, site_de: dict[int, int]) -> Fait:
    annee = dates.annee(dates.Bornes(li["debut"], li["fin"], li["precision"])) if li["debut"] or li["fin"] else None
    signe, ordre = _SIGNES.get(li["precision"], ""), "" if annee is None else f"{annee:04}-01-01"
    return Fait(type_, ordre if signe else li["debut"] or "", annee, signe, site_de.get(li["lieu"]),
                int(li["debut"][5:7]) if li["precision"] in _AU_JOUR else None)


def _rang(f: Fait) -> tuple:
    """La naissance d'abord, même si sa date n'est qu'approchée ; à date égale, le décès en dernier."""
    return f.type != NAISSANCE, f.ordre or "9999", f.type == DECES, f.type, f.site or 0


def _meilleur(connu: tuple | None, candidat: tuple) -> tuple:
    """Un seul fait par naissance ou décès : celui qui a un lieu et une date, l'acte lui-même avant le baptême ou l'inhumation."""
    return candidat if connu is None or candidat[0] > connu[0] else connu


def rassembler(evenements, site_de: dict[int, int], graphe) -> dict[int, list[Fait]]:
    """evenements : lignes {personne ou couple, type, debut, fin, precision, lieu}. Personne → faits dans l'ordre, naissances d'enfants comprises."""
    uniques: dict[tuple[int, str], tuple] = {}
    faits = defaultdict(set)  # un même événement donné par deux fichiers ne compte qu'une fois
    for li in evenements:
        type_ = _TYPES.get(li["type"], AUTRE)
        if type_ == AUTRE and li["lieu"] is None:
            continue  # un métier ou un titre ne dit rien du lieu
        fait = _fait(li, type_, site_de)
        if type_ in (NAISSANCE, DECES):
            cle = li["personne"], type_
            uniques[cle] = _meilleur(uniques.get(cle), ((fait.site is not None, fait.annee is not None, li["type"] not in _SECONDS), fait))
        elif li["personne"]:
            faits[li["personne"]].add(fait)
        else:
            couple = graphe.couples[li["couple"]]
            for p in filter(None, (couple.pere, couple.mere)):
                faits[p].add(fait)
    for (p, _), (_, fait) in uniques.items():
        faits[p].add(fait)
    for couple in graphe.couples.values():
        for e in couple.enfants:
            naissance = uniques.get((e, NAISSANCE))
            if naissance and naissance[1].site is not None and naissance[1].annee is not None:
                for p in filter(None, (couple.pere, couple.mere)):
                    faits[p].add(naissance[1]._replace(type=ENFANT))
    return {p: sorted(siens, key=_rang) for p, siens in faits.items()}


def parcours(faits: list[Fait], points: list[Point | None]) -> list[Fait]:
    """Faits datés et localisés, jusqu'au décès : un enfant né ensuite ne déplace pas son père."""
    suite = []
    for f in faits:
        if f.annee is not None and f.site is not None and points[f.site]:
            suite.append(f)
        if f.type == DECES and f.annee is not None:
            break
    return suite


def deplacements(faits: list[Fait], points: list[Point | None], minimum: float) -> list[tuple[int, Fait]]:
    """(commune quittée, fait qui atteste la suivante). En deçà de `minimum` km, la personne est restée sur place."""
    trouves, ici = [], None
    for f in parcours(faits, points):
        if ici is None:
            ici = f.site
        elif f.site != ici and distance(points[ici], points[f.site]) >= minimum:
            trouves.append((ici, f))
            ici = f.site
    return trouves
