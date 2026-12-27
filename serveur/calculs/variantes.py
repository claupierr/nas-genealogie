"""Variantes d'écriture d'un même prénom, nom ou métier : proposées, jamais réunies sans l'accord de l'utilisateur."""

import re
from collections import Counter, defaultdict
from typing import NamedTuple

from .libelles import masculin

PRENOMS, NOMS, METIERS = DOMAINES = ("prenoms", "noms", "metiers")
# Écritures qui se prononcent pareil, dans l'ordre où elles sont ramenées à une seule
_SONS = tuple((re.compile(motif), par) for motif, par in (
    ("ph", "f"), ("bv", "v"), ("gd", "d"), ("y", "i"), ("(?<!c)h", ""), (r"(?:eaux?|eault|aulx?|ault|aut|aux)\b", "o"), ("e?au", "o"), ("[ae]i", "e"),
    (r"\best(?=[aeiou])", "et"), (r"([bcdfglmnprstz])\1", r"\1"), (r"(?<=[a-z]{3})[sxz]\b", ""), ("ck|cq|q(?!u)|k", "c"), ("z", "s")))


class Proposition(NamedTuple):
    variante: str
    vers: str


def _son(cle: str) -> str:
    for motif, par in _SONS:
        cle = motif.sub(par, cle)
    return cle.replace(" ", "").replace("-", "")


def _metier(cle: str) -> str:
    return re.sub(r"([bcdfglmnprstz])\1", r"\1", masculin(cle))


class Regroupements:
    """Choix de l'utilisateur pour un domaine : variante → valeur qui la représente, ou None pour deux valeurs à garder séparées."""

    def __init__(self, choix: dict[str, str | None]):
        self.choix = choix

    def suivre(self, cle: str) -> str:
        vues = {cle}
        while (suivante := self.choix.get(cle)) and suivante not in vues:
            cle = suivante
            vues.add(cle)
        return cle

    def reunir(self, cles) -> tuple[str, ...]:
        """Clés d'une personne, chacune une seule fois. Deux prénoms qui se suivent peuvent n'en faire qu'un : « jean baptiste » → « jean-baptiste »."""
        suite, k = [], 0
        while k < len(cles):
            paire = f"{cles[k]} {cles[k + 1]}" if k + 1 < len(cles) else None
            if "-" in (self.choix.get(paire) or ""):  # seul un prénom composé a un trait d'union
                suite.append(self.suivre(paire))
                k += 2
            else:
                suite.append(self.suivre(cles[k]))
                k += 1
        return tuple(dict.fromkeys(suite))


def paires(suites, effectifs: Counter) -> Counter:
    """Prénoms écrits en deux mots dont la forme à trait d'union existe aussi : « jean baptiste » → nombre de personnes."""
    composes = {tuple(c.split("-")) for c in effectifs if c.count("-") == 1}
    trouvees = Counter()
    for cles in suites:
        trouvees.update({f"{a} {b}" for a, b in zip(cles, cles[1:]) if (a, b) in composes})
    return trouvees


def proposer(domaine: str, effectifs: Counter, regroupements: Regroupements, sexe_de: dict[str, str]) -> list[Proposition]:
    """effectifs : valeur telle qu'écrite → nombre de personnes ; sexe_de : prénom → sexe de ceux qui le portent le plus souvent
    (« Edmé » et « Edmée » sont deux prénoms). La valeur la plus portée représente les autres ; celles déjà décidées ne reviennent pas."""
    son = _metier if domaine == METIERS else _son
    familles = defaultdict(Counter)
    for cle, n in effectifs.items():
        familles[son(cle), sexe_de.get(cle.replace(" ", "-"), "")][regroupements.suivre(cle)] += n
    propositions = []
    for famille in familles.values():
        tete = min(famille, key=lambda c: (domaine == PRENOMS and " " in c, -famille[c], c))  # deux prénoms ne représentent pas un prénom composé
        propositions += [Proposition(c, tete) for c in famille if c != tete and c not in regroupements.choix]
    return propositions
