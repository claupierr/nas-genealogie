"""Carte des migrations : lieux douteux signalés, propositions, déplacements attestés, corrections qui survivent à un rafraîchissement."""

import time
import unittest

import socle
SOURCE, DONNEES = socle.preparer()
import fictif  # noqa: E402
from calculs import deplacements, localisation  # noqa: E402
from calculs.deplacements import DECES, ENFANT, NAISSANCE, UNION, Fait  # noqa: E402
from calculs.localisation import ABSENT, CORRIGE, DOUTEUX, ECARTE, FICHIER, Site  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from importation.moteur import moteur  # noqa: E402
from principal import app  # noqa: E402

LYON, VILLEURBANNE, PARIS, ARRAS = (45.75, 4.85), (45.77, 4.88), (48.85, 2.35), (50.29, 2.78)


def site(commune, lu=None, code="", departement="Rhône", pays="FRANCE"):
    return Site(commune.lower(), commune, code, departement, pays, lu)


class Localisation(unittest.TestCase):
    SITES = [site("Lyon", LYON, "69000"), site("Villeurbanne", VILLEURBANNE, "69100"), site("Tarare", (45.9, 4.43), "69170"), site("Bron", PARIS, "69500"),
             site("Lyon-Saint Jean", None, "69000"), site("Oullins", None, "69600"), site("Vaise", None, "69100")]

    def test_position_contraire_au_departement(self):
        etats = [s.etat for s in localisation.situer(self.SITES, {})]
        self.assertEqual(etats, [FICHIER, FICHIER, FICHIER, DOUTEUX, ABSENT, ABSENT, ABSENT])
        self.assertIsNone(localisation.situer(self.SITES, {})[3].point)  # jamais dessinée avant d'être vérifiée
        self.assertEqual([s.etat for s in localisation.situer(self.SITES[2:4], {})], [FICHIER, FICHIER])  # département trop peu connu pour trancher

    def test_corrections(self):
        situations = localisation.situer(self.SITES, {"bron": VILLEURBANNE, "lyon": PARIS, "oullins": None})
        self.assertEqual((situations[3], situations[0]), ((VILLEURBANNE, CORRIGE), (PARIS, CORRIGE)))
        self.assertEqual(situations[5], (None, ECARTE))

    def test_propositions(self):
        villes = [("Rome", "IT", 41.9, 12.5), ("Tripoli", "LY", 32.9, 13.2), ("Tripoli", "LB", 34.4, 35.8), ("Santa Cruz", "ES", 1.0, 1.0), ("Santa Cruz", "ES", 2.0, 2.0)]
        p = localisation.Propositions(self.SITES, localisation.situer(self.SITES, {}), villes, {"italie": "IT", "liban": "LB", "espagne": "ES"})
        self.assertEqual(p.pour(self.SITES[4]), (LYON, "comme Lyon"))
        self.assertEqual(p.pour(self.SITES[6]), (VILLEURBANNE, "près de Villeurbanne, même code postal"))
        self.assertIsNone(p.pour(self.SITES[5]))
        self.assertLess(localisation.distance(p.alentours(self.SITES[5]), LYON), 30)
        self.assertEqual(p.pour(site("ROME", pays="ITALIE", departement=""))[0], (41.9, 12.5))
        self.assertEqual(p.pour(site("Tripoli", pays="LIBAN", departement=""))[0], (34.4, 35.8))
        for ambigu in (site("Santa Cruz", pays="ESPAGNE", departement=""), site("Rome", pays="", departement="")):
            self.assertIsNone(p.pour(ambigu))  # homonymes, ou pays inconnu : rien au hasard

    def test_distance(self):
        self.assertAlmostEqual(localisation.distance(LYON, PARIS), 392, delta=3)
        self.assertEqual(localisation.distance(LYON, LYON), 0)


class Deplacements(unittest.TestCase):
    POINTS = [LYON, VILLEURBANNE, PARIS, ARRAS, None]

    def suite(self, *faits, minimum=10):
        faits = [Fait(t, f"{an}-01-01" if an else "", an, "", s) for t, an, s in faits]
        return [(de, f.site, f.annee) for de, f in deplacements.deplacements(faits, self.POINTS, minimum)]

    def test_successifs(self):
        self.assertEqual(self.suite((NAISSANCE, 1800, 0), (UNION, 1825, 2), (ENFANT, 1826, 2), (DECES, 1870, 0)), [(0, 2, 1825), (2, 0, 1870)])

    def test_distance_minimale(self):
        faits = (NAISSANCE, 1800, 0), (UNION, 1825, 1), (DECES, 1870, 2)
        self.assertEqual(self.suite(*faits), [(0, 2, 1870)])
        self.assertEqual(self.suite(*faits, minimum=1), [(0, 1, 1825), (1, 2, 1870)])

    def test_lieu_ou_date_manquants(self):
        self.assertEqual(self.suite((NAISSANCE, 1800, 0), (UNION, 1825, 4), (UNION, 1826, None), (UNION, None, 3), (DECES, 1870, 2)), [(0, 2, 1870)])

    def test_enfant_posthume(self):
        self.assertEqual(self.suite((NAISSANCE, 1800, 0), (DECES, 1830, 0), (ENFANT, 1831, 2)), [])

    def test_rassembler(self):
        class Graphe:
            couples = {}
        def e(type_, debut, lieu):
            return {"personne": 1, "couple": None, "type": type_, "debut": debut, "fin": debut, "precision": "jour", "lieu": lieu}
        faits = deplacements.rassembler([e("BAPM", "1800-01-03", 2), e("BIRT", "1800-01-01", 1), e("BURI", "1850-01-05", 2), e("OCCU", None, None),
                                         e("DEAT", "1850-01-02", None), e("BIRT", "1800-01-01", 1)], {1: 0, 2: 1}, Graphe)[1]
        # la naissance avant le baptême ; l'inhumation seulement parce que le décès n'a pas de lieu
        self.assertEqual([(f.type, f.site) for f in faits], [(NAISSANCE, 0), (DECES, 1)])


class Routes(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        socle.installer(SOURCE, DONNEES)
        cls.client = cls.enterClassContext(TestClient(app))
        cls.importer(cls)

    def importer(self, decalage=0):
        fictif.ecrire(SOURCE, morel=fictif.gedcom(fictif.MOREL + fictif.DISPERSES, fictif.UNIONS_MOREL, decalage))
        self.client.post("/api/donnees/rafraichir").raise_for_status()
        limite = time.monotonic() + 30
        while moteur.etat()["phase"] == "construction":
            assert time.monotonic() < limite, moteur.etat()
            time.sleep(0.02)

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
