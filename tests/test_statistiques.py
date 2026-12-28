"""Statistiques : chaque nombre égale la longueur de la liste qu'il ouvre ; écritures proposées, jamais réunies d'office ; choix conservés."""

import time
import unittest
from collections import Counter
from contextlib import closing
from pathlib import Path
from urllib.parse import urlencode

import socle
SOURCE, DONNEES = socle.preparer()
import configuration  # noqa: E402
import fictif  # noqa: E402
from api.memoire import memoire  # noqa: E402
from calculs import evolutions, libelles, variantes  # noqa: E402
from calculs.deplacements import rassembler  # noqa: E402
from calculs.mesures import ACTIVITES  # noqa: E402
from calculs.statistiques import Critere, Filtre  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from importation.moteur import moteur  # noqa: E402
from principal import app  # noqa: E402
from rapprochement.texte import neutraliser  # noqa: E402
from stockage import arbre, choix, consultation, referentiels  # noqa: E402

# Un père, une mère, trois enfants et un petit-fils : prénom et métier transmis, écritures voisines, plusieurs métiers, décès au loin
FAMILLE = [("jb", "Jean Baptiste", "LEFEBVRE", "M", "1 JAN 1800", fictif.LYON, "2 FEB 1860", "1 OCCU Cultivateur, vigneron\n1 OCCU laboureur"),
           ("marthe", "Marthe", "LEFEBVRE", "F", "5 MAR 1802", fictif.LYON, "1 MAR 1880", "1 OCCU Cultivatrice"),
           ("jbf", "Jean-Baptiste", "LEFÈVRE", "M", "6 JUN 1826", fictif.LYON, "7 JUN 1890", "1 OCCU vigneron"),
           ("marthe2", "Marthe Anne", "LEFEBVRE", "F", "ABT 1828", fictif.LYON, "", ""),
           ("anonyme", "Enfant Anonyme", "?", "M", "1 FEB 1830", fictif.LYON, "1 FEB 1830", ""),
           ("petit", "Victor", "LEFÈVRE", "M", "3 MAR 1855", fictif.LYON, "", "")]
UNIONS = [("jb", "marthe", ["jbf", "marthe2", "anonyme"], "4 MAY 1825"), ("jbf", "", ["petit"], "")]
PERSONNES = fictif.MOREL + fictif.DISPERSES + FAMILLE
RACINE = Path(__file__).resolve().parent.parent
MESURES = ("prenoms", "prenoms_tous", "transmis", "transmis_tous", "transmis_de", "transmis_de_tous", "noms", "metiers", "metiers_repris", "domaines", "activites", "communes_naissance",
           "departements_naissance", "communes_deces", "departements_deces", "distances", "vies", "durees", "mortalite", "mariages", "enfants", "mois")


class Libelles(unittest.TestCase):
    def test_prenoms(self):
        self.assertEqual([c for c, _ in libelles.prenoms("Émile Jean-Baptiste")], ["emile", "jean-baptiste"])
        for inconnu in ("", "?", "Enfant Anonyme", "Enfant-Sans-Vie", "x"):
            self.assertEqual(libelles.prenoms(inconnu), [])

    def test_metiers(self):
        self.assertEqual([c for c, _ in libelles.metiers("Laboureur, puis Vigneron (à Lyon); France", referentiels.iso_de())], ["laboureur", "vigneron"])
        self.assertEqual({libelles.masculin(m) for m in ("cultivatrice", "cultivateur", "cultivateurs")}, {"cultivateur"})
        domaines = libelles.Domaines({"Terre": ["laboureur"], "Artisanat": ["cordonnier"], "Justice": ["garde champêtre"], "Autre": ["garde"], "École": ["maître d'école"]})
        attendus = {"laboureur a bras": "Terre", "maitre cordonnier": "Artisanat", "cordonniere": "Artisanat", "garde champetre": "Justice", "garde de nuit": "Autre",
                    "maitre d ecole": "École", "astronaute": None, "nuit cordonnier": None}
        self.assertEqual({m: domaines.classer(m) for m in attendus}, attendus)

    def test_referentiel_des_domaines(self):
        """Un métier de la liste n'a qu'un domaine, sauf à rendre le classement dépendant de l'ordre du fichier."""
        listes = referentiels.domaines()
        formes = Counter((libelles.masculin(m), d) for d, metiers in listes.items() for m in {libelles.masculin(neutraliser(m)) for m in metiers})
        self.assertEqual([m for m, n in Counter(m for m, _ in formes).items() if n > 1], [])


class Variantes(unittest.TestCase):
    def proposer(self, domaine, effectifs, choix=None, sexes=None):
        return {(p.variante, p.vers) for p in variantes.proposer(domaine, Counter(effectifs), variantes.Regroupements(choix or {}), sexes or {})}

    def test_propositions(self):
        self.assertEqual(self.proposer("noms", {"lefebvre": 5, "lefevre": 3, "martin": 9, "de la haye": 1, "delahaye": 2}), {("lefevre", "lefebvre"), ("de la haye", "delahaye")})
        self.assertEqual(self.proposer("metiers", {"cultivateur": 5, "cultivatrice": 2, "tailleur de pierre": 1, "tailleur de pierres": 2}),
                         {("cultivatrice", "cultivateur"), ("tailleur de pierre", "tailleur de pierres")})

    def test_edme_et_edmee(self):
        effectifs, sexes = {"edme": 9, "edmee": 5, "magdeleine": 2, "madeleine": 3}, {"edme": "M", "edmee": "F", "magdeleine": "F", "madeleine": "F"}
        self.assertEqual(self.proposer("prenoms", effectifs, sexes=sexes), {("magdeleine", "madeleine")})

    def test_decisions(self):
        effectifs = {"lefebvre": 5, "lefevre": 3, "lefebure": 1}
        self.assertEqual(self.proposer("noms", effectifs, {"lefevre": None}), set())   # gardée séparée : ne revient pas
        # la plus portée change après regroupement : la chaîne est suivie jusqu'au bout
        r = variantes.Regroupements({"a": "b", "b": "c", "x": "y", "y": "x"})
        self.assertEqual([r.suivre("a"), r.suivre("c"), r.suivre("x")], ["c", "c", "y"])

    def test_prenom_compose(self):
        r = variantes.Regroupements({"jean baptiste": "jean-baptiste"})
        self.assertEqual(r.reunir(("jean", "baptiste", "louis")), ("jean-baptiste", "louis"))
        self.assertEqual(r.reunir(("baptiste", "jean")), ("baptiste", "jean"))
        self.assertEqual(variantes.paires([("jean", "baptiste"), ("jean", "louis"), ("jean-baptiste",)], Counter({"jean-baptiste": 1})), {"jean baptiste": 1})


class Faits(unittest.TestCase):
    def test_annee_approchee(self):
        """« Vers 1768 » : 1768 et non le début de l'intervalle ; la naissance passe avant un fait plus tôt dans l'année."""
        class Graphe:
            couples = {}
        def e(type_, debut, fin, precision):
            return {"personne": 1, "couple": None, "type": type_, "debut": debut, "fin": fin, "precision": precision, "lieu": 1}
        faits = rassembler([e("CENS", "1767-01-01", "1767-12-31", "annee"), e("BIRT", "1763-01-02", "1773-12-30", "approximative"), e("DEAT", None, "1799-12-31", "avant")], {1: 0}, Graphe)[1]
        self.assertEqual([(f.type, f.annee, f.signe, f.mois) for f in faits], [("naissance", 1768, "v", None), ("autre", 1767, "", None), ("deces", 1800, "av", None)])


class Evolutions(unittest.TestCase):
    def test_etendue(self):
        points = evolutions.decrire({1825: [60, 20, 50, 30, 40], 1800: [7, 9, 8, 30], 1850: list(range(1, 11))})
        self.assertEqual([tuple(p.values()) for p in points], [(1800, 4, 9, None, None), (1825, 5, 40, 20, 60), (1850, 10, 6, 2, 9)])

    def test_taux(self):
        self.assertEqual([(p["tranche"], p["n"], p["valeur"]) for p in evolutions.taux({1800: ["mort", "survie", "survie"], 1825: ["survie"]})], [(1800, 3, 33.3), (1825, 1, 0)])

    def test_parts(self):
        self.assertEqual(evolutions.repartir({1825: ["b"], 1800: ["a", "b", "a"]}), [{"tranche": 1800, "n": 3, "parts": {"a": 2, "b": 1}}, {"tranche": 1825, "n": 1, "parts": {"b": 1}}])

    def test_sort(self):
        """Âge au décès, naissance, décès, preuve de survie : un sort inconnu ne compte ni d'un côté ni de l'autre."""
        cas = {(4, 1800, 1804, False): "mort", (5, 1800, 1805, False): "survie", (0, 1800, 1800, True): "mort", (None, 1800, None, True): "survie",
               (None, 1800, 1860, False): "survie", (None, 1800, 1806, False): None, (None, None, 1860, False): None, (None, None, None, False): None}
        self.assertEqual({c: evolutions.sort(*c) for c in cas}, cas)


class Nombres(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        socle.installer(SOURCE, DONNEES)
        cls.client = cls.enterClassContext(TestClient(app))
        cls.importer(cls)

    def importer(self, decalage=0):
        fictif.ecrire(SOURCE, morel=fictif.gedcom(PERSONNES, [*fictif.UNIONS_MOREL, *UNIONS], decalage))
        self.decalage = decalage
        self.client.post("/api/donnees/rafraichir").raise_for_status()
        limite = time.monotonic() + 30
        while moteur.etat()["phase"] == "construction":
            assert time.monotonic() < limite, moteur.etat()
            time.sleep(0.02)

    def tearDown(self):
        for domaine in variantes.DOMAINES:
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
        """Toutes les mesures, tous leurs nombres, sous plusieurs filtres : le calcul qui sert les deux routes."""
        with closing(arbre.ouvrir(configuration.BASE)) as connexion, closing(choix.ouvrir(configuration.CHOIX)) as choix_:
            statistiques = memoire.statistiques(connexion, choix_)
            p = {cle: consultation.trouver(connexion, self.de(cle)["focus"]) for cle in ("sophie", "petit", "jb", "pierre")}
        self.assertEqual(set(statistiques.mesures), set(MESURES))
        for filtre in (Filtre(p["sophie"]), Filtre(p["petit"]), Filtre(p["jb"], "descendants"), Filtre(p["pierre"], "descendants"), Filtre(p["sophie"], sexe="F"),
                       Filtre(p["sophie"], de=1820, a=1900), Filtre(p["jb"], "descendants", de=1826), Filtre(p["petit"], a=1870, sexe="M")):
            for mesure in MESURES:
                with self.subTest(mesure, filtre=filtre):
                    self.verifier(statistiques, mesure, filtre)

    def verifier(self, statistiques, mesure, filtre):
        def longueur(critere, f=filtre):
            """Un élément n'est jamais listé deux fois."""
            trouves = statistiques.lister(mesure, f, critere)
            self.assertEqual(len(set(trouves)), len(trouves))
            return len(trouves)

        m = statistiques.chiffres(mesure, filtre)
        self.assertEqual(m["connus"], longueur(Critere()))
        self.assertEqual(m["base"], longueur(Critere(base=True)))
        self.assertLessEqual(m["connus"], m["base"])
        if not statistiques.mesures[mesure].fixe:
            self.assertEqual(m["differents"], len(statistiques.valeurs(mesure, filtre)))
        for section in m["sections"]:
            f = filtre._replace(sexe=section["sexe"] or filtre.sexe)
            for li in [*section["lignes"], *section.get("periodes", []), *section.get("anciennete", [])]:
                self.assertEqual(li["n"], longueur(Critere(li["cle"], li.get("tranche")), f), li)
        for point in m.get("evolution", []):
            self.assertEqual(point["n"], longueur(Critere(tranche=point["tranche"])), point)
            for cle, n in point.get("parts", {}).items():
                self.assertEqual(n, longueur(Critere(cle, point["tranche"])), (point, cle))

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
        """Une personne, une activité : celle de son premier métier. Chaque domaine du référentiel est réuni quelque part, sauf un, laissé à « Autre »."""
        reunis = [d for siens in ACTIVITES.values() for d in siens]
        self.assertEqual((len(reunis), set(referentiels.domaines()) - set(reunis)), (len(set(reunis)), {"Propriétaires et rentiers"}))
        self.assertLessEqual(set(reunis), set(referentiels.domaines()))
        m = self.lire("/api/statistiques", mesure="activites", **self.de("petit"))["mesures"]["activites"]
        self.assertEqual([(p["tranche"], p["n"], p["parts"]) for p in m["evolution"]], [(1800, 2, {"Terre et élevage": 2}), (1825, 1, {"Terre et élevage": 1})])
        page = (RACINE / "web/js/donnees/coloration.js").read_text(encoding="utf-8")
        self.assertIn("const DOMAINES = [" + ", ".join(f"'{nom}'" for nom in ACTIVITES) + "];", page)  # mêmes noms, même ordre : les couleurs en dépendent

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
        self.assertEqual(self.lignes("mois", **siens), {"1": 1, "3": 1, "6": 1})
        self.assertEqual(self.lignes("mariages", **siens), {"20": 1, "25": 1})
        self.assertEqual(self.lignes("enfants", **siens), {"1": 1, "3": 1})

    def test_ages_et_mortalite(self):
        """Calculé à la main. L'enfant anonyme, mort le jour de sa naissance, ne compte que dans la mortalité ; Marthe Anne, au sort inconnu, nulle part."""
        def points(mesure, **filtres):
            m = self.lire("/api/statistiques", mesure=mesure, **filtres)["mesures"][mesure]
            return (m["connus"], m["base"]), [(p["tranche"], p["n"], p["valeur"]) for p in m["evolution"]]

        siens, suite = self.de("petit"), self.de("jb", "descendants")
        self.assertEqual(self.lignes("durees", **siens), {"60": 2, "70": 1})   # 60, 64 et 77 ans (à quatre jours de ses 78)
        self.assertEqual(points("durees", **siens), ((3, 3), [(1850, 1, 60), (1875, 2, 77)]))  # par année du décès
        self.assertEqual(points("durees", **suite), ((1, 3), [(1875, 1, 64)]))
        self.assertEqual(points("mariages", **siens), ((2, 3), [(1825, 2, 25)]))
        self.assertEqual(points("enfants", **siens), ((2, 2), [(1825, 1, 3), (1850, 1, 1)]))  # à défaut d'union datée, le premier enfant
        self.assertEqual(points("mortalite", **siens), ((1, 2), [(1825, 1, 100)]))  # frères et sœurs des ancêtres, jamais les ancêtres
        self.assertEqual(points("mortalite", **suite), ((2, 4), [(1825, 2, 50)]))
        self.assertEqual(points("durees", **siens, de=1870)[1], [(1875, 2, 77)])  # la période porte sur l'année du décès

    def test_lignee(self):
        """Chacun une fois, même par deux chemins ; la personne elle-même n'est pas comptée. Les fiches des deux fichiers ne sont pas réunies ici."""
        reponse = self.lire("/api/statistiques", mesure="noms", **self.de("sophie"))
        self.assertEqual((reponse["personnes"], reponse["focus"]["prenoms"]), (11, "Sophie"))
        self.assertEqual(self.lire("/api/statistiques", mesure="noms", **self.de("pierre", "descendants"))["personnes"], 6)
        centrale = self.lire("/api/etat")["centrale"]
        self.assertEqual(self.lire("/api/statistiques", mesure="noms"), self.lire("/api/statistiques", mesure="noms", focus=centrale, sens="ascendants"))

    def test_carte_de_la_meme_lignee(self):
        siens = self.de("petit")
        carte = self.lire("/api/carte", perimetre="ascendants", autour=siens["focus"])
        self.assertEqual(sum(c[4] for c in carte["comptes"] if c[3] == "naissance"), 3)
        self.lire("/api/carte", 404, perimetre="ascendants", autour="1-absent")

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
