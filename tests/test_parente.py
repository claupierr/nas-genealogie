"""Noms des liens de parenté, et durées de vie estimées."""

import sqlite3
import unittest
from contextlib import closing

import socle  # noqa: F401 (chemin du serveur)
from calculs import parente, vies
from stockage.graphe import Graphe


def graphe(couples: dict) -> Graphe:
    """couples : id → (père, mère, enfants)."""
    with closing(sqlite3.connect(":memory:")) as base:
        base.executescript("CREATE TABLE couples (id, pere, mere, annee); CREATE TABLE filiations (couple, enfant, rang)")
        for c, (pere, mere, enfants) in couples.items():
            base.execute("INSERT INTO couples VALUES (?, ?, ?, NULL)", (c, pere, mere))
            base.executemany("INSERT INTO filiations VALUES (?, ?, ?)", [(c, e, k) for k, e in enumerate(enfants)])
        return Graphe(base)


class Vies(unittest.TestCase):
    def test_situer(self):
        def d(naissance, deces=None, vivant=False, signe=""):
            return {"naissance": naissance, "signe_naissance": signe, "deces": deces, "vivant": vivant}
        liens = graphe({1: (3, 4, [5])})
        situees = vies.situer({1: d(1800, 1850), 2: d(1700, 1770), 3: d(1700), 4: d(None), 5: d(1765), 6: d(1980, vivant=True), 7: d(1990),
                                     8: d(1800, 1795)}, liens, 2026)
        self.assertNotIn(4, situees)
        self.assertEqual(situees[3].fin, 1765)          # vivait encore à la naissance de son enfant, malgré une médiane de 60 ans
        self.assertEqual(situees[5].fin, 1765 + 60)
        self.assertEqual((situees[6].fin, situees[7].fin), (2026, 2026))
        self.assertEqual(situees[8].fin, 1800)          # dates contradictoires : jamais avant la naissance


class Parente(unittest.TestCase):
    # 1 × 2 → 3, 4 ; 1 × 5 → 6 (demi) ; 3 × 7 → 8 ; 4 × 9 → 10 ; 10 × 11 → 12 ; 8 × 13 ; 20 isolé
    LIENS = {1: (1, 2, [3, 4]), 2: (1, 5, [6]), 3: (3, 7, [8]), 4: (4, 9, [10]), 5: (10, 11, [12]), 6: (8, 13, [])}
    FEMMES = {2, 4, 5, 7, 11, 12, 13}

    def dire(self, a, b, liens=None):
        liens = graphe(liens or self.LIENS)
        return [(e.lien, e.personne) for e in parente.decrire(liens, parente.chemin(liens, a, b), self.sexe)]

    def sexe(self, p):
        return "F" if p in self.FEMMES else "M"

    def test_liens(self):
        for a, b, attendu in ((3, 4, "frère"), (4, 3, "sœur"), (3, 6, "demi-frère"), (1, 3, "père"), (1, 8, "grand-père"), (2, 12, "arrière-grand-mère"),
                              (8, 1, "petit-fils"), (3, 10, "oncle"), (4, 8, "tante"), (3, 12, "grand-oncle"), (12, 3, "petite-nièce"), (10, 8, "cousin germain"),
                              (12, 8, "cousine germaine à 1 génération d'écart")):
            with self.subTest(a=a, b=b):
                self.assertEqual(self.dire(a, b), [(attendu, b)])

    def test_alliances(self):
        self.assertEqual(self.dire(7, 3), [("conjointe", 3)])
        self.assertEqual(self.dire(7, 4), [("conjointe", 3), ("frère", 4)])
        self.assertEqual(self.dire(13, 10), [("conjointe", 8), ("cousin germain", 10)])

    def test_noms_lointains(self):
        self.assertEqual(parente.nommer(0, 5, "M"), "arrière-arrière-arrière-grand-père")
        self.assertEqual(parente.nommer(0, 8, "F"), "ancêtre à la 8e génération")
        self.assertEqual(parente.nommer(1, 9, "F"), "sœur d'un ancêtre à la 8e génération")
        self.assertEqual(parente.nommer(3, 3, "F"), "cousine issue de germains")
        self.assertEqual(parente.nommer(6, 4, "M"), "cousin au 3e degré à 2 générations d'écart")

    def test_sans_lien_et_sang(self):
        liens = graphe(self.LIENS)
        self.assertIsNone(parente.chemin(liens, 1, 20))
        self.assertIsNone(parente.par_le_sang(liens, 7, 4, self.sexe))
        self.assertEqual(parente.par_le_sang(liens, 10, 8, self.sexe), "cousin germain")


if __name__ == "__main__":
    unittest.main()
