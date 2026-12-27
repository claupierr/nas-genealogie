"""Lien entre deux personnes : chemin le plus court par les parents, les enfants et les conjoints, puis son nom en français."""

from typing import NamedTuple

MONTE, DESCEND, UNION = 1, -1, 0
CONJOINTS = ("conjoint", "conjointe")


class Etape(NamedTuple):
    lien: str       # « cousin germain », tel que : la personne précédente est le « lien » de `personne`
    personne: int


def chemin(graphe, depart: int, arrivee: int) -> list[int] | None:
    """Personnes du chemin le plus court, extrémités comprises ; None si rien ne les relie."""
    venu = {depart: None}
    file = [depart]
    for p in file:
        if p == arrivee:
            break
        for q in (*graphe.parents(p), *graphe.conjoints(p), *graphe.enfants(p)):
            if q not in venu:
                venu[q] = p
                file.append(q)
    if arrivee not in venu:
        return None
    suite, p = [], arrivee
    while p is not None:
        suite.append(p)
        p = venu[p]
    return suite[::-1]


def _prefixe(mots: tuple[str, str], generations: int) -> str:
    """« père » (1), « grand-père » (2), « arrière-grand-père » (3)…"""
    seul, compose = mots
    return seul if generations == 1 else "arrière-" * (generations - 2) + compose


def nommer(montees: int, descentes: int, sexe: str, demi: bool = False) -> str:
    """Lien d'une personne à une autre : `montees` générations jusqu'à l'ancêtre commun, puis `descentes` jusqu'à l'autre."""
    f = sexe == "F"
    if not montees:
        if descentes > 5:
            return f"ancêtre à la {descentes}e génération"
        return _prefixe(("mère", "grand-mère") if f else ("père", "grand-père"), descentes)
    if not descentes:
        if montees > 5:
            return f"{'descendante' if f else 'descendant'} à la {montees}e génération"
        return _prefixe(("fille", "petite-fille") if f else ("fils", "petit-fils"), montees)
    if montees == descentes == 1:
        return ("demi-" if demi else "") + ("sœur" if f else "frère")
    if montees == 1:
        if descentes > 6:
            return f"{'sœur' if f else 'frère'} d'un ancêtre à la {descentes - 1}e génération"
        return _prefixe(("tante", "grand-tante") if f else ("oncle", "grand-oncle"), descentes - 1)
    if descentes == 1:
        if montees > 6:
            return f"{'descendante' if f else 'descendant'} à la {montees - 1}e génération d'un frère ou d'une sœur"
        return _prefixe(("nièce", "petite-nièce") if f else ("neveu", "petit-neveu"), montees - 1)
    degre, ecart = min(montees, descentes) - 1, abs(montees - descentes)
    cousin = "cousine" if f else "cousin"
    nom = f"{cousin} {'germaine' if f else 'germain'}" if degre == 1 else f"{cousin} {'issue' if f else 'issu'} de germains" if degre == 2 else \
        f"{cousin} au {degre}e degré"
    return nom + (f" à {ecart} génération{'s' if ecart > 1 else ''} d'écart" if ecart else "")


def _pas(graphe, a: int, b: int) -> int:
    return MONTE if b in graphe.parents(a) else DESCEND if a in graphe.parents(b) else UNION


def decrire(graphe, suite: list[int], sexes) -> list[Etape]:
    """Découpe le chemin en liens de sang et en unions : « conjoint de Rose, sœur d'Henri »."""
    etapes, debut, montees, descentes = [], suite[0], 0, 0

    def clore(fin: int) -> None:
        if montees or descentes:
            etapes.append(Etape(nommer(montees, descentes, sexes(debut), not graphe.fratrie_entiere(debut, fin)), fin))

    for a, b in zip(suite, suite[1:]):
        pas = _pas(graphe, a, b)
        if pas == UNION or (pas == MONTE and descentes):  # les deux parents d'un même enfant n'ont pas de sang commun
            clore(a)
            debut, montees, descentes = a, 0, 0
        if pas == UNION:
            etapes.append(Etape(CONJOINTS[sexes(a) == "F"], b))
            debut = b
        elif pas == MONTE:
            montees += 1
        else:
            descentes += 1
    clore(suite[-1])
    return etapes


def par_le_sang(graphe, a: int, b: int, sexes) -> str | None:
    """Nom du lien de sang le plus proche de a à b, s'il existe."""
    de_a, de_b = graphe.ascendants(a), graphe.ascendants(b)
    communs = [(n + de_b[x], n, de_b[x]) for x, n in de_a.items() if x in de_b]
    if not communs or a == b:
        return None
    _, montees, descentes = min(communs)
    return nommer(montees, descentes, sexes(a), not graphe.fratrie_entiere(a, b))
