"""Arbre sablier : tous les ascendants directs d'une personne et tous ses descendants, avec leurs conjoints, sans placement (la page s'en charge)."""

from typing import NamedTuple

from stockage.graphe import enfants_une_fois


class Sablier(NamedTuple):
    personnes: list[int]                                  # sans doublon, la personne centrale d'abord
    parents: dict[int, tuple[int | None, int | None]]     # ascendant (ou personne centrale) → son père et sa mère
    couples: dict[int, list[tuple[int | None, list[int]]]]  # descendant (ou personne centrale) → (conjoint, enfants) de chaque union
    fratrie: list[int]                                    # de la personne centrale seulement


def rassembler(graphe, centre: int) -> Sablier:
    parents = {p: (c.pere, c.mere) for p in graphe.ascendants(centre) if (c := graphe.couples.get(graphe.origine.get(p)))}
    couples = {p: unions for p in sorted(graphe.descendants(centre)) if (unions := _unions(graphe, p))}
    fratrie = [e for e in graphe.couples[graphe.origine[centre]].enfants if e != centre] if centre in parents else []
    citees = (centre, *parents, *(p for couple in parents.values() for p in couple), *fratrie,
              *(p for unions in couples.values() for conjoint, enfants in unions for p in (conjoint, *enfants)))
    return Sablier([p for p in dict.fromkeys(citees) if p], parents, couples, fratrie)


def _unions(graphe, p: int) -> list[tuple[int | None, list[int]]]:
    """(conjoint, enfants) de chaque union."""
    couples = [graphe.couples[k] for k in graphe.unions.get(p, ())]
    unions = [(c.mere if c.pere == p else c.pere, c.enfants) for c in couples]
    return [(conjoint, enfants) for (conjoint, _), enfants in zip(unions, enfants_une_fois(unions)) if conjoint or enfants]
