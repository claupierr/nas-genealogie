"""Routes de la parenté et du lien entre deux personnes, et mémoire du serveur, sur les familles fictives."""

import shutil
import time
import unittest
from contextlib import closing

import socle
SOURCE, DONNEES = socle.preparer()
import configuration  # noqa: E402
import fictif  # noqa: E402
from api.memoire import memoire  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from importation.moteur import moteur  # noqa: E402
from principal import app  # noqa: E402
from stockage import arbre  # noqa: E402


class Liens(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        socle.installer(SOURCE, DONNEES)
        cls.client = cls.enterClassContext(TestClient(app))
        fictif.ecrire(SOURCE)
        cls.lancer(cls, "/api/donnees/rafraichir")

    def lancer(self, chemin):
        self.client.post(chemin).raise_for_status()
        limite = time.monotonic() + 30
        while moteur.etat()["phase"] == "construction":
            assert time.monotonic() < limite, moteur.etat()
            time.sleep(0.02)

    def lire(self, chemin):
        reponse = self.client.get(chemin)
        self.assertEqual(reponse.status_code, 200, reponse.text)
        return reponse.json()

    def test_liaison(self):
        r = self.lire("/api/liaison?de=1-I4&a=1-I1")
        ref = [p[r["champs"].index("ref")] for p in r["personnes"]]
        self.assertEqual(([ref[k] for k in r["chemin"]], r["pas"], r["sang"]), (["1-I4", "1-I3", "1-I1"], [1, 1], True))
        self.assertEqual([[k if k is None else ref[k] for k in p] for p in r["parents"]], [["1-I4", "1-I3", None], ["1-I3", "1-I1", "1-I2"]])
        r = self.lire("/api/liaison?de=1-I5&a=1-I3")
        self.assertEqual((r["pas"], r["sang"]), ([0, 1], False))

    def test_profil(self):
        """De quoi colorer chaque personne : métier et domaine, âges, enfants ; None pour l'inconnu."""
        r = self.lire("/api/arbre/1-I1")
        lues = {p["ref"]: [p[c] for c in ("metier", "domaine", "duree", "mariage", "enfants")] for p in (dict(zip(r["champs"], ligne)) for ligne in r["personnes"])}
        self.assertEqual(lues["1-I1"], ["Instituteur", "Administration, école, santé", 75, 28, 1])
        self.assertEqual(lues["1-I10"], [None, None, None, None, 1])

    def test_parente(self):
        lien = self.lire("/api/parente?de=1-I1&a=1-I4")
        self.assertEqual([e["lien"] for e in lien["etapes"]], ["grand-père"])
        self.assertEqual([p["ref"] for p in lien["chemin"]], ["1-I1", "1-I3", "1-I4"])
        self.assertIsNone(lien["sang"])
        self.assertEqual([e["lien"] for e in self.lire("/api/parente?de=1-I5&a=1-I3")["etapes"]], ["conjoint", "fille"])
        self.assertEqual(self.lire("/api/parente?de=1-I3&a=1-I3")["etapes"], [])

    def test_refus(self):
        for chemin in ("/api/parente?de=1-I1&a=9-I9", "/api/liaison?de=1-I1&a=9-I9"):
            self.assertIn(self.client.get(chemin).status_code, (400, 404), chemin)

    def test_memoire_suit_la_base(self):
        """Nouvelle base : nouveaux liens ; une connexion restée sur l'ancienne ne laisse pas les siens aux suivantes."""
        copie = DONNEES / "ancienne.sqlite"  # la base elle-même, gardée ouverte, ne pourrait pas être remplacée sous Windows
        shutil.copyfile(configuration.BASE, copie)
        with closing(arbre.ouvrir(copie)) as ancienne:
            avant = memoire.graphe(ancienne)
            fictif.ecrire(SOURCE, morel=fictif.gedcom(fictif.MOREL + [("zoe", "Zoé", "PERRIN", "F", "2 FEB 2004", fictif.LYON, "", "")],
                                                      [*fictif.UNIONS_MOREL[:2], ("paul", "sophie", ["zoe"], "4 AUG 2001"), *fictif.UNIONS_MOREL[3:]]))
            self.lancer("/api/donnees/rafraichir")
            memoire.graphe(ancienne)
            with closing(arbre.ouvrir(configuration.BASE)) as nouvelle:
                apres = memoire.graphe(nouvelle)
        self.assertEqual(sum(len(c.enfants) for c in apres.couples.values()), sum(len(c.enfants) for c in avant.couples.values()) + 1)
        fictif.ecrire(SOURCE)
        self.lancer("/api/donnees/rafraichir")


if __name__ == "__main__":
    unittest.main()
