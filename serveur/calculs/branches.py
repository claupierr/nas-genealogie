"""Branche de chaque personne : son fichier, ou la descendance commune du couple qui réunit deux familles."""

from collections import defaultdict

COMMUNE = 0


def _ascendance(depart: int, parents: dict[int, set]) -> set[int]:
    vus, pile = set(), [depart]
    while pile:
        for p in parents.get(pile.pop(), ()):
            if p not in vus:
                vus.add(p)
                pile.append(p)
    return vus


def boucles(parents: dict[int, set]) -> set[int]:
    """Personnes ancêtres d'elles-mêmes. Retire tour à tour ceux dont tous les parents sont retirés : il ne reste que les boucles et leur
    descendance, départagées ensuite."""
    enfants = defaultdict(list)
    restant = {}
    for enfant, siens in parents.items():
        restant[enfant] = len(siens)
        for p in siens:
            enfants[p].append(enfant)
    pile = [p for p in enfants if not restant.get(p)]
    while pile:
        for e in enfants.get(pile.pop(), ()):
            restant[e] -= 1
            if not restant[e]:
                pile.append(e)
    return {p for p, n in restant.items() if n and p in _ascendance(p, parents)}


def repartir(fichiers_de: dict[int, set[int]], couples: list[tuple], enfants: dict[int, list[int]],
             parents: dict[int, set]) -> tuple[dict[int, int], tuple[int, int] | None]:
    """(personne → branche, couple de jonction). Sans couple de jonction, chacun garde la couleur de son premier fichier."""
    def origines(p: int) -> dict[int, int]:
        """Fichier → nombre d'ancêtres connus de ce seul fichier."""
        compte = defaultdict(int)
        for ancetre in _ascendance(p, parents):
            if len(fichiers_de[ancetre]) == 1:
                compte[next(iter(fichiers_de[ancetre]))] += 1
        return compte

    partagees = {p: origines(p) for p, f in fichiers_de.items() if len(f) > 1}
    branches = {p: max(sorted(partagees[p]), key=partagees[p].get) if partagees.get(p) else min(f) for p, f in fichiers_de.items()}
    # jonction : chaque conjoint a toute son ascendance dans une branche, et pas la même (un descendant commun, lui, a les deux) ;
    # s'il y en a plusieurs, l'ascendance la plus large l'emporte
    jonctions = []
    for _, pere, mere, _ in couples:
        if pere in partagees or mere in partagees:
            cotes = [partagees[p] if p in partagees else origines(p) for p in (pere, mere) if p]
            if len(cotes) == 2 and all(len(c) == 1 for c in cotes) and set(cotes[0]) != set(cotes[1]):
                jonctions.append((sum(sum(c.values()) for c in cotes), pere, mere))
    if not jonctions:
        return branches, None
    _, *jonction = max(jonctions, key=lambda j: (j[0], -j[1]))
    jonction = tuple(jonction)
    unions = defaultdict(list)
    for couple, pere, mere, _ in couples:
        for parent, autre in ((pere, mere), (mere, pere)):
            if parent:
                unions[parent].append((couple, autre))
    descendance = set()
    pile = [e for couple, autre in unions[jonction[0]] if autre == jonction[1] for e in enfants.get(couple, ())]
    while pile:
        p = pile.pop()
        if p in descendance:
            continue
        descendance.add(p)
        branches[p] = COMMUNE
        for couple, autre in unions[p]:
            if autre:
                branches[autre] = COMMUNE
            pile.extend(enfants.get(couple, ()))
    return branches, jonction
