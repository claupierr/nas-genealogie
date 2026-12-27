"""Calculs sur de petites familles : boucle, jonction, estimation, anomalies, rapprochement et recherche d'une personne renumérotée."""

import unittest

import socle  # noqa: F401 (chemin du serveur)
from calculs import anomalies, branches, estimation, reunion
from rapprochement.identite import comparer
from rapprochement.texte import neutraliser


def fiche(naissance=None, deces=None, sexe="M", signe="", signe_deces=""):
    return {"naissance": naissance, "signe_naissance": signe, "deces": deces, "signe_deces": signe_deces, "sexe": sexe}


def identite(**champs):
    return {"nom": "morel", "prenoms": "auguste", "sexe": "M", "naissance": None, "deces": None, "commune": "", "parents": ["", ""], "conjoints": [], **champs}


class Calculs(unittest.TestCase):
    def test_boucle(self):
        # 1 → 2 → 3 → 1, dont descend 4 ; 5 et 6 sont sains
        self.assertEqual(branches.boucles({1: {2}, 2: {3}, 3: {1}, 4: {1}, 5: {6}}), {1, 2, 3})
        self.assertEqual([a[0] for a in anomalies.relever({1: fiche(), 2: fiche()}, {1: {2}, 2: {1}})], ["Boucle", "Boucle"])

    def test_branches(self):
        # 1 × 2 (communs) ont 3 ; 3 × 4 ont 5 ; ascendance de 1 : 10 (fichier 1), de 2 : 20 (fichier 2)
        fichiers = {1: {1, 2}, 2: {1, 2}, 3: {1, 2}, 4: {1}, 5: {2}, 10: {1}, 20: {2}, 11: {1}}
        couples = [(1, 1, 2, None), (2, 3, 4, None), (3, 10, None, None), (4, 20, None, None)]
        enfants, parents = {1: [3], 2: [5], 3: [1, 11], 4: [2]}, {3: {1, 2}, 5: {3, 4}, 1: {10}, 11: {10}, 2: {20}}
        resultat, jonction = branches.repartir(fichiers, couples, enfants, parents)
        self.assertEqual(jonction, (1, 2))
        self.assertEqual(resultat, {1: 1, 2: 2, 3: 0, 4: 0, 5: 0, 10: 1, 20: 2, 11: 1})
        self.assertIsNone(branches.repartir({p: {1} for p in fichiers}, couples, enfants, parents)[1])

    def test_estimation(self):
        personnes = {1: fiche(), 2: fiche(1700, sexe="F"), 3: fiche(1725), 4: fiche(), 5: fiche(1690, signe="av"), 6: fiche(), 7: fiche(deces=1701)}
        couples = [(1, 1, 2, 1722), (2, 3, None, None), (3, 5, None, None), (4, 7, None, 1740)]
        estimees = estimation.estimer(personnes, couples, {1: [3], 2: [4], 3: [2]})
        self.assertEqual(estimees[1], 1722 - 27)             # mariage moins l'âge moyen
        self.assertEqual(estimees[4], 1725 + 32)             # père connu
        self.assertLessEqual(estimees[5], 1700 - 13)         # avant 1690, et au moins 13 ans avant sa fille
        self.assertNotIn(6, estimees)                        # rien ne la situe
        self.assertLessEqual(estimees[7], 1701)              # jamais après le décès
        self.assertEqual(set(estimees) & {2, 3}, set())      # une date connue n'est jamais remplacée

    def test_anomalies(self):
        personnes = {1: fiche(1700, 1690), 2: fiche(1700, 1810), 3: fiche(1705), 4: fiche(1640, sexe="F"), 5: fiche(1700, 1690, signe="av")}
        types = {(a[0].split()[0], a[1]) for a in anomalies.relever(personnes, {3: {2, 4}})}
        self.assertEqual(types, {("Décès", 1), ("Plus", 2), ("Parent", 2), ("Parent", 4)})

    def test_fusion_transitive(self):
        self.assertEqual(reunion.regrouper([1, 2, 3, 4], [(2, 3), (3, 1)]), {1: 1, 2: 1, 3: 1, 4: 4})


class Identite(unittest.TestCase):
    def test_comparaison(self):
        jour = ("1888-01-12", "1888-01-12")
        self.assertEqual(comparer(identite(naissance=jour), identite(naissance=jour)).score, 8)
        self.assertIsNone(comparer(identite(naissance=jour), identite(naissance=("1838-01-12", "1838-01-12"))))
        self.assertIsNone(comparer(identite(), identite(sexe="F")))
        self.assertLess(comparer(identite(commune="lyon"), identite(commune="arras")).score, comparer(identite(), identite()).score)

    def test_neutraliser(self):
        self.assertEqual(neutraliser("  Lebœuf-ÉLOI, d'Aÿ "), "leboeuf eloi d ay")


if __name__ == "__main__":
    unittest.main()
