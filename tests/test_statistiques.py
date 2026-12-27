"""Statistiques : chaque nombre égale la longueur de la liste qu'il ouvre ; écritures proposées, jamais réunies d'office ; choix conservés."""

import time
import unittest
from collections import Counter
from contextlib import closing
from urllib.parse import urlencode

import socle
SOURCE, DONNEES = socle.preparer()
import configuration  # noqa: E402
import fictif  # noqa: E402
from api.commun import racine  # noqa: E402
from api.memoire import memoire  # noqa: E402
from calculs import libelles, variantes  # noqa: E402
from calculs.deplacements import rassembler  # noqa: E402
from calculs.statistiques import Critere, Filtre  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from importation.moteur import moteur  # noqa: E402
from principal import app  # noqa: E402
from rapprochement.texte import neutraliser  # noqa: E402
from stockage import arbre, choix, referentiels  # noqa: E402

# Un père, une mère et trois enfants : prénom et métier transmis, écritures voisines, plusieurs métiers, décès au loin
FAMILLE = [("jb", "Jean Baptiste", "LEFEBVRE", "M", "1 JAN 1800", fictif.LYON, "2 FEB 1860", "1 OCCU Cultivateur, vigneron\n1 OCCU laboureur"),
           ("marthe", "Marthe", "LEFEBVRE", "F", "5 MAR 1802", fictif.LYON, "1 MAR 1880", "1 OCCU Cultivatrice"),
           ("jbf", "Jean-Baptiste", "LEFÈVRE", "M", "6 JUN 1826", fictif.LYON, "7 JUN 1890", "1 OCCU vigneron"),
           ("marthe2", "Marthe Anne", "LEFEBVRE", "F", "ABT 1828", fictif.LYON, "", ""),
           ("anonyme", "Enfant Anonyme", "?", "M", "1 FEB 1830", fictif.LYON, "1 FEB 1830", "")]
UNION = ("jb", "marthe", ["jbf", "marthe2", "anonyme"], "4 MAY 1825")
MESURES = ("prenoms", "prenoms_tous", "transmis", "transmis_tous", "transmis_de", "transmis_de_tous", "noms", "metiers", "metiers_repris", "domaines", "communes_naissance",
           "departements_naissance", "communes_deces", "departements_deces", "distances", "durees", "mariages", "enfants", "mois")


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


class Nombres(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        socle.installer(SOURCE, DONNEES)
        cls.client = cls.enterClassContext(TestClient(app))
        cls.importer(cls)

    def importer(self, decalage=0):
        fictif.ecrire(SOURCE, morel=fictif.gedcom(fictif.MOREL + fictif.DISPERSES + FAMILLE, [*fictif.UNIONS_MOREL, UNION], decalage))
        self.client.post("/api/donnees/rafraichir").raise_for_status()
        limite = time.monotonic() + 30
        while moteur.etat()["phase"] == "construction":
            assert time.monotonic() < limite, moteur.etat()
            time.sleep(0.02)

    def tearDown(self):
        for domaine in variantes.DOMAINES:
            decidees = [{"variante": li["variante"]["cle"]} for li in self.lire("/api/regroupements", domaine=domaine) if li["decision"]]
            self.decider(domaine, *decidees)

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
        return {li["cle"]: sum(li["n"]) for s in sections if s["sexe"] == sexe for li in s["lignes"] if sum(li["n"])}

    def test_chaque_nombre_est_la_longueur_de_sa_liste(self):
        """Toutes les mesures, tous leurs nombres, sous plusieurs filtres : le calcul qui sert les deux routes."""
        with closing(arbre.ouvrir(configuration.BASE)) as connexion, closing(choix.ouvrir(configuration.CHOIX)) as choix_:
            statistiques, centrale = memoire.statistiques(connexion, choix_), racine(connexion, choix_)
        self.assertEqual(set(statistiques.mesures), set(MESURES))
        for filtre in (Filtre(), Filtre(branche=1), Filtre(sexe="F"), Filtre(de=1820, a=1900), Filtre(racine=centrale, fratries=True), Filtre(racine=centrale, branche=2, sexe="M")):
            for mesure in MESURES:
                with self.subTest(mesure, filtre=filtre):
                    self.verifier(statistiques, mesure, filtre)

    def verifier(self, statistiques, mesure, filtre):
        def longueurs(critere, f=filtre):
            """Total, puis nombre dans chaque branche ; un élément n'est jamais listé deux fois."""
            trouves = statistiques.lister(mesure, f, critere)
            self.assertEqual(len(set(trouves)), len(trouves))
            return [len(statistiques.lister(mesure, f._replace(branche=b), critere)) for b in statistiques.branches] if f.branche is None and mesure != "enfants" else len(trouves)

        def nombres(n):
            return n if filtre.branche is None and mesure != "enfants" else sum(n)

        m = statistiques.chiffres(mesure, filtre)
        self.assertEqual(nombres(m["connus"]), longueurs(Critere()))
        self.assertEqual(nombres(m["base"]), longueurs(Critere(base=True)))
        self.assertTrue(all(c <= b for c, b in zip(m["connus"], m["base"])))
        if not statistiques.mesures[mesure].fixe:
            self.assertEqual(m["differents"], len(statistiques.valeurs(mesure, filtre)))
        for section in m["sections"]:
            f = filtre._replace(sexe=section["sexe"] or filtre.sexe)
            for li in [*section["lignes"], *section.get("periodes", []), *section.get("anciennete", [])]:
                self.assertEqual(nombres(li["n"]), longueurs(Critere(li["cle"], li.get("tranche")), f), li)

    def test_listes_par_les_routes(self):
        """Ce que la page reçoit : un nombre de chaque sorte et sa liste, page par page."""
        filtres = {"de": 1700, "perimetre": "tous"}
        for mesure, m in self.lire("/api/statistiques", mesure=MESURES, **filtres)["mesures"].items():
            self.assertEqual(sum(m["base"]), len(self.liste(mesure=mesure, ensemble=True, **filtres)), mesure)
            for section in m["sections"]:
                siens = filtres | ({"sexe": section["sexe"]} if section["sexe"] else {})
                for li in [*section["lignes"][:1], *section.get("periodes", [])[:1]]:
                    plus = {"tranche": li["tranche"]} if "tranche" in li else {}
                    self.assertEqual(sum(li["n"]), len(self.liste(mesure=mesure, cle=li["cle"], **plus, **siens)), (mesure, li))

    def test_evolution_et_communes(self):
        """Les nombres du panneau ouvrent eux aussi une liste de cette longueur."""
        reponse = self.lire("/api/statistiques/liste", mesure="noms", cle="morel")
        self.assertGreater(len(reponse["evolution"]), 3)
        for tranche, n in reponse["evolution"]:
            self.assertEqual(sum(n), len(self.liste(mesure="noms", cle="morel", tranche=tranche)))
        for c in reponse["communes"]:
            self.assertEqual(sum(c["n"]), len(self.liste(mesure="noms", cle="morel", commune=c["cle"])))

    def test_contenu(self):
        self.assertEqual(self.lignes("prenoms", "M")["jean"], 1)       # « Jean Baptiste » : deux prénoms tant qu'ils ne sont pas réunis
        self.assertEqual(self.lignes("prenoms", "M")["jean-baptiste"], 1)
        self.assertEqual(self.lignes("prenoms_tous", "M")["baptiste"], 1)
        self.assertNotIn("anonyme", self.lignes("prenoms_tous", "M"))
        self.assertEqual({m: self.lignes("metiers")[m] for m in ("cultivateur", "vigneron", "laboureur")}, {"cultivateur": 2, "vigneron": 2, "laboureur": 1})
        self.assertEqual(self.lignes("metiers_repris"), {"vigneron": 1})
        self.assertIn("mere", self.lignes("transmis_de"))              # Marthe, comme sa mère
        self.assertEqual(self.lignes("domaines")["Terre et élevage"], 4)  # une fois par personne, même avec trois métiers de la terre
        self.assertEqual(self.lignes("mois")["1"], 9)
        # Jean Baptiste 60 ans, Marthe 77 (à quatre jours de ses 78), Jean-Baptiste 64 ; Auguste 72, Henri 75, Jeanne 87 ; Lucien et l'enfant anonyme, un jour
        self.assertEqual(self.lignes("durees", branche=1), {"0": 2, "60": 2, "70": 3, "80": 1})
        self.assertEqual(self.lignes("mariages")["25"], 7)  # Jean Baptiste ; Henri, Paul et Sophie, dans les deux fichiers
        self.assertEqual(self.lignes("enfants")["3"], 1)

    def test_une_personne_commune_compte_une_fois(self):
        propositions = self.lire("/api/donnees")["personnes"]
        self.assertEqual(self.lire("/api/statistiques", mesure="noms")["personnes"], propositions)

    def test_distance(self):
        self.assertEqual(sum(self.lignes("distances").values()), len(self.liste(mesure="distances")))

    def test_regroupement(self):
        propositions = {(li["variante"]["cle"], li["vers"]["cle"]) for li in self.lire("/api/regroupements", domaine="noms")}
        self.assertEqual(propositions, {("lefevre", "lefebvre")})
        self.assertEqual(self.lignes("noms")["lefebvre"], 3)               # rien n'est réuni d'office
        self.decider("noms", {"variante": "lefevre", "vers": "lefebvre"})
        self.assertEqual(self.lignes("noms")["lefebvre"], 4)
        self.assertNotIn("lefevre", self.lignes("noms"))
        self.assertEqual(self.lire("/api/statistiques/liste", mesure="noms", cle="lefebvre")["variantes"], ["LEFÈVRE"])
        self.assertIn("LEFÈVRE", [p[1] for li in self.liste(mesure="noms", cle="lefebvre") for p in li])  # l'écriture d'origine reste
        self.importer(decalage=100)
        self.assertEqual(self.lignes("noms")["lefebvre"], 4)               # le choix survit à un rafraîchissement
        self.importer()
        self.decider("noms", {"variante": "lefevre", "vers": None})
        self.assertEqual(self.lignes("noms")["lefebvre"], 3)
        self.assertEqual([li["decision"] for li in self.lire("/api/regroupements", domaine="noms")], ["separee"])

    def test_regroupement_de_prenom_compose(self):
        self.assertIn(("jean baptiste", "jean-baptiste"), {(li["variante"]["cle"], li["vers"]["cle"]) for li in self.lire("/api/regroupements", domaine="prenoms")})
        self.decider("prenoms", {"variante": "jean baptiste", "vers": "jean-baptiste"})
        self.assertEqual(self.lignes("prenoms", "M")["jean-baptiste"], 2)
        self.assertEqual(self.lignes("transmis_de")["pere"], 1)            # Jean-Baptiste, comme son père

    def test_refus(self):
        self.decider("noms", {"variante": "inconnu", "vers": "lefebvre"}, code=404)
        self.decider("noms", {"variante": "lefevre", "vers": 3}, code=400)
        self.decider("noms", {"variante": "lefevre", "vers": "lefevre"}, code=400)
        self.decider("noms", {"variante": "lefevre", "vers": "lefebvre"}, {"variante": "lefebvre", "vers": "lefevre"}, code=400)
        self.decider("lieux", code=422)
        self.assertEqual([li["decision"] for li in self.lire("/api/regroupements", domaine="noms")], [None])
        self.lire("/api/statistiques", 404, mesure="autre")
        self.lire("/api/statistiques", 422, mesure="noms", sexe="X")
        self.assertEqual(self.liste(mesure="noms", cle="absent"), [])

    def test_valeurs(self):
        self.assertEqual({li["cle"] for li in self.lire("/api/statistiques/valeurs", mesure="noms", q="lefe")["lignes"]}, {"lefebvre", "lefevre"})
        depuis = [li["depuis"][0] for li in self.lire("/api/statistiques/valeurs", mesure="noms", tri="anciennete")["lignes"] if li["depuis"]]
        self.assertEqual(depuis, sorted(depuis))


if __name__ == "__main__":
    unittest.main()
