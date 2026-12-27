"""Valeurs comparables tirées des textes d'une personne : prénoms, nom, métiers.

Une valeur est une clé, sans accents ni majuscules, accompagnée de la forme écrite. Ce qui n'est pas une valeur (« ? », « Enfant anonyme ») est omis.
"""

import re

from rapprochement.texte import neutraliser

_ANONYMES = {"enfant", "anonyme", "inconnu", "inconnue"}
_REMARQUE = re.compile(r"\([^)]*\)?|\bpuis\b")  # « Meunier (à Aytré), puis farinier »
_SEPARATEURS = re.compile(r"[,;/]")
_TITRES = {"maitre", "garcon", "compagnon", "apprenti", "ancien", "aide", "ouvrier"}  # « maître cordonnier » relève de « cordonnier »
_FEMININS = (("trice", "teur"), ("euse", "eur"), ("iere", "ier"), ("ienne", "ien"), ("onne", "on"), ("ere", "er"), ("ande", "and"), ("ante", "ant"))

Valeur = tuple[str, str]  # clé, forme écrite


def prenoms(texte: str) -> list[Valeur]:
    """« Jean-Baptiste Marie » : « jean-baptiste » et « marie » ; « Jean Baptiste » en donne deux, tant qu'on ne les a pas réunis."""
    lus = [(neutraliser(mot).replace(" ", "-"), mot) for mot in texte.split()]
    return [] if lus and lus[0][0].split("-")[0] in _ANONYMES else [v for v in lus if len(v[0]) > 1]


def nom(texte: str) -> list[Valeur]:
    cle = neutraliser(texte)
    return [(cle, texte)] if len(cle) > 1 and cle not in _ANONYMES else []


def metiers(texte: str, pays) -> list[Valeur]:
    """Plusieurs métiers séparés par des virgules comptent chacun. Un nom de pays seul est un lieu saisi au mauvais endroit."""
    lus = []
    for morceau in _SEPARATEURS.split(_REMARQUE.sub("", texte)):
        cle = neutraliser(morceau)
        if len(cle) > 1 and cle not in pays:
            lus.append((cle, morceau.strip()))
    return lus


def masculin(metier: str) -> str:
    """Forme commune au masculin et au féminin, au singulier et au pluriel : pour comparer, jamais pour afficher."""
    mots = []
    for mot in metier.split():
        mot = re.sub(r"(?<=\w{3})[sx]$", "", mot)
        fin = next((f for f in _FEMININS if mot.endswith(f[0]) and len(mot) > len(f[0]) + 1), None)
        mots.append(mot[:-len(fin[0])] + fin[1] if fin else mot)
    return " ".join(mots)


class Domaines:
    """Grand domaine d'un métier, d'après la liste fournie avec l'application (referentiels/domaines.json) ; None s'il n'y figure pas."""

    def __init__(self, listes: dict[str, list[str]]):
        self.noms = tuple(listes)
        self.domaine_de = {masculin(neutraliser(m)): domaine for domaine, metiers_ in listes.items() for m in metiers_}

    def classer(self, cle: str) -> str | None:
        mots = masculin(cle).split()
        while mots:
            for n in range(len(mots), 0, -1):  # « garde champêtre » avant « garde »
                domaine = self.domaine_de.get(" ".join(mots[:n]))
                if domaine:
                    return domaine
            if mots.pop(0) not in _TITRES:
                break
        return None
