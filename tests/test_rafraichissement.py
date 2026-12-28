"""Parcours complet par l'API sur les familles fictives : import, fusion, export renuméroté, fichier abîmé, confirmations, retour."""

import contextlib
import gzip
import hashlib
import sqlite3
import time
import unittest

import socle
SOURCE, DONNEES = socle.preparer()
import fictif  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from importation.moteur import moteur  # noqa: E402
from principal import app  # noqa: E402
import sauvegarde  # noqa: E402
from stockage import bascule, choix, consultation  # noqa: E402


def empreintes() -> dict:
    return {f.name: (hashlib.sha256(f.read_bytes()).hexdigest(), f.stat().st_mtime_ns) for f in SOURCE.iterdir()}


class Rafraichissement(unittest.TestCase):
    """Chaque essai repart du dossier et des données du même import initial : deux fichiers lus, communs réunis."""

    @classmethod
    def setUpClass(cls):
        socle.installer(SOURCE, DONNEES)
        cls.client = cls.enterClassContext(TestClient(app))
        fictif.ecrire(SOURCE)
        cls.premier = cls.rafraichir(cls)
        cls.proposees = cls.lire(cls, "/api/rapprochements")["paires"]
        cls.valider(cls, cls.proposees)
        cls.reference = {f: (DONNEES / f).read_bytes() for f in ("arbre.sqlite", "choix.sqlite")}

    def setUp(self):
        fictif.ecrire(SOURCE)
        for f in SOURCE.iterdir():
            if f.name not in ("MOREL_export.ged", "VASSEUR_export.ged"):
                f.unlink()
        for f, octets in self.reference.items():
            (DONNEES / f"{f}.essai").write_bytes(octets)
            bascule.remplacer(DONNEES / f"{f}.essai", DONNEES / f)  # d'un coup, comme l'application : une préparation de dessin peut être en cours
        bascule.effacer(DONNEES / "arbre-precedente.sqlite")
        moteur._poser(phase="repos")

    # --- outils ---
    def lire(self, chemin):
        reponse = self.client.get(chemin)
        assert reponse.status_code == 200, reponse.text
        return reponse.json()

    def attendre(self):
        limite = time.monotonic() + 30
        while (tache := moteur.etat())["phase"] == "construction":
            assert time.monotonic() < limite, tache
            time.sleep(0.02)
        return tache

    def rafraichir(self, decisions=None):
        reponse = self.client.post("/api/donnees/rafraichir", json=decisions)
        assert reponse.status_code == 200, reponse.text
        return Rafraichissement.attendre(self) if reponse.json()["resultat"] == "lance" else reponse.json()

    def valider(self, paires, meme=True):
        self.client.post("/api/rapprochements", json={"decisions": [{"a": p["a"]["individu"], "b": p["b"]["individu"], "meme": meme} for p in paires]})
        self.client.post("/api/rapprochements/appliquer")
        return Rafraichissement.attendre(self)

    def chercher(self, texte):
        return self.lire(f"/api/recherche?q={texte}")

    def une(self, texte):
        trouvees = self.chercher(texte)
        self.assertEqual(len(trouvees), 1, texte)
        return trouvees[0]

    def compter(self):
        return self.lire("/api/donnees")["personnes"]

    # --- import et fusion ---
    def test_effectifs_et_fusions(self):
        self.assertEqual(self.premier["phase"], "repos", self.premier)
        donnees = self.lire("/api/donnees")
        self.assertEqual([(f["personnes"], f["unions"]) for f in donnees["fichiers"]],
                         [(len(fictif.MOREL), len(fictif.UNIONS_MOREL)), (len(fictif.VASSEUR), len(fictif.UNIONS_VASSEUR))])
        # les 5 communs sont proposés, pas l'homonyme d'Auguste ; mêmes identifiants (@I6@) dans les deux fichiers pour deux personnes
        self.assertEqual({p["a"]["prenoms"] for p in self.proposees}, {p[1] for p in fictif.COMMUNS})
        self.assertEqual(donnees["personnes"], len(fictif.MOREL) + len(fictif.VASSEUR) - len(fictif.COMMUNS))
        self.assertEqual([p["prenoms"] for p in donnees["jonction"]], ["Henri Louis", "Jeanne"])

    def test_fiches_exactes(self):
        """Chaque personne des fichiers fictifs se retrouve avec son nom, ses dates, ses parents et ses enfants."""
        for fichier, (personnes, unions) in enumerate(((fictif.MOREL, fictif.UNIONS_MOREL), (fictif.VASSEUR, fictif.UNIONS_VASSEUR)), 1):
            noms = {p[0]: p[1] for p in personnes}
            for k, (cle, prenoms, nom, sexe, naissance, lieu, deces, _) in enumerate(personnes, 1):
                with self.subTest(cle):
                    fiche = self.lire(f"/api/personnes/{fichier}-I{k}")
                    self.assertEqual((fiche["prenoms"], fiche["nom"], fiche["sexe"]), (prenoms, nom, sexe))
                    siens = [e for e in fiche["evenements"] if e["fichier"] == fichier]
                    self.assertEqual([e["date_origine"] for e in siens if e["type"] == "BIRT"], [naissance] if naissance or lieu else [])
                    self.assertEqual([e["date_origine"] for e in siens if e["type"] == "DEAT"], [deces] if deces else [])
                    parents = {noms[x] for p, m, enfants, _ in unions if cle in enfants for x in (p, m) if x}
                    self.assertLessEqual(parents, {p["prenoms"] for c in fiche["parents"] for p in (c["pere"], c["mere"]) if p})
                    enfants = {noms[e] for p, m, liste, _ in unions if cle in (p, m) for e in liste}
                    self.assertEqual({e["prenoms"] for u in fiche["unions"] for e in u["enfants"]}, enfants)
        auguste = self.lire("/api/personnes/1-I6")
        self.assertEqual([u["conjoint"]["prenoms"] for u in auguste["unions"]], ["Rose", "Marie"])  # unions multiples, par date
        self.assertEqual(next(e for e in auguste["evenements"] if e["type"] == "DEAT")["sources"], ["État civil fictif, vue 12"])

    def test_branches_vivants_et_estimations(self):
        self.assertEqual([self.une(q)["branche"] for q in ("auguste privas", "berthe", "emile", "paul", "henri", "jeanne")], [1, 2, 0, 0, 1, 2])
        self.assertEqual([self.une(q)["vivant"] for q in ("emile", "henri", "louis vasseur")], [True, False, False])
        rose = self.une("rose blanc")
        self.assertEqual(rose["signe_naissance"], "est")
        self.assertLessEqual(rose["naissance"], 1911 - 13)
        self.client.patch("/api/reglages", json={"seuil_vivant": 80})
        self.assertEqual(self.lire("/api/etat")["reglages"]["seuil_vivant"], 80)

    def test_annees_de_la_frise(self):
        with contextlib.closing(sqlite3.connect(DONNEES / "arbre.sqlite")) as base:
            premiere = base.execute("SELECT min(naissance) FROM personnes").fetchone()[0]
        self.assertEqual(self.lire("/api/etat")["annees"], {"premiere": premiere, "debut": premiere})  # petite base : toutes les années
        with contextlib.closing(sqlite3.connect(":memory:")) as base:
            base.execute("CREATE TABLE personnes (naissance INTEGER)")
            self.assertIsNone(consultation.annees(base))
            base.executemany("INSERT INTO personnes VALUES (?)", [(1418,), (None,), *((1587 + k // 5,) for k in range(1000))])
            self.assertEqual(consultation.annees(base), {"premiere": 1418, "debut": 1580})

    def test_recherche(self):
        self.assertEqual(self.une("EMILE mor")["prenoms"], "Émile")
        self.assertEqual({p["prenoms"] for p in self.chercher("morel arras")}, {"Auguste"})
        self.assertEqual(self.chercher("introuvable"), [])
        self.assertEqual(self.chercher('" OR *'), [])  # syntaxe de recherche plein texte neutralisée

    def test_fiche_sans_repetition(self):
        """Émile et Sophie sont dans les deux fichiers, sans l'autre parent : une union par fichier, un seul enfant et un seul père montrés."""
        emile, sophie = self.lire("/api/personnes/1-I3"), self.lire("/api/personnes/1-I4")
        self.assertEqual([(u["conjoint"], [e["prenoms"] for e in u["enfants"]]) for u in emile["unions"]], [(None, ["Sophie"])])
        self.assertEqual([(p["pere"]["prenoms"], p["mere"]) for p in sophie["parents"]], [("Émile", None)])
        self.assertEqual([(p["pere"]["prenoms"], p["mere"]["prenoms"]) for p in emile["parents"]], [("Henri Louis", "Jeanne")])

    def test_arbre(self):
        def prenoms(rangs):
            return [None if k is None else arbre["personnes"][k][arbre["champs"].index("prenoms")] for k in rangs]
        arbre = self.lire("/api/arbre/2-I2")  # Jeanne, par son identifiant dans le second fichier
        self.assertEqual(prenoms([0]), ["Jeanne"])
        self.assertEqual({tuple(prenoms(p)) for p in arbre["parents"]}, {("Jeanne", "Louis", "Berthe")})
        self.assertEqual([(*prenoms([p, conjoint]), prenoms(enfants)) for p, conjoint, enfants in arbre["couples"]],
                         [("Jeanne", "Henri Louis", ["Émile"]), ("Émile", None, ["Sophie"]), ("Sophie", "Paul", [])])  # jusqu'au dernier descendant
        self.assertEqual(len(arbre["personnes"]), 7)
        arbre = self.lire("/api/arbre/1-I6")  # Auguste, marié deux fois
        self.assertEqual([prenoms([c])[0] for p, c, _ in arbre["couples"] if p == 0], ["Rose", "Marie"])
        self.assertEqual(self.client.get("/api/arbre/9-I1").status_code, 404)

    def test_annuler_fusion(self):
        avant = self.compter()
        sophie = [p for p in self.lire("/api/rapprochements")["paires"] if p["a"]["prenoms"] == "Sophie"]
        self.assertTrue(sophie[0]["meme"])
        self.valider(sophie, None)
        self.assertEqual(self.compter(), avant + 1)
        self.valider(sophie, False)
        self.assertIs([p for p in self.lire("/api/rapprochements")["paires"] if p["a"]["prenoms"] == "Sophie"][0]["meme"], False)

    def test_valeur_retenue(self):
        """Désaccord sur la naissance d'Henri : la valeur choisie s'affiche, et survit à un rafraîchissement renuméroté."""
        autre = [(*p[:4], "4 MAR 1920", *p[5:]) if p[0] == "henri" else p for p in fictif.VASSEUR]
        fictif.ecrire(SOURCE, vasseur=fictif.gedcom(autre, fictif.UNIONS_VASSEUR))
        self.assertEqual(self.rafraichir()["phase"], "repos")
        self.assertEqual(self.une("henri")["naissance"], 1919)
        self.lire("/api/arbre/1-I1")
        self.assertEqual(self.client.put("/api/personnes/1-I1/valeurs", json={"champ": "BIRT", "fichier": 2}).status_code, 200)
        self.assertEqual(self.une("henri")["naissance"], 1920)
        arbre = self.lire("/api/arbre/1-I1")  # la mémoire du serveur suit aussi
        self.assertEqual(next(p for p in arbre["personnes"] if p[0] == "1-I1")[arbre["champs"].index("naissance")], 1920)
        self.assertFalse(self.lire("/api/etat")["a_appliquer"])
        fictif.ecrire(SOURCE, vasseur=fictif.gedcom(autre, fictif.UNIONS_VASSEUR, decalage=700))
        self.rafraichir()
        self.assertEqual(self.une("henri")["naissance"], 1920)
        self.assertEqual([f["retenus"] for f in self.lire("/api/personnes/1-I1")["fiches"]], [[], ["BIRT"]])
        self.client.put("/api/personnes/1-I1/valeurs", json={"champ": "BIRT", "fichier": 1})
        self.assertEqual(self.une("henri")["naissance"], 1919)

    # --- rafraîchissement ---
    def test_rien_de_change(self):
        (SOURCE / "MOREL_export.ged").touch()
        self.assertEqual(self.rafraichir()["resultat"], "inchange")
        self.assertFalse(self.lire("/api/etat")["source_modifiee"])

    def test_renumerotation(self):
        """Tous les identifiants changent et se décalent sur d'autres personnes : fusions et personne centrale restent les bonnes."""
        self.client.put("/api/centrale", json={"ref": "1-I4"})
        avant = self.compter()
        fictif.ecrire(SOURCE, fictif.gedcom(fictif.MOREL[::-1], fictif.UNIONS_MOREL, decalage=3), fictif.gedcom(fictif.VASSEUR[::-1], fictif.UNIONS_VASSEUR))
        self.assertTrue(self.lire("/api/etat")["source_modifiee"])
        tache = self.rafraichir()
        self.assertEqual([(f["ajoutees"], f["modifiees"], f["disparues"]) for f in tache["termine"]["bilan"]], [(0, 0, 0)] * 2)
        self.assertEqual((tache["termine"]["orphelins"], self.compter()), (0, avant))
        self.assertTrue(all(p["a"]["nom"] == p["b"]["nom"] and p["meme"] for p in self.lire("/api/rapprochements")["paires"]))
        for _ in range(3):  # après l'import, puis de retour à l'ancienne numérotation, puis à la nouvelle
            centrale = self.lire("/api/etat")["centrale"]
            self.assertEqual(self.lire(f"/api/personnes/{centrale}")["prenoms"], "Sophie")
            self.assertTrue(all(p["a"]["nom"] == p["b"]["nom"] and p["meme"] for p in self.lire("/api/rapprochements")["paires"]))
            self.assertEqual(self.client.post("/api/donnees/revenir").status_code, 200)

    def test_identifiants_echanges(self):
        """Deux personnes fusionnées échangent leurs identifiants : chaque fusion reste sur la bonne personne."""
        avant = self.lire("/api/rapprochements")["paires"]
        ordre = [p[0] for p in fictif.MOREL]
        a, b = ordre.index("henri"), ordre.index("jeanne")
        echangees = list(fictif.MOREL)
        echangees[a], echangees[b] = echangees[b], echangees[a]
        fictif.ecrire(SOURCE, fictif.gedcom(echangees, fictif.UNIONS_MOREL))
        self.assertEqual(self.rafraichir()["termine"]["orphelins"], 0)
        noms = lambda paires: sorted((p["a"]["prenoms"], p["b"]["prenoms"], p["meme"]) for p in paires)
        self.assertEqual(noms(self.lire("/api/rapprochements")["paires"]), noms(avant))
        self.client.post("/api/rapprochements/appliquer")  # les choix eux-mêmes, relus depuis leur base
        self.attendre()
        self.assertEqual(noms(self.lire("/api/rapprochements")["paires"]), noms(avant))

    def test_choix_orphelin(self):
        """La personne fusionnée disparaît d'un fichier : le choix est soumis, puis abandonné."""
        sans_paul = [p for p in fictif.VASSEUR if p[0] != "paul"]
        unions = [("", m, e, d) if p == "paul" else (p, m, e, d) for p, m, e, d in fictif.UNIONS_VASSEUR]
        fictif.ecrire(SOURCE, vasseur=fictif.gedcom(sans_paul, unions, decalage=50))
        self.client.post("/api/donnees/rafraichir", json=None)
        self.assertEqual(self.attendre()["phase"], "confirmation")  # 1 disparue sur 9 : plus de 10 %
        self.client.post("/api/donnees/confirmer", json={"accepter": True})
        self.assertEqual(self.attendre()["termine"]["orphelins"], 1)
        orphelins = self.lire("/api/rapprochements")["orphelins"]
        self.assertEqual([o["identite"]["prenoms"] for o in orphelins], ["paul"])
        self.client.post(f"/api/orphelins/{orphelins[0]['id']}", json={"individu": None})
        self.client.post("/api/rapprochements/appliquer")
        self.attendre()
        self.assertEqual(self.lire("/api/rapprochements")["orphelins"], [])

    def test_fichier_abime(self):
        avant = (DONNEES / "arbre.sqlite").read_bytes()
        entier = fictif.gedcom(fictif.MOREL, fictif.UNIONS_MOREL)
        fictif.ecrire(SOURCE, entier[:len(entier) // 2])
        with self.assertLogs("uvicorn.error", "ERROR"):
            tache = self.rafraichir()
        self.assertEqual(tache["phase"], "echec")
        self.assertRegex(tache["erreur"], "MOREL_export.ged : fichier incomplet")
        self.assertEqual((DONNEES / "arbre.sqlite").read_bytes(), avant)
        self.assertFalse((DONNEES / "arbre-nouvelle.sqlite").exists())

    def test_export_incomplet_refuse(self):
        avant = self.compter()
        fictif.ecrire(SOURCE, fictif.gedcom(fictif.MOREL[:9], [u for u in fictif.UNIONS_MOREL if u[0] in ("henri", "emile", "paul", "auguste")]))
        self.assertEqual(self.rafraichir()["phase"], "confirmation")
        self.assertEqual(self.client.post("/api/donnees/rafraichir", json=None).status_code, 409)  # une réponse est attendue
        self.client.post("/api/donnees/confirmer", json={"accepter": False})
        self.assertEqual((self.attendre()["phase"], self.compter()), ("repos", avant))

    def test_fichier_renomme_puis_retire(self):
        (SOURCE / "VASSEUR_export.ged").rename(SOURCE / "Vasseur 2027.ged")
        questions = self.rafraichir()
        self.assertEqual((questions["resultat"], questions["nouveaux"], [d["id"] for d in questions["disparus"]]), ("questions", ["Vasseur 2027.ged"], [2]))
        avant = self.compter()
        self.assertEqual(self.rafraichir({"nouveaux": {"Vasseur 2027.ged": 2}})["phase"], "repos")
        self.assertEqual(self.compter(), avant)
        (SOURCE / "Vasseur 2027.ged").unlink()
        self.assertEqual(self.rafraichir()["resultat"], "questions")
        self.rafraichir({"retirer": [2]})
        self.assertEqual(self.compter(), len(fictif.MOREL))
        self.assertFalse(self.lire("/api/etat")["jonction"])
        fictif.ecrire(SOURCE)
        (SOURCE / "VASSEUR_export.ged").rename(SOURCE / "Vasseur 2027.ged")
        self.rafraichir()
        self.assertEqual(self.compter(), avant)  # la branche revient avec ses fusions

    def test_revenir(self):
        self.assertEqual(self.client.post("/api/donnees/revenir").status_code, 400)
        avant = self.compter()
        fictif.ecrire(SOURCE, fictif.gedcom([*fictif.MOREL, ("ajout", "Ajoutée", "MOREL", "F", "1900", fictif.PRIVAS, "", "")], fictif.UNIONS_MOREL))
        self.assertEqual(self.rafraichir()["termine"]["bilan"][0]["ajoutees"], 1)
        for attendu in (avant, avant + 1):
            self.client.post("/api/donnees/revenir")
            self.assertEqual(self.compter(), attendu)

    def test_ignorer_un_fichier(self):
        self.client.patch("/api/donnees/fichiers/2", json={"ignore": True})
        self.rafraichir()
        self.assertEqual(self.compter(), len(fictif.MOREL))

    def test_aucun_fichier_a_charger(self):
        """Tout décocher n'efface rien : le rafraîchissement est refusé et dit quoi faire ; recocher suffit, sans relire les fichiers."""
        avant = self.compter()
        for fichier in (1, 2):
            self.client.patch(f"/api/donnees/fichiers/{fichier}", json={"ignore": True})
        reponse = self.client.post("/api/donnees/rafraichir")
        self.assertEqual((reponse.status_code, self.compter()), (400, avant))
        self.assertIn("« Charger »", reponse.text)
        for fichier in (1, 2):
            self.client.patch(f"/api/donnees/fichiers/{fichier}", json={"ignore": False})
        self.assertEqual(self.client.post("/api/donnees/rafraichir").json(), {"resultat": "inchange"})

    def test_base_d_une_version_precedente(self):
        """Les choix faits quand chaque fichier avait une couleur sont gardés, sans elle ; un nouveau fichier peut s'ajouter."""
        chemin = socle.dossier_jetable("genealogie-choix-") / "choix.sqlite"
        with contextlib.closing(sqlite3.connect(chemin)) as ancienne, ancienne:
            ancienne.executescript(choix.SCHEMA.replace("branche TEXT NOT NULL,", "branche TEXT NOT NULL, teinte TEXT NOT NULL,"))
            ancienne.execute("INSERT INTO fichiers (nom, branche, teinte, ignore) VALUES ('MOREL.ged', 'Les Morel', 'violet', 1)")
        for _ in range(2):  # la seconde ouverture n'a plus rien à faire
            with contextlib.closing(choix.ouvrir(chemin)) as connexion:
                self.assertEqual(choix.fichiers(connexion), [{"id": 1, "nom": "MOREL.ged", "branche": "Les Morel", "ignore": 1}])
        with contextlib.closing(choix.ouvrir(chemin)) as connexion, connexion:
            self.assertEqual(choix.ajouter_fichier(connexion, "VASSEUR_export.ged"), 2)

    # --- protections ---
    def test_dossier_source_jamais_modifie(self):
        avant = empreintes()
        fichiers = self.lire("/api/donnees/fichiers")["fichiers"]
        self.assertEqual([f["etat"] for f in fichiers], ["inchange", "inchange"])
        self.client.patch("/api/donnees/fichiers/1", json={"branche": "Autre"})
        self.assertEqual(empreintes(), avant)

    def test_ecriture_d_un_autre_site(self):
        self.assertEqual(self.client.post("/api/donnees/revenir", headers={"sec-fetch-site": "cross-site"}).status_code, 403)
        self.assertIn("default-src 'self'", self.client.get("/sante").headers["content-security-policy"])

    def test_valeurs_refusees(self):
        for methode, chemin, corps in (("PATCH", "/api/reglages", {"seuil_vivant": 5}), ("PATCH", "/api/reglages", {"inconnu": True}),
                                       ("PATCH", "/api/donnees/fichiers/1", {"teinte": "vert"}), ("PATCH", "/api/donnees/fichiers/1", {"id": 4}),
                                       ("PUT", "/api/personnes/1-I1/valeurs", {"champ": "x", "fichier": 1}),
                                       ("POST", "/api/rapprochements", {"decisions": [{"a": 1, "b": 1, "meme": True}]})):
            with self.subTest(chemin):
                self.assertEqual(self.client.request(methode, chemin, json=corps).status_code, 400)

    def test_sauvegarde(self):
        dossier = DONNEES / "sauvegardes"
        dossier.mkdir(exist_ok=True)
        for k in range(1, 7):
            (dossier / f"choix-2020-01-0{k}.sqlite.gz").write_bytes(b"")
        copie = sauvegarde.sauvegarder()
        self.assertEqual(len(list(dossier.iterdir())), 5)
        relue = sqlite3.connect(":memory:")
        self.addCleanup(relue.close)
        relue.deserialize(gzip.decompress(copie.read_bytes()))
        self.assertEqual(relue.execute("SELECT COUNT(*) FROM rapprochements WHERE meme").fetchone()[0], len(fictif.COMMUNS))


if __name__ == "__main__":
    unittest.main()
