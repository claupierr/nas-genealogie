"""Ce qui relie deux personnes, pour le dessiner : leurs deux ascendances jusqu'aux ancêtres communs les plus proches, sinon le chemin par mariage."""

from typing import NamedTuple

from calculs import parente
from calculs.parente import DESCEND, MONTE, UNION


class Liaison(NamedTuple):
    personnes: list[int]                               # sans doublon
    chemin: list[int]                                  # de la première à la seconde ; vide si rien ne les relie
    pas: list[int]                                     # entre deux personnes du chemin : MONTE, DESCEND ou UNION
    parents: dict[int, tuple[int | None, int | None]]  # père et mère de chaque personne à développer
    sang: bool


def relier(graphe, a: int, b: int) -> Liaison:
    de_a, de_b = _ascendance(graphe, a), _ascendance(graphe, b)
    communs = [(n + de_b[x][0], n, de_b[x][0], x) for x, (n, _) in de_a.items() if x in de_b]
    parents = {}
    if communs:
        _, montees, descentes, ancetre = min(communs)
        chemin = [*_ligne(de_a, ancetre)[::-1], *_ligne(de_b, ancetre)[1:]]
        pas = [MONTE] * montees + [DESCEND] * descentes
        for ascendance, limite in ((de_a, montees), (de_b, descentes)):
            parents |= {p: _parents(graphe, p) for p, (n, _) in ascendance.items() if n < limite and p in graphe.origine}
    else:
        chemin, pas = parente.chemin(graphe, a, b) or [], []
        for p, q in zip(chemin, chemin[1:]):
            if q in graphe.parents(p):
                pas.append(MONTE)
                parents[p] = _parents(graphe, p)
            elif couple := next((graphe.couples[c] for c in graphe.unions.get(p, ()) if q in graphe.couples[c].enfants), None):
                pas.append(DESCEND)
                parents[q] = couple.pere, couple.mere
            else:
                pas.append(UNION)
    return Liaison([p for p in dict.fromkeys((*chemin, *parents, *(x for couple in parents.values() for x in couple))) if p], chemin, pas, parents, bool(communs))


def _parents(graphe, p: int) -> tuple[int | None, int | None]:
    couple = graphe.couples[graphe.origine[p]]
    return couple.pere, couple.mere


def _ascendance(graphe, p: int) -> dict[int, tuple[int, int | None]]:
    """Ancêtre → (générations au plus court, son enfant sur cette ligne), la personne comprise."""
    vus, file = {p: (0, None)}, [p]
    for q in file:
        for x in graphe.parents(q):
            if x not in vus:
                vus[x] = vus[q][0] + 1, q
                file.append(x)
    return vus


def _ligne(ascendance: dict, ancetre: int) -> list[int]:
    """De l'ancêtre à la personne dont c'est l'ascendance."""
    ligne = []
    while ancetre is not None:
        ligne.append(ancetre)
        ancetre = ascendance[ancetre][1]
    return ligne
