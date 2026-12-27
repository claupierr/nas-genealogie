"""Où se trouve chaque commune citée : coordonnées du fichier, contrôlées, ou correction de l'utilisateur.

Un logiciel de généalogie place parfois une commune sur son homonyme, à l'autre bout du pays. Une position qui contredit le département n'est
donc pas montrée : elle est « à vérifier », comme les communes sans position. Rien n'est corrigé d'office, une position est au plus proposée.
"""

from collections import defaultdict
from math import asin, cos, radians, sin, sqrt
from statistics import median
from typing import NamedTuple

from rapprochement.texte import neutraliser

LOIN_DU_CENTRE = 100   # km : une commune plus éloignée du centre de son département…
LOIN_DES_AUTRES = 50   # … et de toutes ses autres communes connues n'y est sans doute pas
COMMUNES_MIN = 3       # en deçà, un département n'est pas assez connu pour contredire une position
FICHIER, CORRIGE, ABSENT, DOUTEUX, ECARTE = "fichier", "corrige", "absent", "douteux", "ecarte"
A_VERIFIER = (ABSENT, DOUTEUX)

Point = tuple[float, float]  # latitude, longitude


class Site(NamedTuple):
    """Une commune, quels que soient le quartier ou le hameau cités avec elle."""
    cle: str  # la même d'un export à l'autre : une correction la désigne
    commune: str
    code: str
    departement: str
    pays: str
    lu: Point | None  # position donnée par le fichier


class Situation(NamedTuple):
    point: Point | None
    etat: str


def distance(a: Point, b: Point) -> float:
    """Kilomètres à vol d'oiseau."""
    la, lb = radians(a[0]), radians(b[0])
    h = sin((lb - la) / 2) ** 2 + cos(la) * cos(lb) * sin(radians(b[1] - a[1]) / 2) ** 2
    return 12742 * asin(min(1, sqrt(h)))


def _centre(points: list[Point]) -> Point:
    return median(p[0] for p in points), median(p[1] for p in points)


def reunir(lieux) -> tuple[list[Site], dict[int, int]]:
    """(communes, lieu → rang de sa commune)."""
    sites, rang, site_de = [], {}, {}
    for li in lieux:
        cle = "|".join(neutraliser(li[c]) for c in ("commune", "code", "departement", "pays"))
        lu = (li["latitude"], li["longitude"]) if li["latitude"] is not None and li["longitude"] is not None else None
        if cle not in rang:
            rang[cle] = len(sites)
            sites.append(Site(cle, li["commune"], li["code"], li["departement"], li["pays"], lu))
        elif lu and not sites[rang[cle]].lu:
            sites[rang[cle]] = sites[rang[cle]]._replace(lu=lu)
        site_de[li["id"]] = rang[cle]
    return sites, site_de


def _departement(site: Site) -> tuple[str, str]:
    return neutraliser(site.departement), neutraliser(site.pays)


def _douteuses(sites: list[Site]) -> set[int]:
    """Communes dont la position contredit le département."""
    departements = defaultdict(list)
    for k, s in enumerate(sites):
        if s.lu and s.departement:
            departements[_departement(s)].append(k)
    douteuses = set()
    for rangs in departements.values():
        if len(rangs) < COMMUNES_MIN:
            continue
        centre = _centre([sites[k].lu for k in rangs])
        for k in rangs:
            if distance(sites[k].lu, centre) > LOIN_DU_CENTRE and all(distance(sites[k].lu, sites[j].lu) > LOIN_DES_AUTRES for j in rangs if j != k):
                douteuses.add(k)
    return douteuses


def situer(sites: list[Site], corrections: dict[str, Point | None]) -> list[Situation]:
    """corrections : clé → position choisie, ou None pour une commune volontairement laissée hors de la carte."""
    douteuses, situations = _douteuses(sites), []
    for k, s in enumerate(sites):
        if s.cle in corrections:
            point = corrections[s.cle]
            situations.append(Situation(point, CORRIGE if point else ECARTE))
        elif not s.lu:
            situations.append(Situation(None, ABSENT))
        else:
            situations.append(Situation(None, DOUTEUX) if k in douteuses else Situation(s.lu, FICHIER))
    return situations


class Propositions:
    """Position probable d'une commune à vérifier, avec sa raison. Aucune si plusieurs lieux conviennent."""

    def __init__(self, sites: list[Site], situations: list[Situation], villes: list, iso_de: dict[str, str]):
        self.iso_de = iso_de
        self.par_code, self.par_nom, self.par_departement = defaultdict(list), defaultdict(list), defaultdict(list)
        for s, situation in zip(sites, situations):
            if situation.point and s.code:
                self.par_code[neutraliser(s.pays), s.code].append((s.commune, situation.point))
            if situation.point and s.departement:
                self.par_departement[_departement(s)].append(situation.point)
        for nom, iso, latitude, longitude in villes:
            self.par_nom[iso, neutraliser(nom)].append((latitude, longitude))

    def alentours(self, site: Site) -> Point | None:
        """Milieu des communes connues du département : où regarder, sans prétendre que la commune s'y trouve."""
        points = self.par_departement.get(_departement(site)) if site.departement else None
        return _centre(points) if points else None

    def pour(self, site: Site) -> tuple[Point, str] | None:
        voisines = self.par_code.get((neutraliser(site.pays), site.code)) if site.code else None
        if voisines:
            nom = f"{neutraliser(site.commune)} "
            contenues = [v for v in voisines if nom.startswith(f"{neutraliser(v[0])} ")]  # « La Rochelle-Notre Dame » : La Rochelle
            if contenues:
                commune, point = max(contenues, key=lambda v: len(v[0]))
                return point, f"comme {commune}"
            points = [p for _, p in voisines]
            centre = min(points, key=lambda p: sum(distance(p, q) for q in points))  # une vraie commune, au plus près des autres
            return centre, f"près de {next(c for c, p in voisines if p == centre)}, même code postal"
        villes = self.par_nom.get((self.iso_de.get(neutraliser(site.pays)), neutraliser(site.commune)), [])
        return (villes[0], "ville du même nom, la seule de ce pays") if len(villes) == 1 else None
