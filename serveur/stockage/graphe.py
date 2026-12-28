"""Liens de famille de toute la base, en mémoire : l'arbre, la carte et les liens de parenté les parcourent de proche en proche."""

from collections import defaultdict
from typing import NamedTuple


class Couple(NamedTuple):
    pere: int | None
    mere: int | None
    enfants: list[int]  # du plus âgé au plus jeune
    annee: int | None = None  # de l'union


def enfants_une_fois(unions: list[tuple[int | None, list[int]]]) -> list[list[int]]:
    """Enfants de chaque union (conjoint, enfants) d'une personne. Deux fichiers peuvent donner chacun leur union au même enfant, surtout si
    l'autre parent est inconnu : il n'est gardé qu'une fois, de préférence auprès d'un conjoint connu."""
    place = {}
    for k, (_, enfants) in sorted(enumerate(unions), key=lambda u: u[1][0] is None):
        for e in enfants:
            place.setdefault(e, k)
    return [[e for e in enfants if place[e] == k] for k, (_, enfants) in enumerate(unions)]


class Graphe:
    def __init__(self, connexion):
        self.couples = {c: Couple(pere, mere, [], annee) for c, pere, mere, annee in connexion.execute("SELECT id, pere, mere, annee FROM couples ORDER BY annee IS NULL, annee, id")}
        self.origine: dict[int, int] = {}  # personne → couple de ses parents (le premier, si les fichiers en donnent plusieurs)
        for couple, enfant in connexion.execute("SELECT couple, enfant FROM filiations ORDER BY couple, rang"):
            self.couples[couple].enfants.append(enfant)
            self.origine.setdefault(enfant, couple)
        self.unions: dict[int, list[int]] = defaultdict(list)  # personne → ses couples, dans l'ordre des unions
        for c, couple in self.couples.items():
            for p in (couple.pere, couple.mere):
                if p:
                    self.unions[p].append(c)

    def pere_et_mere(self, p: int) -> tuple[int | None, int | None] | None:
        """None si les fichiers ne lui donnent pas de parents."""
        couple = self.couples.get(self.origine.get(p))
        return couple and (couple.pere, couple.mere)

    def parents(self, p: int) -> list[int]:
        return [x for x in self.pere_et_mere(p) or () if x]

    def enfants(self, p: int) -> list[int]:
        return [e for c in self.unions.get(p, ()) for e in self.couples[c].enfants]

    def ascendants(self, p: int) -> dict[int, int]:
        """Ancêtre → nombre de générations le plus court, la personne elle-même comprise (0)."""
        generations, file = {p: 0}, [p]
        for q in file:
            for x in self.parents(q):
                if x not in generations:
                    generations[x] = generations[q] + 1
                    file.append(x)
        return generations

    def descendants(self, p: int) -> set[int]:
        vus, file = {p}, [p]
        for q in file:
            nouveaux = [e for e in self.enfants(q) if e not in vus]
            vus.update(nouveaux)
            file.extend(nouveaux)
        return vus

    def freres_et_soeurs(self, personnes) -> set[int]:
        """De plusieurs personnes, elles-mêmes exclues."""
        return {e for p in personnes if p in self.origine for e in self.couples[self.origine[p]].enfants} - set(personnes)

    def seuls(self, p: int, ascendants: bool) -> set[int]:
        """Ses ascendants, ou ses descendants, sans elle."""
        return {*(self.ascendants if ascendants else self.descendants)(p)} - {p}

    def lignee(self, p: int, fratries: bool) -> set[int]:
        """Ascendants et descendants ; avec les frères et sœurs des ascendants si `fratries`."""
        ascendants = self.ascendants(p)
        return {*ascendants, *(self.freres_et_soeurs(ascendants) if fratries else ()), *self.descendants(p)}

    def fratrie_entiere(self, a: int, b: int) -> bool:
        return self.origine.get(a) is not None and self.origine.get(a) == self.origine.get(b)

    def conjoints(self, p: int) -> list[int]:
        return [x for c in self.unions.get(p, ()) for x in (self.couples[c].pere, self.couples[c].mere) if x and x != p]
