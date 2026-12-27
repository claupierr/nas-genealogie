"""Personnes communes probables entre deux fichiers. Elles sont seulement proposées : aucune fusion sans validation."""

from collections import defaultdict

from .identite import Identites, comparer

SCORE_MINIMUM = 7  # nom et prénoms (4), plus un même jour, un parent et un lieu… : un simple homonyme n'y arrive pas


def chercher(identites: Identites) -> list[tuple[int, int, int, list[str]]]:
    """(individu a, individu b, score, motifs), du plus sûr au moins sûr. Seuls sont comparés ceux qui partagent nom et premier prénom."""
    groupes: dict[tuple, dict[int, list[int]]] = defaultdict(lambda: defaultdict(list))
    for i, (nom, prenoms, _) in identites.noms.items():
        if nom and prenoms:
            groupes[nom, prenoms.split()[0]][identites.fiches[i][0]].append(i)
    trouves = []
    for par_fichier in groupes.values():
        fichiers = sorted(par_fichier)
        for rang, premier in enumerate(fichiers):
            for second in fichiers[rang + 1:]:
                autres = [(b, identites.de(b)) for b in par_fichier[second]]
                for a in par_fichier[premier]:
                    identite = identites.de(a)
                    for b, autre in autres:
                        resultat = comparer(identite, autre)
                        if resultat and resultat.score >= SCORE_MINIMUM:
                            trouves.append((a, b, *resultat))
    return sorted(trouves, key=lambda t: -t[2])
