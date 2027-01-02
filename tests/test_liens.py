"""Routes de la parenté et du lien entre deux personnes, et mémoire du serveur, sur les familles fictives."""

import unittest
from datetime import date

import socle
SOURCE, DONNEES = socle.preparer()
import fictif  # noqa: E402
from serveur import Serveur  # noqa: E402


class Liens(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        fictif.ecrire(SOURCE)
        cls.client = cls.enterClassContext(Serveur(SOURCE, DONNEES))
        cls.client.lancer()
        cls.lire = cls.client.lire

    def test_liaison(self):
        r = self.lire("/api/liaison?de=1-I4&a=1-I1")
        ref = [p[r["champs"].index("ref")] for p in r["personnes"]]
        self.assertEqual(([ref[k] for k in r["chemin"]], r["pas"]), (["1-I4", "1-I3", "1-I1"], [1, 1]))
        self.assertEqual([[k if k is None else ref[k] for k in p] for p in r["parents"]], [["1-I4", "1-I3", None], ["1-I3", "1-I1", "1-I2"], ["1-I1", "1-I6", "1-I7"]])
        r = self.lire("/api/liaison?de=1-I5&a=1-I3")
        self.assertEqual((r["pas"], r["maries"]), ([0, 1], [True, False]))
        self.assertEqual([lien for lien, _ in r["etapes"]], ["beau-père"])  # ce que la seconde est pour la première
        r = self.lire("/api/liaison?de=1-I6&a=1-I14")
        self.assertEqual(([lien for lien, _ in r["etapes"]], r["maries"]), (["père"], [False]))
        r = self.lire("/api/liaison?de=1-I6&a=1-I7")  # mari et femme, cousins aussi : le plus court, puis l'autre
        self.assertEqual((r["pas"], r["maries"], r["total"], [lien for lien, _ in r["etapes"]]), ([0], [True], 1, ["femme"]))

    def test_enfants_d_un_couple(self):
        """`portees` : combien d'enfants a le couple des parents de chaque personne dessinée, pour n'écrire qu'un nombre par couple."""
        r = self.lire("/api/arbre/1-I10")  # Pierre : Antoine et Claudine en ont deux
        ref = [p[r["champs"].index("ref")] for p in r["personnes"]]
        self.assertEqual({ref[enfant]: n for (enfant, *_), n in zip(r["parents"], r["portees"], strict=True)}["1-I10"], 2)

    def test_profil(self):
        """De quoi colorer chaque personne : métier et domaine, âges, enfants ; None pour l'inconnu."""
        r = self.lire("/api/arbre/1-I1")
        lues = {p["ref"]: [p[c] for c in ("metier", "domaine", "duree", "mariage", "enfants", "freres", "survivants", "consanguinite", "transmise")] for p in (dict(zip(r["champs"], ligne)) for ligne in r["personnes"])}
        self.assertEqual(lues["1-I1"], ["Instituteur", "Administration, école, santé", 75, 28, 1, 2, 1, 1 / 64, 1 / 64])  # lui compris ; Lucien, son demi-frère, a vécu un jour
        self.assertEqual(lues["1-I10"], [None, None, None, None, 1, 2, 2, None, None])  # Anne, sans date sûre, a eu un enfant
        fratrie = self.lire("/api/arbre/1-I6")  # Auguste, le père de Lucien
        lucien = next(p for p in (dict(zip(fratrie["champs"], ligne)) for ligne in fratrie["personnes"]) if p["ref"] == "1-I9")
        self.assertEqual([lucien[c] for c in ("duree", "freres", "survivants")], [None] * 3)  # mort avant 5 ans : sans couleur, comme un inconnu ; sa fiche compte les siens
        self.assertEqual(lues["1-I3"][5:7], [1, 1])  # enfant unique
        self.assertEqual(lues["1-I12"][5:7], [None, None])  # parents inconnus
        jour = date.today()
        self.assertEqual([lues[ref][2] for ref in ("1-I3", "1-I4", "1-I2", "1-I14")], [jour.year - 1948 - ((jour.month, jour.day) < (5, 8)), jour.year - 1976 - ((jour.month, jour.day) < (7, 20)), 87, None])  # deux vivants : leur âge aujourd'hui ; une morte ; une fin inconnue

    def test_fratrie_de_la_fiche(self):
        """Demi-frères compris, avec le parent partagé (1 : le père) ; le nombre qui colore compte en plus la personne."""
        for ref, attendue, survivants in (("1-I1", [("Lucien", 1)], 0), ("1-I9", [("Henri Louis", 1)], 1), ("1-I10", [("Anne", 0)], 1), ("1-I3", [], 0)):
            fiche = self.lire(f"/api/personnes/{ref}")
            self.assertEqual(([(p["prenoms"], p["communs"]) for p in fiche["fratrie"]], fiche["survivants"]), (attendue, survivants), ref)

    def test_parente(self):
        lien = self.lire("/api/parente?de=1-I1&a=1-I4")
        self.assertEqual([e["lien"] for e in lien["etapes"]], ["grand-père"])
        self.assertEqual([p["ref"] for p in lien["chemin"]], ["1-I1", "1-I3", "1-I4"])
        self.assertIsNone(lien["sang"])
        self.assertEqual([e["lien"] for e in self.lire("/api/parente?de=1-I5&a=1-I3")["etapes"]], ["gendre"])
        self.assertEqual(self.lire("/api/parente?de=1-I3&a=1-I3")["etapes"], [])

    def test_parents_apparentes(self):
        """Auguste et Marie, les parents d'Henri, sont cousins issus de germains par Antoine et Claudine."""
        ref = {cle: f"1-I{[p[0] for p in fictif.MOREL].index(cle) + 1}" for cle in ("henri", "auguste", "marie", "antoine", "claudine", "emile")}
        r = self.lire(f"/api/consanguinite/{ref['henri']}")
        self.assertEqual((r["coefficient"], r["pere"]["ref"], r["mere"]["ref"], r["total"], r["ancetres"], r["transmise"]), (1 / 64, ref["auguste"], ref["marie"], 1, [], 1 / 64))
        (branche,) = r["branches"]
        self.assertEqual((branche["lien"], branche["montees"], branche["descentes"]), ("cousin au 2e degré", 3, 3))
        self.assertEqual([a["ref"] for a in branche["ancetres"]], [ref["antoine"], ref["claudine"]])
        self.assertEqual((len(branche["chemin"]), branche["chemin"][0], branche["chemin"][-1]), (7, ref["auguste"], ref["marie"]))
        r = self.lire(f"/api/consanguinite/{ref['emile']}")  # son père, oui ; lui, non
        self.assertEqual((r["coefficient"], r["branches"], [(p["ref"], c) for p, c in r["ancetres"]], r["transmise"]), (None, [], [(ref["henri"], 1 / 64)], 1 / 128))
        r = self.lire(f"/api/consanguinite/{ref['antoine']}")
        self.assertEqual((r["coefficient"], r["pere"], r["mere"], r["ancetres"], r["transmise"]), (None, None, None, [], None))
        self.assertEqual(self.client.get("/api/consanguinite/9-I9").status_code, 404)

    def test_toutes_les_branches(self):
        """Henri descend d'Antoine par son père et par sa mère : la phrase et le dessin ont les deux lignes."""
        henri, antoine = (f"1-I{[p[0] for p in fictif.MOREL].index(cle) + 1}" for cle in ("henri", "antoine"))
        r = self.lire(f"/api/parente?de={henri}&a={antoine}")
        self.assertEqual((r["total"], [b["lien"] for b in r["branches"]]), (2, ["arrière-arrière-petit-fils"] * 2))
        self.assertEqual({(b["chemin"][0], b["chemin"][-1], len(b["chemin"])) for b in r["branches"]}, {(henri, antoine, 5)})
        r = self.lire(f"/api/liaison?de={henri}&a={antoine}")
        ref = [p[r["champs"].index("ref")] for p in r["personnes"]]
        lignes = [[[ref[k] for k in ligne] for ligne in b] for b in r["branches"]]
        self.assertEqual(([b[1] for b in lignes], len({tuple(b[0]) for b in lignes})), ([[antoine]] * 2, 2))
        self.assertIn([ref[k] for k in r["chemin"]], [b[0] for b in lignes])
        r = self.lire("/api/parente?de=1-I5&a=1-I3")  # par alliance seulement
        self.assertEqual((r["branches"], r["total"]), ([], 0))

    def test_cousins(self):
        """Marie est issue de germains d'Auguste : deux générations plus bas, aucun cousin d'Émile ; Noémie est la cousine de Jules. Les nombres viennent toujours, les personnes à la demande."""
        ref = {cle: f"1-I{[p[0] for p in fictif.MOREL].index(cle) + 1}" for cle in ("auguste", "marie", "jules", "noemie", "pierre", "anne", "emile")}
        nus = self.lire(f"/api/arbre/{ref['auguste']}")
        self.assertEqual(nus["cousins"], {"nombres": [0, 1, 0, 0, 0], "fratries": []})
        self.assertEqual(self.lire(f"/api/arbre/{ref['emile']}")["cousins"]["nombres"], [0] * 5)
        self.assertEqual(self.lire(f"/api/arbre/{ref['auguste']}?cousins=1"), nus)
        avec = self.lire(f"/api/arbre/{ref['auguste']}?cousins=2")
        de = [p[avec["champs"].index("ref")] for p in avec["personnes"]]
        self.assertEqual(avec["personnes"][:len(nus["personnes"])], nus["personnes"])
        ((ascendant, generation, communs, (membre,)),) = avec["cousins"]["fratries"]
        nommer = lambda branche: [de[branche[0]], [nommer(b) for b in branche[1]]]  # noqa: E731
        self.assertEqual((de[ascendant], generation, communs, nommer(membre)), (ref["pierre"], 2, 0, [ref["anne"], [[ref["noemie"], [[ref["marie"], []]]]]]))
        self.assertEqual(self.lire(f"/api/arbre/{ref['jules']}?cousins=5")["cousins"]["nombres"][0], 1)
        for refuse in ("6", "-1", "x"):
            self.assertEqual(self.client.get(f"/api/arbre/{ref['jules']}?cousins={refuse}").status_code, 422, refuse)

    def test_refus(self):
        for chemin in ("/api/parente?de=1-I1&a=9-I9", "/api/liaison?de=1-I1&a=9-I9"):
            self.assertIn(self.client.get(chemin).status_code, (400, 404), chemin)

    def test_memoire_suit_la_base(self):
        """Nouvelle base : nouveaux liens, sans redémarrer ; et de retour à la base précédente, les anciens."""
        def enfants():
            return len(self.lire("/api/arbre/1-I4")["personnes"])
        avant = enfants()
        fictif.ecrire(SOURCE, morel=fictif.gedcom(fictif.MOREL + [("zoe", "Zoé", "PERRIN", "F", "2 FEB 2004", fictif.LYON, "", "")],
                                                  [*fictif.UNIONS_MOREL[:2], ("paul", "sophie", ["zoe"], "4 AUG 2001"), *fictif.UNIONS_MOREL[3:]]))
        self.client.lancer()
        self.assertEqual(enfants(), avant + 1)
        self.client.post("/api/donnees/revenir").raise_for_status()
        self.assertEqual(enfants(), avant)


if __name__ == "__main__":
    unittest.main()
