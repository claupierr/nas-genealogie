"""Carte des migrations : lieux douteux signalés, propositions, déplacements attestés, corrections qui survivent à un rafraîchissement."""

import unittest

import socle
SOURCE, DONNEES = socle.preparer()
import fictif  # noqa: E402
from serveur import Serveur  # noqa: E402

ABSENT, CORRIGE, DOUTEUX, ECARTE = "absent", "corrige", "douteux", "ecarte"


class Routes(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.client = cls.enterClassContext(Serveur(SOURCE, DONNEES))
        cls.importer(cls)

    def importer(self, decalage=0):
        fictif.ecrire(SOURCE, morel=fictif.gedcom(fictif.MOREL + fictif.DISPERSES, fictif.UNIONS_MOREL, decalage))
        self.client.lancer()

    def tearDown(self):
        self.corriger(*({"cle": li["cle"], "point": None} for li in self.lire("/api/lieux")))

    def lire(self, chemin):
        reponse = self.client.get(chemin)
        self.assertEqual(reponse.status_code, 200, reponse.text)
        return reponse.json()

    def corriger(self, *corrections, code=200):
        reponse = self.client.put("/api/lieux", json={"corrections": list(corrections)})
        self.assertEqual(reponse.status_code, code, reponse.text)

    def etats(self):
        return {li["commune"]: li["etat"] for li in self.lire("/api/lieux")}

    def test_trajets(self):
        carte = self.lire("/api/carte?perimetre=tous")
        noms, sites = [p[2] for p in carte["personnes"]], [s[1] for s in carte["sites"]]
        trajets = {(noms[p], sites[de], sites[a], an) for p, de, a, an, _ in carte["trajets"]}
        self.assertIn(("Auguste", "Privas", "Lyon", 1919), trajets)  # naissance de son fils Henri
        self.assertNotIn("Privas-le-Vieux", sites)
        self.assertEqual(carte["absents"]["a_verifier"], 2)
        self.assertLessEqual({p[0] for p in self.lire("/api/carte")["personnes"]}, {p[0] for p in carte["personnes"]})

    def test_distance_minimale(self):
        self.client.patch("/api/reglages", json={"distance_min": 300}).raise_for_status()
        self.addCleanup(self.client.patch, "/api/reglages", json={"distance_min": 10})
        self.assertFalse([t for t in self.lire("/api/carte?perimetre=tous")["trajets"] if t[3] == 1919])
        self.assertEqual(self.client.patch("/api/reglages", json={"distance_min": 0}).status_code, 400)

    def test_lieu_et_parcours(self):
        lieu = self.lire("/api/carte/lieu?perimetre=tous&cle=arras|62000|pas de calais|france")
        self.assertEqual(lieu["commune"], "Arras")
        self.assertIn("Berthe", [p[2] for p in lieu["personnes"]])
        self.assertEqual([e["commune"] for e in self.lire("/api/parcours/1-I6")], ["Privas", "Lyon"])
        self.assertEqual(self.client.get("/api/carte/lieu?cle=ailleurs").status_code, 404)
        self.assertEqual(self.client.get("/api/parcours/1-I999").status_code, 404)

    def test_correction_survit_au_rafraichissement(self):
        self.assertEqual(self.etats(), {"Aubenas": ABSENT, "Privas-le-Vieux": DOUTEUX})
        cles = {li["commune"]: li["cle"] for li in self.lire("/api/lieux")}
        self.corriger({"cle": cles["Aubenas"], "point": [44.62, 4.39]}, {"cle": cles["Privas-le-Vieux"], "point": "ecarte"})
        self.assertIn("Aubenas", [s[1] for s in self.lire("/api/carte?perimetre=tous")["sites"]])  # sans attendre un rafraîchissement
        self.importer(decalage=100)
        self.assertEqual(self.etats(), {"Aubenas": CORRIGE, "Privas-le-Vieux": ECARTE})
        self.assertIn([44.62, 4.39], [s[4:] for s in self.lire("/api/carte?perimetre=tous")["sites"]])
        self.importer()

    def test_corrections_refusees(self):
        cle = self.lire("/api/lieux")[0]["cle"]
        for point in ([91, 0], [0, 181], [1], "ailleurs", [True, 1], ["1", 2]):
            self.corriger({"cle": cle, "point": point}, code=400)
        self.corriger({"cle": "inconnue", "point": [1, 1]}, code=404)
        self.assertEqual(self.etats()["Aubenas"], ABSENT)

    def test_recherche(self):
        trouves = self.lire("/api/lieux/recherche?q=lyon")
        self.assertEqual(trouves[0]["precision"], "Rhône, FRANCE")  # une commune de l'arbre avant les villes du monde
        self.assertIn("France", [t["precision"] for t in trouves])
        self.assertEqual(self.lire("/api/lieux/recherche?q=%20"), [])


if __name__ == "__main__":
    unittest.main()
