"""Session gardée par le serveur : valeurs contrôlées, deux appareils à la fois, personne disparue ; fin de vie jointe à chaque personne."""

import time
import unittest
from contextlib import closing

import socle
SOURCE, DONNEES = socle.preparer()
import configuration  # noqa: E402
import fictif  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from importation.moteur import moteur  # noqa: E402
from principal import app  # noqa: E402
from stockage import choix, session  # noqa: E402


class Session(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        socle.installer(SOURCE, DONNEES)
        fictif.ecrire(SOURCE)
        cls.client = TestClient(app)
        cls.client.post("/api/donnees/rafraichir").raise_for_status()
        limite = time.monotonic() + 30
        while moteur.etat()["phase"] == "construction":
            assert time.monotonic() < limite, moteur.etat()
            time.sleep(0.05)

    def setUp(self):
        with closing(choix.ouvrir(configuration.CHOIX)) as connexion, connexion:
            connexion.execute("DELETE FROM reglages WHERE cle = 'session'")

    def modifier(self, **changements) -> dict:
        reponse = self.client.patch("/api/session", json=changements)
        reponse.raise_for_status()
        return reponse.json()

    def test_valeurs(self):
        self.assertEqual(self.client.get("/api/etat").json()["session"], {"de": "1850", "personne": None})
        self.assertEqual(self.modifier(sens="descendants", a="1950")["sens"], "descendants")
        suite = self.modifier(sens="ailleurs", a=None, de="tout", branche=3)  # une valeur invalide laisse l'ancienne, sans perdre les autres
        self.assertEqual((suite["sens"], suite["a"], suite["de"], "branche" in suite), ("descendants", None, "tout", False))
        self.assertEqual(self.client.patch("/api/session", json={"inconnue": "1"}).status_code, 400)

    def test_reglages_des_dessins(self):
        suite = self.modifier(coloration="duree", bulle_max=240, trait_min=0.5, rotation=-90)
        self.assertEqual([suite[c] for c in ("coloration", "bulle_max", "trait_min", "rotation")], ["duree", 240, 0.5, -90])
        self.assertEqual({c: v for c, v in self.modifier(degrade="pubu", palette="set1").items() if c in ("degrade", "palette")}, {"degrade": "pubu", "palette": "set1"})
        suite = self.modifier(degrade=None, palette=None)
        self.assertEqual(self.modifier(degrade="paired", palette="ylorrd", coloration="fichier", bulle_max=241, trait_min="2", rotation=True), suite)  # hors bornes, ou d'un autre genre

    def test_deux_appareils(self):
        with closing(choix.ouvrir(configuration.CHOIX)) as un, closing(choix.ouvrir(configuration.CHOIX)) as deux:
            session.modifier(un, {"barre_de": "1700"})
            session.modifier(deux, {"barre_a": "1900"})
            self.assertEqual([session.lire(un)[c] for c in ("barre_de", "barre_a")], ["1700", "1900"])

    def test_personne_disparue(self):
        ref = self.client.get("/api/etat").json()["centrale"]
        self.modifier(personne=ref)
        self.assertEqual(self.client.get("/api/etat").json()["session"]["personne"], ref)
        self.modifier(personne="9-I999")
        self.assertIsNone(self.client.get("/api/etat").json()["session"]["personne"])


if __name__ == "__main__":
    unittest.main()
