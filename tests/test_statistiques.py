"""Statistiques : chaque nombre égale la longueur de la liste qu'il ouvre ; écritures proposées, jamais réunies d'office ; choix conservés."""

import unittest
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import urlencode

import socle
SOURCE, DONNEES = socle.preparer()
import fictif  # noqa: E402
from serveur import Serveur  # noqa: E402

# Un père, une mère, trois enfants et un petit-fils : prénom et métier transmis, écritures voisines, plusieurs métiers, décès au loin
FAMILLE = [("jb", "Jean Baptiste", "LEFEBVRE", "M", "1 JAN 1800", fictif.LYON, "2 FEB 1860", "1 OCCU Cultivateur, vigneron\n1 OCCU laboureur"),
           ("marthe", "Marthe", "LEFEBVRE", "F", "5 MAR 1802", fictif.LYON, "1 MAR 1880", "1 OCCU Cultivatrice"),
           ("jbf", "Jean-Baptiste", "LEFÈVRE", "M", "6 JUN 1826", fictif.LYON, "7 JUN 1890", "1 OCCU vigneron"),
           ("marthe2", "Marthe Anne", "LEFEBVRE", "F", "ABT 1828", fictif.LYON, "", ""),
           ("anonyme", "Enfant Anonyme", "?", "M", "1 FEB 1830", fictif.LYON, "1 FEB 1830", ""),
           ("petit", "Victor", "LEFÈVRE", "M", "3 MAR 1855", fictif.LYON, "", "")]
UNIONS = [("jb", "marthe", ["jbf", "marthe2", "anonyme"], "4 MAY 1825"), ("jbf", "", ["petit"], "")]
PERSONNES = fictif.MOREL + fictif.DISPERSES + FAMILLE
MESURES = ("prenoms", "prenoms_tous", "transmis", "transmis_tous", "transmis_de", "transmis_de_tous", "noms", "metiers", "metiers_repris", "domaines", "activites", "communes_naissance",
           "departements_naissance", "communes_deces", "departements_deces", "distances", "durees", "mortalite", "mariages", "enfants", "freres", "survivants")


class Nombres(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.client = cls.enterClassContext(Serveur(SOURCE, DONNEES))
        cls.importer(cls)

    def importer(self, decalage=0):
        fictif.ecrire(SOURCE, morel=fictif.gedcom(PERSONNES, [*fictif.UNIONS_MOREL, *UNIONS], decalage))
        self.decalage = decalage
        self.client.lancer()

    def tearDown(self):
        for domaine in ("prenoms", "noms", "metiers"):
            decidees = [{"variante": li["variante"]["cle"]} for li in self.lire("/api/regroupements", domaine=domaine) if li["decision"]]
            self.decider(domaine, *decidees)

    def de(self, cle, sens="ascendants", **plus):
        """Filtres d'une route : la lignée de cette personne."""
        return {"focus": f"1-I{[p[0] for p in PERSONNES].index(cle) + 1 + self.decalage}", "sens": sens, **plus}

    def lire(self, chemin, code=200, **parametres):
        reponse = self.client.get(f"{chemin}?{urlencode(parametres, doseq=True)}")
        self.assertEqual(reponse.status_code, code, reponse.text)
        return reponse.json()

    def decider(self, domaine, *decisions, code=200):
        reponse = self.client.put("/api/regroupements", json={"domaine": domaine, "decisions": list(decisions)})
        self.assertEqual(reponse.status_code, code, reponse.text)

    def liste(self, **parametres):
        """Lignes de toutes les pages."""
        lignes, total = [], None
        while total is None or len(lignes) < total:
            page = self.lire("/api/statistiques/liste", debut=len(lignes), **parametres)
            self.assertTrue(page["lignes"] or not page["total"])
            lignes, total = lignes + page["lignes"], page["total"]
        return lignes

    def lignes(self, mesure, sexe=None, **filtres):
        sections = self.lire("/api/statistiques", mesure=mesure, **filtres)["mesures"][mesure]["sections"]
        return {li["cle"]: li["n"] for s in sections if s["sexe"] == sexe for li in s["lignes"] if li["n"]}

    def test_chaque_nombre_est_la_longueur_de_sa_liste(self):
        """Toutes les mesures, tous leurs nombres, sous plusieurs filtres."""
        self.lire("/api/statistiques", 404, mesure="mesure_inconnue")
        filtres = [self.de("sophie"), self.de("petit"), self.de("jb", "descendants"), self.de("pierre", "descendants"), self.de("sophie", sexe="F"),
                   self.de("sophie", de=1820, a=1900), self.de("jb", "descendants", de=1826), self.de("petit", a=1870, sexe="M"),
                   self.de("jbf", "lignee"), self.de("henri", "lignee", a=1930), {"sens": "base"}, {"sens": "base", "sexe": "F", "de": 1850}, {"sens": "base", "branche": 2}]
        with ThreadPoolExecutor(4) as plusieurs:
            for ecarts in plusieurs.map(lambda cas: self.ecarts(*cas), [(mesure, filtre) for filtre in filtres for mesure in MESURES]):
                self.assertEqual(ecarts, [])

    def ecarts(self, mesure, filtre) -> list:
        """Nombres qui ne sont pas la longueur de la liste qu'ils ouvrent."""
        trouves, m = [], self.lire("/api/statistiques", mesure=mesure, **filtre)["mesures"][mesure]

        def verifier(n, sexe=None, **critere):
            """Un élément n'est jamais listé deux fois."""
            liste = [str(li) for li in self.liste(mesure=mesure, **filtre | ({"sexe": sexe} if sexe else {}), **{c: v for c, v in critere.items() if v is not None})]
            if not n == len(liste) == len(set(liste)):
                trouves.append((mesure, filtre, sexe, critere, n, len(liste), len(set(liste))))

        verifier(m["connus"])
        verifier(m["base"], ensemble=True)
        if m["connus"] > m["base"]:
            trouves.append((mesure, filtre, m["connus"], m["base"]))
        for section in m["sections"]:
            for li in [*section["lignes"], *section.get("periodes", []), *section.get("anciennete", [])]:
                verifier(li["n"], section["sexe"], cle=li["cle"], tranche=li.get("tranche"))
        for point in m.get("evolution", []):
            verifier(point["n"], tranche=point["tranche"])
            for cle, n in point.get("parts", {}).items():
                verifier(n, cle=cle, tranche=point["tranche"])
        return trouves

    def test_valeurs_differentes(self):
        """« 12 noms différents » ouvre une liste de 12 noms."""
        for mesure in ("prenoms", "noms", "metiers", "communes_naissance", "departements_naissance", "departements_deces"):
            for filtre in (self.de("sophie"), self.de("petit", a=1870)):
                differents = self.lire("/api/statistiques", mesure=mesure, **filtre)["mesures"][mesure]["differents"]
                self.assertEqual(differents, self.lire("/api/statistiques/valeurs", mesure=mesure, **filtre)["total"], (mesure, filtre))

    def test_listes_par_les_routes(self):
        """Ce que la page reçoit : un nombre de chaque sorte et sa liste, page par page."""
        filtres = self.de("sophie", de=1700)
        for mesure, m in self.lire("/api/statistiques", mesure=MESURES, **filtres)["mesures"].items():
            self.assertEqual(m["base"], len(self.liste(mesure=mesure, ensemble=True, **filtres)), mesure)
            for point in m.get("evolution", []):
                self.assertEqual(point["n"], len(self.liste(mesure=mesure, tranche=point["tranche"], **filtres)), (mesure, point))
            for section in m["sections"]:
                siens = filtres | ({"sexe": section["sexe"]} if section["sexe"] else {})
                for li in [*section["lignes"][:1], *section.get("periodes", [])[:1]]:
                    plus = {"tranche": li["tranche"]} if "tranche" in li else {}
                    self.assertEqual(li["n"], len(self.liste(mesure=mesure, cle=li["cle"], **plus, **siens)), (mesure, li))

    def test_activites(self):
        """Une personne, une activité : celle de son premier métier."""
        m = self.lire("/api/statistiques", mesure="activites", **self.de("petit"))["mesures"]["activites"]
        self.assertEqual([(p["tranche"], p["n"], p["parts"]) for p in m["evolution"]], [(1800, 3, {"Terre et élevage": 3})])

    def test_periodes_et_communes(self):
        """Les nombres du panneau ouvrent eux aussi une liste de cette longueur."""
        filtres = self.de("sophie") | {"mesure": "noms", "cle": "morel"}
        reponse = self.lire("/api/statistiques/liste", **filtres)
        self.assertGreater(len(reponse["evolution"]), 3)
        for tranche, n in reponse["evolution"]:
            self.assertEqual(n, len(self.liste(tranche=tranche, **filtres)))
        for c in reponse["communes"]:
            self.assertEqual(c["n"], len(self.liste(commune=c["cle"], **filtres)))

    def test_contenu(self):
        siens, suite = self.de("petit"), self.de("jb", "descendants")  # Jean-Baptiste, Jean Baptiste et Marthe ; Jean-Baptiste, Marthe Anne, l'enfant anonyme et Victor
        self.assertEqual(self.lignes("prenoms", "M", **siens), {"jean": 1, "jean-baptiste": 1})  # « Jean Baptiste » : deux prénoms tant qu'ils ne sont pas réunis
        self.assertEqual(self.lignes("prenoms_tous", "M", **siens), {"jean": 1, "baptiste": 1, "jean-baptiste": 1})
        self.assertNotIn("anonyme", self.lignes("prenoms_tous", "M", **suite))
        self.assertEqual(self.lignes("metiers", **siens), {"cultivateur": 1, "cultivatrice": 1, "vigneron": 2, "laboureur": 1})
        self.assertEqual(self.lignes("metiers_repris", **siens), {"vigneron": 1})
        self.assertEqual(self.lignes("transmis_de", **suite), {"mere": 1})  # Marthe, comme sa mère
        self.assertEqual(self.lignes("domaines", **siens), {"Terre et élevage": 3})  # une fois par personne, même avec trois métiers de la terre
        self.assertEqual(self.lignes("mariages", **siens), {"20": 1, "25": 1})
        self.assertEqual(self.lignes("enfants", **siens), {"1": 1, "3": 1})
        for filtres in (siens, suite):  # Jean-Baptiste, avec Marthe Anne et l'enfant anonyme, comptés comme morts avant 5 ans et donc sans fratrie à eux ; les autres n'ont pas de parents connus
            self.assertEqual((self.lignes("freres", **filtres), self.lignes("survivants", **filtres)), ({"3": 1}, {"1": 1}))

    def test_ages_et_mortalite(self):
        """Calculé à la main. L'enfant anonyme, mort le jour de sa naissance, ne compte que dans la mortalité ; Marthe Anne et Victor, sans âge au décès ni preuve de survie, aussi."""
        def points(mesure, **filtres):
            m = self.lire("/api/statistiques", mesure=mesure, **filtres)["mesures"][mesure]
            return (m["connus"], m["base"]), [(p["tranche"], p["n"], p["valeur"]) for p in m["evolution"]]

        siens, suite = self.de("petit"), self.de("jb", "descendants")
        self.assertEqual(self.lignes("durees", **siens), {"60": 2, "70": 1})   # 60, 64 et 77 ans (à quatre jours de ses 78)
        self.assertEqual(points("durees", **siens), ((3, 3), [(1860, 3, 64)]))  # par année du décès : 1860, 1880 et 1890 tiennent en cinquante ans
        self.assertEqual(points("durees", **suite), ((1, 1), [(1890, 1, 64)]))
        self.assertEqual(points("mariages", **siens), ((2, 3), [(1820, 2, 25)]))
        self.assertEqual(points("enfants", **siens), ((2, 2), [(1820, 2, 3)]))  # à défaut d'union datée, le premier enfant
        self.assertEqual(points("mortalite", **siens), ((2, 2), [(1820, 2, 100)]))  # frères et sœurs des ancêtres, jamais les ancêtres
        self.assertEqual(points("mortalite", **suite), ((4, 4), [(1820, 4, 75)]))
        self.assertEqual(points("durees", **siens, de=1870)[1], [(1880, 2, 77)])  # la période porte sur l'année du décès

    def test_lignee(self):
        """Chacun une fois, même par deux chemins ; la personne elle-même n'est pas comptée. Les fiches des deux fichiers ne sont pas réunies ici."""
        reponse = self.lire("/api/statistiques", mesure="noms", **self.de("sophie"))
        self.assertEqual((reponse["personnes"], reponse["focus"]["prenoms"]), (11, "Sophie"))
        self.assertEqual(self.lire("/api/statistiques", mesure="noms", **self.de("pierre", "descendants"))["personnes"], 6)
        centrale = self.lire("/api/etat")["centrale"]
        self.assertEqual(self.lire("/api/statistiques", mesure="noms"), self.lire("/api/statistiques", mesure="noms", focus=centrale, sens="ascendants"))

    def refs(self, **filtres):
        return {li[0][0] for li in self.liste(mesure="prenoms", ensemble=True, **filtres)}

    def test_lignee_entiere(self):
        """Ascendants, descendants et la personne ; les nombres de chaque moitié sont ceux de leur liste, avec et sans filtre."""
        for cle in ("jbf", "henri", "ida"):
            for filtre in ({}, {"a": 1860}, {"de": 1850, "sexe": "F"}):
                with self.subTest(cle=cle, filtre=filtre):
                    reponse = self.lire("/api/statistiques", mesure="prenoms", **self.de(cle, "lignee"), **filtre)
                    moities = {sens: self.refs(**self.de(cle, sens), **filtre) for sens in ("ascendants", "descendants")}
                    entieres = {sens: self.refs(**self.de(cle, sens)) for sens in moities}
                    self.assertEqual({sens: reponse[sens] for sens in moities}, {sens: {"total": len(entieres[sens]), "retenus": len(moities[sens])} for sens in moities})
                    tous = self.refs(**self.de(cle, "lignee"), **filtre)
                    self.assertEqual(tous - {self.de(cle)["focus"]}, moities["ascendants"] | moities["descendants"])
                    self.assertEqual(reponse["personnes"], len(tous))
                    self.assertTrue(filtre or self.de(cle)["focus"] in tous)
        henri = self.lire("/api/statistiques", mesure="prenoms", **self.de("henri", "lignee"))
        self.assertEqual((henri["ascendants"]["total"], henri["descendants"]["total"], henri["personnes"]), (8, 2, 11))  # Antoine et Claudine, par deux branches, une fois
        self.assertNotIn("ascendants", self.lire("/api/statistiques", mesure="prenoms", **self.de("henri")))

    def test_toute_la_base(self):
        """Tout le monde, quelle que soit la personne choisie."""
        reponse = self.lire("/api/statistiques", mesure=["prenoms", "mortalite"], **self.de("petit", "base"))
        self.assertEqual((reponse["personnes"], reponse["focus"]["prenoms"], "ascendants" in reponse), (len(PERSONNES) + len(fictif.VASSEUR), "Victor", False))
        self.assertEqual(self.refs(sens="base"), {f"{fichier}-I{k + 1 + decalage}" for fichier, siens, decalage in ((1, PERSONNES, self.decalage), (2, fictif.VASSEUR, 0)) for k in range(len(siens))})
        self.assertEqual(reponse["mesures"], self.lire("/api/statistiques", mesure=["prenoms", "mortalite"], **self.de("ida", "base"))["mesures"])

    def test_filtre_par_fichier(self):
        """Chaque fichier a les siens, et l'ensemble fait toute la base ; se combine au sexe."""
        def combien(**filtres):
            return self.lire("/api/statistiques", mesure="prenoms", sens="base", **filtres)["personnes"]
        parts = [combien(branche=b) for b in (0, 1, 2)]
        self.assertEqual((sum(parts), parts[1] > 0, parts[2] > 0), (combien(), True, True))
        self.assertEqual(combien(branche=1, sexe="F") + combien(branche=1, sexe="M"), parts[1])
        self.assertTrue(all(ref.startswith("2-") for ref in self.refs(sens="base", branche=2)))
        self.lire("/api/statistiques", 422, mesure="prenoms", sens="base", branche="x")

    def test_mortalite_de_la_lignee(self):
        """Frères et sœurs des ancêtres, et descendants ; toute la base : tous les enfants."""
        def comptes(**filtres):
            m = self.lire("/api/statistiques", mesure="mortalite", **filtres)["mesures"]["mortalite"]
            return m["connus"], m["base"]
        self.assertEqual(self.refs_mortalite(**self.de("jbf", "lignee")), {self.de("petit")["focus"]})  # ses parents n'ont pas de fratrie connue ; la sienne n'est pas comptée
        self.assertEqual(comptes(**self.de("petit", "lignee")), comptes(**self.de("petit")))  # sans descendant
        tous = comptes(sens="base")
        self.assertGreaterEqual(tous[1], tous[0])
        self.assertLessEqual(self.refs_mortalite(**self.de("jb", "descendants")), self.refs_mortalite(sens="base"))

    def refs_mortalite(self, **filtres):
        return {li[0][0] for li in self.liste(mesure="mortalite", ensemble=True, **filtres)}

    def test_carte_de_la_meme_lignee(self):
        siens = self.de("petit")
        carte = self.lire("/api/carte", perimetre="ascendants", autour=siens["focus"])
        self.assertEqual(sum(c[4] for c in carte["comptes"] if c[3] == "naissance"), 3)
        carte = self.lire("/api/carte", perimetre="lignee", autour=self.de("jbf")["focus"])
        self.assertEqual(sum(c[4] for c in carte["comptes"] if c[3] == "naissance"), 4)  # ses parents, lui, son fils
        self.lire("/api/carte", 404, perimetre="ascendants", autour="1-absent")
        self.lire("/api/carte", 404, perimetre="lignee", autour="1-absent")

    def test_distance(self):
        siens = self.de("sophie")
        self.assertEqual(sum(self.lignes("distances", **siens).values()), len(self.liste(mesure="distances", **siens)))

    def test_regroupement(self):
        propositions = {(li["variante"]["cle"], li["vers"]["cle"]) for li in self.lire("/api/regroupements", domaine="noms")}
        self.assertEqual(propositions, {("lefevre", "lefebvre")})
        self.assertEqual(self.lignes("noms", **self.de("petit"))["lefebvre"], 2)               # rien n'est réuni d'office
        self.decider("noms", {"variante": "lefevre", "vers": "lefebvre"})
        self.assertEqual(self.lignes("noms", **self.de("petit"))["lefebvre"], 3)
        self.assertNotIn("lefevre", self.lignes("noms", **self.de("petit")))
        self.assertEqual(self.lire("/api/statistiques/liste", mesure="noms", cle="lefebvre", **self.de("petit"))["variantes"], ["LEFÈVRE"])
        self.assertIn("LEFÈVRE", [p[1] for li in self.liste(mesure="noms", cle="lefebvre", **self.de("petit")) for p in li])  # l'écriture d'origine reste
        self.importer(decalage=100)
        self.assertEqual(self.lignes("noms", **self.de("petit"))["lefebvre"], 3)               # le choix survit à un rafraîchissement
        self.importer()
        self.decider("noms", {"variante": "lefevre", "vers": None})
        self.assertEqual(self.lignes("noms", **self.de("petit"))["lefebvre"], 2)
        self.assertEqual([li["decision"] for li in self.lire("/api/regroupements", domaine="noms")], ["separee"])

    def test_regroupement_de_prenom_compose(self):
        self.assertIn(("jean baptiste", "jean-baptiste"), {(li["variante"]["cle"], li["vers"]["cle"]) for li in self.lire("/api/regroupements", domaine="prenoms")})
        self.decider("prenoms", {"variante": "jean baptiste", "vers": "jean-baptiste"})
        self.assertEqual(self.lignes("prenoms", "M", **self.de("petit"))["jean-baptiste"], 2)
        self.assertEqual(self.lignes("transmis_de", **self.de("petit"))["pere"], 1)            # Jean-Baptiste, comme son père

    def test_refus(self):
        self.decider("noms", {"variante": "inconnu", "vers": "lefebvre"}, code=404)
        self.decider("noms", {"variante": "lefevre", "vers": 3}, code=400)
        self.decider("noms", {"variante": "lefevre", "vers": "lefevre"}, code=400)
        self.decider("noms", {"variante": "lefevre", "vers": "lefebvre"}, {"variante": "lefebvre", "vers": "lefevre"}, code=400)
        self.decider("lieux", code=422)
        self.assertEqual([li["decision"] for li in self.lire("/api/regroupements", domaine="noms")], [None])
        self.lire("/api/statistiques", 404, mesure="autre")
        self.lire("/api/statistiques", 422, mesure="noms", sexe="X")
        self.lire("/api/statistiques", 422, mesure="noms", sens="autre")
        self.lire("/api/statistiques", 404, mesure="noms", focus="1-absent")
        self.assertEqual(self.liste(mesure="noms", cle="absent"), [])

    def test_valeurs(self):
        self.assertEqual({li["cle"] for li in self.lire("/api/statistiques/valeurs", mesure="noms", q="lefe", **self.de("petit"))["lignes"]}, {"lefebvre", "lefevre"})
        depuis = [li["depuis"][0] for li in self.lire("/api/statistiques/valeurs", mesure="noms", tri="anciennete", **self.de("sophie"))["lignes"] if li["depuis"]]
        self.assertEqual(depuis, sorted(depuis))


if __name__ == "__main__":
    unittest.main()
