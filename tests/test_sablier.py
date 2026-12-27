"""Arbre sablier et lien entre deux personnes : lignée entière, implexe, demi-frères, boucle dans les données, ancêtres communs, mariage."""

import unittest
from collections import defaultdict

import socle  # noqa: F401  (chemin du serveur)
from calculs.liaison import relier
from calculs.sablier import rassembler
from stockage.consultation import _sans_repetition
from stockage.graphe import Couple, Graphe


def graphe(couples: dict[int, tuple]) -> Graphe:
    """Sans base : couple → (père, mère, enfants)."""
    g = Graphe.__new__(Graphe)
    g.couples = {c: Couple(*valeurs) for c, valeurs in couples.items()}
    g.origine, g.unions = {}, defaultdict(list)
    for c, couple in g.couples.items():
        for e in couple.enfants:
            g.origine.setdefault(e, c)
        for p in (couple.pere, couple.mere):
            if p:
                g.unions[p].append(c)
    return g


class Sablier(unittest.TestCase):
    def test_toutes_les_generations(self):
        lignee = {k: (k + 1, k + 101, [k]) for k in range(1, 40)}  # 1 a 39 générations d'ancêtres ; 40 a autant de descendants
        s = rassembler(graphe(lignee), 1)
        self.assertEqual((len(s.parents), s.parents[39], s.couples), (39, (40, 140), {}))
        s = rassembler(graphe(lignee), 40)
        self.assertEqual((s.personnes[0], s.parents, len(s.couples), s.couples[2]), (40, {}, 39, [(102, [1])]))

    def test_lignee_seule(self):
        """Ni oncles ni neveux ; la fratrie de la personne centrale, ses demi-frères non ; toutes ses unions."""
        s = rassembler(graphe({1: (3, 4, [1, 2]), 2: (3, 5, [6]), 3: (7, None, [3, 8]), 4: (1, 9, [10]), 5: (1, None, [11]), 6: (2, None, [12])}), 1)
        self.assertEqual(set(s.personnes), {1, 2, 3, 4, 7, 9, 10, 11})
        self.assertEqual((s.fratrie, s.couples, s.parents), ([2], {1: [(9, [10]), (None, [11])]}, {1: (3, 4), 3: (7, None)}))

    def test_enfant_dans_deux_unions(self):
        """Une union par fichier pour le même enfant : gardé une fois, auprès du conjoint connu."""
        s = rassembler(graphe({1: (1, None, [2, 3]), 2: (1, 4, [2]), 3: (1, None, [3])}), 1)
        self.assertEqual(s.couples, {1: [(None, [3]), (4, [2])]})

    def test_parents_repetes(self):
        def retenus(*couples):
            return [c["id"] for c in _sans_repetition([dict(zip(("id", "pere", "mere", "filiation"), (k, *c))) for k, c in enumerate(couples)])]
        self.assertEqual(retenus((1, None, ""), (1, None, "")), [0])
        self.assertEqual(retenus((1, None, ""), (1, 2, ""), (None, 2, "")), [1])
        self.assertEqual(retenus((1, 2, ""), (1, 2, "naturel")), [1])
        self.assertEqual(retenus((1, 2, ""), (3, 4, "adopté"), (1, None, "reconnu")), [0, 1, 2])  # rien ne se perd

    def test_implexe_et_boucle(self):
        s = rassembler(graphe({1: (2, 3, [1]), 2: (4, 5, [2, 3])}), 1)
        self.assertEqual((sorted(s.personnes), s.parents[2], s.parents[3]), ([1, 2, 3, 4, 5], (4, 5), (4, 5)))
        self.assertEqual(sorted(rassembler(graphe({1: (2, None, [1]), 2: (1, None, [2])}), 1).personnes), [1, 2])


class Liaison(unittest.TestCase):
    # 1 et 2, cousins par 20 et 21 ; 3, leur autre grand-père ; 2 a épousé 9, dont le frère est 8
    FAMILLE = {1: (10, 11, [1]), 2: (12, 13, [2]), 3: (20, 21, [10, 13]), 4: (30, 31, [20]), 5: (40, None, [9, 8]), 6: (2, 9, [50])}

    def test_ancetres_communs(self):
        r = relier(graphe(self.FAMILLE), 1, 2)
        self.assertEqual((r.chemin, r.pas, r.sang), ([1, 10, 20, 13, 2], [1, 1, -1, -1], True))
        self.assertEqual(r.parents, {1: (10, 11), 10: (20, 21), 2: (12, 13), 13: (20, 21)})  # pas au-delà des ancêtres communs
        self.assertEqual(set(r.personnes), {1, 2, 10, 11, 12, 13, 20, 21})

    def test_ligne_directe(self):
        self.assertEqual(relier(graphe(self.FAMILLE), 1, 30)[1:3], ([1, 10, 20, 30], [1, 1, 1]))
        self.assertEqual(relier(graphe(self.FAMILLE), 30, 1)[1:3], ([30, 20, 10, 1], [-1, -1, -1]))

    def test_mariage(self):
        r = relier(graphe(self.FAMILLE), 1, 8)
        self.assertEqual((r.chemin, r.pas, r.sang), ([1, 10, 20, 13, 2, 9, 40, 8], [1, 1, -1, -1, 0, 1, -1], False))
        self.assertEqual(r.parents, {1: (10, 11), 10: (20, 21), 13: (20, 21), 2: (12, 13), 9: (40, None), 8: (40, None)})

    def test_sans_lien_ni_blocage(self):
        self.assertEqual(relier(graphe(self.FAMILLE), 1, 99)[1:], ([], [], {}, False))
        self.assertEqual(relier(graphe({1: (2, None, [1]), 2: (1, None, [2])}), 1, 2).chemin, [1, 2])  # boucle

    def test_enfant_de_deux_couples(self):
        """Un fichier donne une autre mère : le chemin par cette mère reste une descente, avec son couple."""
        r = relier(graphe({1: (1, 2, [5]), 2: (1, 3, [5])}), 3, 5)
        self.assertEqual((r.chemin, r.pas, r.parents), ([3, 5], [-1], {5: (1, 3)}))


if __name__ == "__main__":
    unittest.main()
