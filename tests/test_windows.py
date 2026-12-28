"""Lanceur du ZIP Windows, vérifiable partout : réglages du premier lancement, choix du port."""

import socket
import sys
import unittest
from pathlib import Path
from unittest import mock

import socle

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "windows"))
import lanceur  # noqa: E402


class Lanceur(unittest.TestCase):
    def test_reglages_crees_une_seule_fois(self):
        racine = socle.dossier_jetable("genealogie-lanceur-")
        chemin = lanceur.creer_reglages(racine)
        self.assertEqual([li for li in chemin.read_text(encoding="utf-8").splitlines() if li and not li.startswith("#")], ["GENEALOGIE_SOURCE=gedcom"])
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
