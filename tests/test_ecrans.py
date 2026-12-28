"""Les écrans à onglets répètent leur en-tête et leur recherche, faute de moteur de gabarits : ils doivent rester identiques."""

import re
import unittest
from pathlib import Path

WEB = Path(__file__).resolve().parent.parent / "web"
ECRANS = ("index", "constellation", "carte", "statistiques")


def communs(ecran):
    page = (WEB / f"{ecran}.html").read_text(encoding="utf-8")
    blocs = re.search(r'<header class="barre">.*?</header>', page, re.S)[0], re.search(r'<section id="recherche".*?</section>', page, re.S)[0]
    return [bloc.replace(' aria-current="page"', "") for bloc in blocs]


class Ecrans(unittest.TestCase):
    def test_en_tetes_identiques(self):
        for ecran in ECRANS[1:]:
            with self.subTest(ecran=ecran):
                self.assertEqual(communs(ecran), communs(ECRANS[0]))


if __name__ == "__main__":
    unittest.main()
