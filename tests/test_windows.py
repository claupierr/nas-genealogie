"""Ce qui diffère sous Windows, vérifiable partout : bascule d'une base en cours de lecture, réglages du Bloc-notes, lanceur."""

import mimetypes
import os
import socket
import sys
import threading
import unittest
from pathlib import Path
from unittest import mock

import socle
socle.preparer()
import configuration  # noqa: E402
import principal  # noqa: E402, F401  (déclare les types de fichiers)
from stockage import bascule  # noqa: E402

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "windows"))
import lanceur  # noqa: E402


class Bascule(unittest.TestCase):
    def setUp(self):
        self.dossier = socle.dossier_jetable("genealogie-bascule-")
        self.neuve, self.base = self.dossier / "neuve", self.dossier / "base"
        self.neuve.write_text("neuve")
        self.base.write_text("ancienne")

    def test_attend_la_fin_d_une_lecture(self):
        refus = [PermissionError(13, "fichier ouvert")] * 3
        vrai = Path.replace

        def remplacer(chemin, cible):
            if refus:
                raise refus.pop()
            return vrai(chemin, cible)

        with mock.patch.object(bascule, "DELAI", 5), mock.patch.object(bascule, "PAUSE", 0), mock.patch.object(Path, "replace", remplacer):
            bascule.remplacer(self.neuve, self.base)
        self.assertEqual((refus, self.base.read_text(), self.neuve.exists()), ([], "neuve", False))

    def test_renonce_apres_le_delai(self):
        with mock.patch.object(bascule, "DELAI", 0), mock.patch.object(Path, "replace", side_effect=PermissionError(13, "fichier ouvert")):
            self.assertRaises(PermissionError, bascule.remplacer, self.neuve, self.base)
        self.assertEqual(self.base.read_text(), "ancienne")

    @unittest.skipUnless(os.name == "nt", "verrou propre à Windows")
    def test_fichier_vraiment_ouvert(self):
        ouvert = self.base.open("rb")
        threading.Timer(0.5, ouvert.close).start()
        bascule.remplacer(self.neuve, self.base)
        self.assertEqual(self.base.read_text(), "neuve")

    def test_double_sans_lien_physique(self):
        with mock.patch.object(Path, "hardlink_to", side_effect=OSError(1, "clé USB")):
            bascule.doubler(self.base, self.neuve)
        self.assertEqual((self.neuve.read_text(), self.base.read_text()), ("ancienne", "ancienne"))


class Reglages(unittest.TestCase):
    def test_env_du_bloc_notes(self):
        fichier = socle.dossier_jetable("genealogie-env-") / ".env"
        fichier.write_bytes('GENEALOGIE_SOURCE="C:\\Users\\Zoé\\Mes arbres"\r\n'.encode("utf-8-sig"))
        self.assertEqual(configuration._lire_env(fichier), {"GENEALOGIE_SOURCE": "C:\\Users\\Zoé\\Mes arbres"})

    def test_chemin_relatif_au_projet(self):
        with mock.patch.dict(os.environ, {"GENEALOGIE_SOURCE": "gedcom"}):
            self.assertEqual(configuration._chemin("GENEALOGIE_SOURCE", Path("x")), configuration.RACINE / "gedcom")

    def test_types_des_fichiers(self):
        self.assertEqual([mimetypes.guess_type(f"a{s}")[0] for s in (".js", ".mjs", ".css", ".svg")],
                         ["text/javascript", "text/javascript", "text/css", "image/svg+xml"])


class Lanceur(unittest.TestCase):
    def test_reglages_crees_une_seule_fois(self):
        racine = socle.dossier_jetable("genealogie-lanceur-")
        chemin = lanceur.creer_reglages(racine)
        self.assertEqual(configuration._lire_env(chemin), {"GENEALOGIE_SOURCE": "gedcom"})
        chemin.write_text("GENEALOGIE_SOURCE=ailleurs", encoding="utf-8")
        lanceur.creer_reglages(racine)
        self.assertEqual(chemin.read_text(encoding="utf-8"), "GENEALOGIE_SOURCE=ailleurs")

    def test_port_pris_par_un_autre_logiciel(self):
        with socket.socket() as autre:
            autre.bind((lanceur.ADRESSE, 0))
            autre.listen()
            pris = autre.getsockname()[1]
            with socket.socket() as sonde:
                sonde.bind((lanceur.ADRESSE, 0))
                libre = sonde.getsockname()[1]
            with mock.patch.object(lanceur, "PORTS", (pris, libre)), mock.patch.object(lanceur, "repond", return_value=False):
                port, prise = lanceur.reserver()
                prise.close()
            self.assertEqual(port, libre)
            with mock.patch.object(lanceur, "PORTS", (pris,)), mock.patch.object(lanceur, "repond", return_value=True):
                self.assertEqual(lanceur.reserver(), (pris, None))


if __name__ == "__main__":
    unittest.main()
