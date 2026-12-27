"""Fichiers d'essai livrés dans `exemples/` : identiques aux familles fictives des tests, donc sans personne réelle."""

import unittest

import fictif


class Exemples(unittest.TestCase):
    def test_identiques_aux_familles_fictives(self):
        livres = {f.name: f.read_text(encoding="utf-8") for f in fictif.EXEMPLES.glob("*.ged")}
        self.assertEqual(livres, fictif.exemples(), "les réécrire : python tests/fictif.py")


if __name__ == "__main__":
    unittest.main()
