"""Session gardée par le serveur : valeurs contrôlées, deux appareils à la fois, personne disparue ; fin de vie jointe à chaque personne."""

import sqlite3
import unittest
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing

import socle
SOURCE, DONNEES = socle.preparer()
import fictif  # noqa: E402
from serveur import Serveur  # noqa: E402


class Session(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        fictif.ecrire(SOURCE)
        cls.client = cls.enterClassContext(Serveur(SOURCE, DONNEES))
        cls.client.lancer()

    def setUp(self):
        with closing(sqlite3.connect(DONNEES / "choix.sqlite")) as connexion, connexion:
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
        suite = self.modifier(coloration="duree", cercle_max=120, cercle_min=3.5, rotation=-90)
        self.assertEqual([suite[c] for c in ("coloration", "cercle_max", "cercle_min", "rotation")], ["duree", 120, 3.5, -90])
        self.assertEqual({c: v for c, v in self.modifier(degrade="pubu", palette="set1").items() if c in ("degrade", "palette")}, {"degrade": "pubu", "palette": "set1"})
        suite = self.modifier(degrade=None, palette=None)
        self.assertEqual(self.modifier(degrade="paired", palette="ylorrd", coloration="fichier", cercle_max=121, cercle_min="4", rotation=True), suite)  # hors bornes, ou d'un autre genre

    def test_deux_appareils(self):
        """Chacun ne change que ce qu'il envoie, même au même instant : aucun changement ne se perd."""
        changements = [{"barre_de": "1700"}, {"barre_a": "1900"}, {"sens": "descendants"}, {"cercle_max": 120}, {"cercle_min": 3.5}, {"rotation": -90}]
        with ThreadPoolExecutor(len(changements)) as appareils:
            list(appareils.map(lambda c: self.modifier(**c), changements))
        gardee = self.client.lire("/api/etat")["session"]
        for c in changements:
            self.assertLessEqual(c.items(), gardee.items())

    def test_personne_disparue(self):
        ref = self.client.get("/api/etat").json()["centrale"]
        self.modifier(personne=ref)
        self.assertEqual(self.client.get("/api/etat").json()["session"]["personne"], ref)
        self.modifier(personne="9-I999")
        self.assertIsNone(self.client.get("/api/etat").json()["session"]["personne"])


if __name__ == "__main__":
    unittest.main()
