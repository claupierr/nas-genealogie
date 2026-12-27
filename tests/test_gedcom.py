"""Lecture : dates et calendriers, encodages, découpage, fichiers abîmés, étiquettes sans rôle."""

import unittest

import socle  # noqa: F401 (chemin du serveur)
import fictif
from gedcom import dates, encodage
from gedcom.interpretation import Interprete
from gedcom.lecture import ErreurGedcom, enregistrements


class Dates(unittest.TestCase):
    def verifier(self, texte, debut, fin, precision, dit):
        self.assertEqual(tuple(dates.interpreter(texte)), (debut, fin, precision), texte)
        self.assertEqual(dates.en_francais(texte), dit)

    def test_formes(self):
        for cas in (
                ("8 NOV 1975", "1975-11-08", "1975-11-08", "jour", "8 novembre 1975"),
                ("1 FEB 1704", "1704-02-01", "1704-02-01", "jour", "1er février 1704"),
                ("FEB 1704", "1704-02-01", "1704-02-29", "mois", "février 1704"),
                ("1691", "1691-01-01", "1691-12-31", "annee", "1691"),
                ("BEF 1648", None, "1647-12-31", "avant", "avant 1648"),
                ("AFT 17 JAN 1633", "1633-01-18", None, "apres", "après 17 janvier 1633"),
                ("BET 1655 AND 1683", "1655-01-01", "1683-12-31", "intervalle", "entre 1655 et 1683"),
                ("FROM 1900 TO 1905", "1900-01-01", "1905-12-31", "intervalle", "de 1900 à 1905"),
                ("11 FEB 1699/00", "1700-02-11", "1700-02-11", "jour", "11 février 1700")):
            with self.subTest(cas[0]):
                self.verifier(*cas)
        self.assertEqual(dates.interpreter("ABT 1732").precision, "approximative")
        self.assertEqual(dates.annee(dates.interpreter("ABT 1732")), 1732)

    def test_calendrier_republicain(self):
        # repères publiés : 1er vendémiaire an I, 9 thermidor an II, 18 brumaire an VIII, 6e jour complémentaire de l'an III, 10 nivôse an XIV
        for texte, iso in (("1 VEND 1", "1792-09-22"), ("9 THER 2", "1794-07-27"), ("18 BRUM 8", "1799-11-09"), ("6 COMP 3", "1795-09-22"),
                           ("1 VEND 4", "1795-09-23"), ("1 VEND 8", "1799-09-23"), ("10 NIVO 14", "1805-12-31")):
            with self.subTest(texte):
                self.assertEqual(dates.interpreter(f"@#DFRENCH R@ {texte}")[:2], (iso, iso))
        self.assertEqual(dates.en_francais("@#DFRENCH R@ 21 FRUC 3"), "21 fructidor an III (7 septembre 1795)")
        self.assertEqual(dates.interpreter("FRENCH_R 9 THER 2").debut, "1794-07-27")  # écriture de la version 7.0

    def test_calendrier_julien(self):
        self.assertEqual(dates.interpreter("@#DJULIAN@ 4 OCT 1582").debut, "1582-10-14")  # veille du 15 octobre grégorien
        self.assertEqual(dates.interpreter("BET @#DJULIAN@ 1581 AND 1597").fin, "1598-01-10")  # le calendrier vaut pour les deux

    def test_illisibles(self):
        for texte in ("31 FEB 1700", "VERS LA TOUSSAINT", "(date inconnue)", "@#DFRENCH R@ 6 COMP 4", "@#DFRENCH R@ 1 VEND 15", "BET 1700 AND 1600", "0 JAN 1700"):
            with self.subTest(texte):
                self.assertIs(dates.interpreter(texte), dates.ILLISIBLE)
        self.assertEqual(dates.en_francais("(date inconnue)"), "date inconnue")


class Encodages(unittest.TestCase):
    texte = "0 HEAD\n1 CHAR {}\n0 @I1@ INDI\n1 NAME Élise Noémie/GÜNTHER/\n0 TRLR\n"

    def test_encodages(self):
        ansel = self.texte.format("ANSEL").replace("É", "\0E").replace("é", "\0e").replace("Ü", "\1U").encode("latin-1").replace(b"\0", b"\xe2").replace(b"\1", b"\xe8")
        for octets, attendu, avertis in (
                (self.texte.format("UTF-8").encode(), "UTF-8", 0), (self.texte.format("UTF-8").encode("utf-8-sig"), "UTF-8", 0),
                (self.texte.format("UNICODE").encode("utf-16"), "UTF-16", 0), (self.texte.format("ANSI").encode("cp1252"), "ANSI", 0),
                (ansel, "ANSEL", 0), (self.texte.format("UTF-8").encode("cp1252"), "ANSI", 1), (self.texte.format("ANSI").encode(), "UTF-8", 1)):
            with self.subTest(attendu):
                texte, lu, avertissements = encodage.decoder(octets)
                self.assertEqual((lu, len(avertissements)), (attendu, avertis))
                self.assertIn("Élise Noémie/GÜNTHER/", texte)


class Lecture(unittest.TestCase):
    def test_suites_et_etiquettes(self):
        avertis = []
        lus = {e.xref: e for e in enregistrements(fictif.gedcom(fictif.MOREL, fictif.UNIONS_MOREL), avertis.append)}
        interprete = Interprete()
        auguste = interprete.individu("@I6@", lus["@I6@"].enfants)
        self.assertEqual((auguste.nom, auguste.prenoms, auguste.sexe), ("MOREL", "Auguste", "M"))
        self.assertEqual(auguste.details["notes"], ["Première ligne\ndeuxième ligne, suite"])
        naissance = next(e for e in auguste.evenements if e.type == "BIRT")
        self.assertEqual((naissance.lieu[1], naissance.lieu[3], naissance.lieu[7:]), ("Privas", "Ardèche", (44.73, 4.6)))
        self.assertEqual(naissance.details["divers"], [["_FNA", "NO", []]])       # étiquette propre au logiciel : gardée
        self.assertEqual(interprete.inconnues["INDI.BIRT._FNA"], 1)               # et comptée
        self.assertEqual(avertis, [])

    def test_fichiers_abimes(self):
        entier = fictif.gedcom(fictif.MOREL, fictif.UNIONS_MOREL)
        for texte, motif in ((entier[:len(entier) // 2], "incomplet"), ("bonjour\n" * 50, "GEDCOM"), ("", "GEDCOM"),
                             (entier.replace("1 SEX", "§§ SEX"), "abîmé")):
            with self.subTest(motif), self.assertRaisesRegex(ErreurGedcom, motif):
                list(enregistrements(texte, lambda _: None))

    def test_ligne_coupee_toleree(self):
        avertis = []
        lignes = fictif.gedcom(fictif.MOREL, fictif.UNIONS_MOREL).replace("deuxième ligne,", "deuxième\nligne,")
        lus = {e.xref: e for e in enregistrements(lignes, avertis.append)}
        self.assertIn("deuxième\nligne,", str(Interprete().individu("", lus["@I6@"].enfants).details["notes"][0]))
        self.assertEqual(len(avertis), 1)


if __name__ == "__main__":
    unittest.main()
