"""Pages dans Firefox, sur les familles fictives : import par le bouton, fusions, arbre, fiche, recherche, constellation, carte, lieux à vérifier, statistiques, regroupements, téléphone.

Un seul Firefox, un onglet par essai. Suite longue : ignorée avec GENEALOGIE_TESTS_RAPIDES=1.
"""

import json
import os
import time
import unittest
import urllib.error
import urllib.request

import socle
SOURCE, DONNEES = socle.preparer()
import fictif  # noqa: E402
import navigateur  # noqa: E402
from serveur import Serveur  # noqa: E402

CARTES = "document.querySelectorAll('.personne:not(.inconnue)').length"
VUE = "(() => { const m = new DOMMatrix(document.querySelector('#blocs').style.transform); return [m.e, m.f, m.a]; })()"
IMMOBILE = "[...document.querySelectorAll('.personne')].every((e) => e.style.opacity === '1' && !e.matches('.partante'))"
CIEL_PRET = "document.querySelector('#qui b')?.textContent && !document.querySelector('#ciel').classList.contains('calcul') && document.querySelector('#ciel').dataset.forme !== undefined"
COMPTE = "document.querySelector('#compte').textContent.replaceAll('\u202f', ' ')"
CARTES_PRETES = "document.querySelector('#cartes')?.dataset.pret"
PLACES = ("document.querySelector('#places').hidden ? '' : [1, 2].map((k) => { const b = document.querySelector(`#place-${k}`); "
          "return `${b.querySelector('b').textContent}${b.ariaPressed === 'true' ? '*' : ''}${b.matches('.changee') ? '+' : ''}`; }).join(' / ')")
PLACES = f"({PLACES})"  # « Émile / Paul » ; * : place à remplir, + : place qui vient de changer
CONSIGNE = "document.querySelector('#consigne').innerText.trim()"
LIGNE = "[...document.querySelectorAll('.personne.sur-chemin > b')].map((e) => e.textContent).sort().join()"
NUMEROS = "[...document.querySelectorAll('.numero')].map((e) => e.textContent + e.parentElement.querySelector('b').textContent).sort().join()"
TOUCHER = "document.querySelector('.personne[data-ref=\"%s\"]').click()"
NOMS = "[...document.querySelectorAll('.personne > b')].map((e) => e.textContent)"


@unittest.skipIf(os.environ.get("GENEALOGIE_TESTS_RAPIDES"), "suite rapide")
@unittest.skipUnless(navigateur.disponible(), "Firefox ou websockets absent")
class Pages(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        fictif.ecrire(SOURCE, morel=fictif.gedcom(fictif.MOREL + fictif.DISPERSES + fictif.ECRITURES, fictif.UNIONS_MOREL))
        cls.adresse = cls.enterClassContext(Serveur(SOURCE, DONNEES)).adresse
        cls.firefox = cls.enterClassContext(navigateur.Firefox())
        cls.importer(cls)

    def importer(self):
        """Premier parcours de l'utilisateur : page vide, Rafraîchir, Tout valider, Appliquer."""
        with self.firefox.onglet(1280, 860) as n:
            n.aller(self.adresse, attendre="!document.querySelector('#sans-donnees').hidden")
            n.aller(self.adresse + "donnees", attendre="document.querySelectorAll('.fichier').length === 2")
            n.cliquer("#rafraichir")
            n.attendre("document.querySelectorAll('.paire').length === 5")
            n.cliquer("#tout-valider")
            n.attendre("!document.querySelector('#appliquer').hidden && document.querySelector('#tout-valider').hidden")
            n.cliquer("#appliquer")
            n.attendre("document.querySelector('.reussite')?.textContent === 'Choix appliqués.' && document.querySelector('#etat').textContent === 'À jour'")
            n.attendre("document.querySelector('#contenu-rapport').textContent.includes('se rejoignent par Henri Louis Morel et Jeanne Vasseur')")
            assert not n.erreurs(), n.erreurs()

    def setUp(self):
        """Session vide, et sans limite de période : les familles de l'essai vont de 1582 à nos jours."""
        self.session(personne=None, sens=None, population=None, branche=None, sexe=None, perimetre=None, cousins=None, mode=None, prenoms=None, coloration=None, degrade=None, palette=None, rotation=None,
                     bulle_min=None, bulle_max=None, trait_min=None, trait_max=None, faits=None, cercle_min=None, cercle_max=None, regroupement=None, de="tout", a="tout", barre_de="tout", barre_a="tout")

    def onglet(self, largeur, hauteur):
        """Onglet de l'essai. À la fin, les derniers choix de la page partent et arrivent avant qu'il se ferme : sinon ils peuvent tomber dans la session
        de l'essai suivant, juste après sa remise à zéro."""
        n = self.enterContext(self.firefox.onglet(largeur, hauteur))
        self.addCleanup(n.evaluer, """(() => { const envois = [], envoyer = window.fetch;
            window.fetch = (...a) => { const envoi = envoyer(...a); envois.push(envoi); return envoi; };
            dispatchEvent(new Event('pagehide'));
            return Promise.allSettled(envois).then(() => true); })()""")
        return n

    def session(self, **changements) -> dict:
        """Écrit la session du serveur et la rend, comme le ferait un autre appareil."""
        requete = urllib.request.Request(self.adresse + "api/session", json.dumps(changements).encode(), {"Content-Type": "application/json"}, method="PATCH")
        with urllib.request.urlopen(requete) as reponse:
            return json.load(reponse)

    def ouvrir(self, chemin="?personne=1-I3", largeur=1280, hauteur=860):
        n = self.onglet(largeur, hauteur)
        n.aller(self.adresse + chemin, attendre=f"{CARTES} > 3 && {IMMOBILE}")
        self.addCleanup(lambda: self.assertEqual(n.erreurs(), []))
        return n

    def test_adresses_d_avant(self):
        """Un favori de la v1 (`carte.html?…`) ouvre le même écran, avec ce qu'il demandait ; une adresse inconnue n'est pas une page."""
        n = self.onglet(1280, 860)
        n.aller(self.adresse + "constellation.html?personne=1-I6", attendre=CIEL_PRET)
        self.assertEqual(n.evaluer("[location.pathname, document.querySelector('#qui b').textContent.split(' ')[0]]"), ["/constellation", "Auguste"])
        self.assertIn("personne=1-I6", n.evaluer("location.search"))
        n.aller(self.adresse + "index.html?personne=1-I1", attendre=f"document.querySelector('.centrale b')?.textContent === 'Henri' && {IMMOBILE}")
        self.assertEqual(n.evaluer("location.pathname"), "/")
        with self.assertRaises(urllib.error.HTTPError) as refus:
            urllib.request.urlopen(self.adresse + "ailleurs")
        self.assertEqual(refus.exception.code, 404)
        refus.exception.close()

    def test_arbre_et_adresse(self):
        n = self.ouvrir()
        self.assertLessEqual({"Émile", "Henri", "Jeanne", "Auguste", "Marie", "Louis", "Berthe", "Sophie"}, set(n.evaluer(NOMS)))
        self.assertEqual(n.evaluer("document.querySelector('.centrale b').textContent"), "Émile")
        n.cliquer(".personne[data-ref='1-I1']")
        n.attendre(f"document.querySelector('.centrale b').textContent === 'Henri' && {IMMOBILE}")
        self.assertIn("personne=1-I1", n.evaluer("location.search"))
        self.assertIn("Instituteur", n.evaluer("document.querySelector('.resume').textContent"))
        n.evaluer("history.back()")
        n.attendre("document.querySelector('.centrale b').textContent === 'Émile'")

    def test_arbre_entier(self):
        """Toutes les générations d'un coup ; chaque couple forme un bloc ; vu de loin, un appui rapproche."""
        n = self.ouvrir()
        n.cliquer("#tout-voir")
        n.attendre(f"{NOMS}.includes('Antoine') && {NOMS}.includes('Paul') && {IMMOBILE}")
        rectangles = "[...document.querySelectorAll('.personne')].map((e) => [e, e.getBoundingClientRect()])"
        self.assertFalse(n.evaluer(f"""(() => {{ const r = {rectangles}.map(([, b]) => b);
            return r.some((a, i) => r.some((b, j) => i < j && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1)); }})()"""))
        pere, mere = n.evaluer("['1-I1', '1-I2'].map((ref) => { const b = document.querySelector(`.personne[data-ref='${ref}']`).getBoundingClientRect(); return [b.left, b.right, b.top]; })")
        self.assertAlmostEqual(pere[1], mere[0], delta=0.5)
        self.assertAlmostEqual(pere[2], mere[2], delta=0.5)
        self.assertEqual(n.evaluer("[document.querySelectorAll('.implexe').length, ...['1-I12', '1-I13'].map((ref) => document.querySelectorAll(`.personne[data-ref='${ref}']`).length)]"), [0, 1, 1])  # Antoine et Claudine, ancêtres par deux branches
        n.evaluer("(() => { const b = document.querySelector('#zoom-moins'); for (let i = 0; i < 12; i++) b.click(); })()")
        n.attendre("!document.querySelector('.personne') && document.querySelector('#arbre').matches('.de-loin')")
        n.evaluer("(() => { const d = document.querySelector('#dessin'), b = d.getBoundingClientRect(); d.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: b.left + b.width / 2, clientY: b.top + b.height / 2 })); })()")
        n.attendre(f"{CARTES} > 3 && {IMMOBILE} && !document.querySelector('#arbre').matches('.de-loin')")
        self.assertIn("personne=1-I3", n.evaluer("location.search"))  # rapprocher ne change pas de personne

    def test_arbre_hors_ecran(self):
        """Les cartes hors de l'écran ne sont pas dans la page ; elles y reviennent."""
        n = self.ouvrir()
        glisser = "(dx) => { const a = document.querySelector('#arbre'); for (const [type, x] of [['pointerdown', 0], ['pointermove', dx], ['pointerup', dx]]) a.dispatchEvent(new PointerEvent(type, { bubbles: true, button: 0, pointerId: 1, clientX: 600 + x, clientY: 300 })); }"
        n.evaluer("document.querySelector('#arbre').setPointerCapture = () => {}; 0")  # pointeur simulé
        n.evaluer(f"({glisser})(-5000)")
        n.attendre("!document.querySelector('.personne')")
        n.evaluer(f"({glisser})(5000)")
        n.attendre(f"{NOMS}.includes('Émile') && {IMMOBILE}")

    def ouvrir_lien(self, chemin="?personne=1-I3", largeur=1280, hauteur=860):
        """Arbre ouvert avec Émile pour personne par défaut, le temps de l'essai."""
        n = self.ouvrir(largeur=largeur, hauteur=hauteur)
        defaut = "(ref) => fetch('/api/centrale', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ref }) }).then((r) => r.status)"
        avant = n.evaluer("fetch('/api/etat').then((r) => r.json()).then((e) => e.centrale)")  # un autre essai a pu la changer
        self.assertEqual(n.evaluer(f"({defaut})('1-I3')"), 200)
        self.addCleanup(n.evaluer, f"({defaut})('{avant}')")
        n.aller(self.adresse + chemin, attendre=f"{CARTES} > 3 && {IMMOBILE} && document.querySelector('#identite h2')")
        return n

    def test_lien_entre_deux_personnes(self):
        """Bouton « lien » : places préremplies ou à choisir, dans l'arbre ou par la recherche ; ensuite la personne choisie remplace la plus proche."""
        n = self.ouvrir_lien("")
        n.attendre(f"document.querySelector('#places').hidden && {PLACES} === '' && document.querySelector('#lier').offsetHeight === 44")
        n.cliquer("#lier")  # la personne par défaut est affichée : l'autre place attend
        n.attendre(f"{PLACES} === 'Émile / à choisir*' && {CONSIGNE} === 'Touchez quelqu’un, ou cherchez'")
        self.assertFalse(n.evaluer("location.search.includes('lien')"))
        n.evaluer(TOUCHER % "1-I3")  # pas avec soi-même
        n.attendre("document.querySelector('#message:popover-open')?.textContent.includes('déjà la personne 1')")
        n.evaluer(TOUCHER % "1-I6")
        n.attendre(f"{LIGNE} === 'Anne,Antoine,Antoine,Auguste,Claudine,Claudine,Henri,Jules,Marie,Noémie,Pierre,Émile' && {PLACES} === 'Émile / Auguste' && {NUMEROS} === '1Émile,2Auguste' && {IMMOBILE} && document.querySelector('#consigne').hidden")
        # par Marie aussi, cousine d'Auguste : la seconde branche monte plus haut que lui
        n.attendre("document.querySelector('#phrase')?.textContent === 'Grand-père d’Émile Morel. Aussi cousin issu de germains à 2 générations d’écart.'")
        n.evaluer(TOUCHER % "1-I1")  # Henri : aussi loin de l'un que de l'autre, la seconde change
        n.attendre(f"{LIGNE} === 'Henri,Émile' && {PLACES} === 'Émile / Henri+' && {CONSIGNE} === 'Henri remplace Auguste' && {IMMOBILE}")
        n.evaluer(TOUCHER % "1-I3")  # l'autre bout : sa fiche, sans changer le lien
        n.attendre(f"document.querySelector('#identite h2').textContent.startsWith('Émile') && {PLACES} === 'Émile / Henri' && {LIGNE} === 'Henri,Émile'")
        n.evaluer("history.back()")
        n.attendre("document.querySelector('#identite h2').textContent.startsWith('Henri')")

        n.cliquer("#chercher")  # recherche sans toucher de place : Paul, gendre d'Émile, remplace Émile
        n.touches(*"PAUL")
        n.attendre("document.querySelectorAll('#recherche li').length === 1")
        n.touches("\ue007")
        n.attendre(f"{LIGNE} === 'Henri,Paul,Sophie,Émile' && {PLACES} === 'Paul+ / Henri' && {CONSIGNE} === 'Paul remplace Émile, plus proche' && {IMMOBILE}")
        self.assertIn("par mariage", n.evaluer("document.querySelector('#message').textContent"))
        self.assertFalse(n.evaluer("(() => { const [a, b, c] = ['#message', '#lien-deux', '#consigne'].map((s) => document.querySelector(s).getBoundingClientRect()); return [b, c].some((x) => a.bottom > x.top && a.top < x.bottom); })()"))
        n.attendre(f"document.querySelector('#consigne').hidden && {PLACES} === 'Paul / Henri'")  # l'annonce passe

        n.cliquer("#place-2")  # place touchée : elle l'emporte sur la proximité
        n.attendre(f"{PLACES} === 'Paul / Henri*'")
        n.cliquer("#place-2")  # y renoncer
        n.attendre(f"{PLACES} === 'Paul / Henri' && document.querySelector('#consigne').hidden")
        n.cliquer("#place-1")
        n.attendre(f"{PLACES} === 'Paul* / Henri'")
        x, y = n.centre("#vider-place")
        n.toucher(x, y)  # la poubelle retire Paul : l'arbre d'Henri, la place 1 à choisir
        n.attendre(f"{PLACES} === 'à choisir* / Henri' && {LIGNE} === '' && document.querySelector('.centrale b').textContent === 'Henri' && !location.search.includes('lien') && {IMMOBILE}")
        n.evaluer("history.back()")  # Précédent le ramène
        n.attendre(f"{PLACES} === 'Paul / Henri' && document.querySelector('#consigne').hidden && {LIGNE} === 'Henri,Paul,Sophie,Émile'")
        n.cliquer("#place-2")
        n.cliquer("#chercher-place")
        n.attendre("!document.querySelector('#recherche').hidden && document.querySelector('#recherche label > span').textContent.startsWith('Personne 2 : ')")
        n.touches(*"SOPHIE")
        n.attendre("document.querySelectorAll('#recherche li').length === 1")
        n.touches("\ue007")
        n.attendre(f"{LIGNE} === 'Paul,Sophie' && {PLACES} === 'Paul / Sophie+' && document.querySelector('#consigne').hidden && {IMMOBILE}")
        n.evaluer("history.back()")
        n.attendre(f"{LIGNE} === 'Henri,Paul,Sophie,Émile' && {PLACES} === 'Paul / Henri' && {IMMOBILE}")

        n.cliquer("#lier")  # quitter : l'arbre de la dernière personne montrée
        n.attendre(f"{PLACES} === '' && {LIGNE} === '' && document.querySelectorAll('.centrale').length === 1 && document.querySelector('.centrale b').textContent === 'Paul' && !document.querySelector('.numero') && {IMMOBILE}")
        self.assertNotIn("lien", n.evaluer("location.search"))
        n.cliquer("#lier")  # un autre profil est affiché : le lien se dessine aussitôt
        n.attendre(f"{LIGNE} === 'Paul,Sophie,Émile' && {PLACES} === 'Émile / Paul' && {IMMOBILE}")
        n.evaluer("document.querySelector('#accueil').click()")
        n.attendre(f"{PLACES} === '' && !location.search.includes('lien') && document.querySelector('.centrale b').textContent === 'Émile'")

    def test_lien_place_vide(self):
        """Avant que le lien soit complet, la personne 1 peut encore changer ; glisser l'arbre ne choisit personne ; Précédent quitte."""
        n = self.ouvrir_lien()
        n.cliquer("#lier")
        n.attendre(f"{PLACES} === 'Émile / à choisir*'")
        place = "document.querySelector('#blocs').style.transform"
        avant = n.evaluer(place)
        n.glisser_doigt(120, 700, 260, 760)
        n.attendre(f"{place} !== '{avant}'")
        self.assertEqual(n.evaluer(PLACES), "Émile / à choisir*")
        n.cliquer("#place-1")
        n.attendre(f"{PLACES} === 'Émile* / à choisir'")
        n.toucher(*n.centre("#vider-place"))  # seule personne du lien : on quitte
        n.attendre(f"{PLACES} === '' && document.querySelector('#consigne').hidden && document.querySelector('#lier').ariaPressed === 'false'")
        n.cliquer("#lier")
        n.cliquer("#place-1")
        n.attendre(f"{PLACES} === 'Émile* / à choisir'")
        n.evaluer(TOUCHER % "1-I1")
        n.attendre(f"{PLACES} === 'Henri / à choisir*' && document.querySelector('.centrale b').textContent === 'Henri' && {IMMOBILE}")
        n.evaluer(TOUCHER % "1-I2")
        n.attendre(f"{LIGNE} === 'Henri,Jeanne' && {PLACES} === 'Henri / Jeanne' && {IMMOBILE}")
        n.evaluer("history.back()")
        n.attendre(f"{PLACES} === '' && document.querySelector('.centrale b').textContent === 'Henri' && !document.querySelector('.numero')")

    def test_lien_telephone(self):
        """La pastille et la consigne tiennent dans l'arbre, même sur un petit téléphone, et la phrase du lien s'affiche."""
        n = self.ouvrir_lien("?personne=1-I6&lien=1-I3", 360, 640)
        n.attendre("document.querySelector('#phrase')?.offsetHeight > 0 && document.querySelectorAll('.numero').length === 2")
        n.cliquer("#place-1")
        n.attendre(f"{CONSIGNE} === 'Touchez quelqu’un, ou cherchez'")
        n.attendre(n.ANIMATIONS_FINIES)
        self.assertEqual(n.evaluer("""(() => { const a = document.querySelector('#arbre').getBoundingClientRect();
            return ['.commandes', '#lien-deux', '#consigne', '#vider-place', '#place-1', '#place-2', '#lier'].filter((s) => { const c = document.querySelector(s).getBoundingClientRect();
              return !c.width || c.top < a.top || c.left < a.left || c.right > a.right || c.bottom > a.bottom; }); })()"""), [])
        # la consigne laisse passer l'appui vers la carte qu'elle recouvre, sauf sur « cherchez »
        self.assertLess(n.evaluer("document.querySelector('#consigne').offsetHeight"), 65)  # deux lignes au plus
        self.assertEqual(n.evaluer("['#consigne > span', '#chercher-place', '#vider-place'].map((s) => { const c = document.querySelector(s).getBoundingClientRect(); return document.elementFromPoint(c.left + c.width / 2, c.top + c.height / 2).closest('#consigne') !== null; })"), [False, True, True])

    BRANCHES = "Antoine,Antoine,Anne,Auguste,Henri,Jules,Marie,Noémie,Pierre"  # les deux lignes d'Henri à Antoine, atteint de chaque côté
    APPARENTES = "document.querySelector('.apparentes')?.innerText.replace(/\\s+/g, ' ') ?? ''"

    def test_parents_apparentes(self):
        """Le panneau dit si les parents sont apparentés, et par qui ; « Voir les branches » les montre toutes, dans l'arbre et dans la constellation."""
        n = self.ouvrir("?personne=1-I1")
        n.attendre(f"({self.APPARENTES}).includes('Parents apparentés : 1,56 %')")
        texte = n.evaluer(self.APPARENTES)
        for attendu in ("Auguste Morel est cousin issu de germains de Marie Fabre.", "Antoine Morel et Claudine", "3 générations au-dessus du père, 3 générations au-dessus de la mère"):
            self.assertIn(attendu, texte)
        n.evaluer("document.querySelector('.voir-branches').click()")
        n.attendre(f"location.search.includes('lien=') && ({LIGNE}).split(',').sort().join() === '{self.BRANCHES}'.split(',').sort().join() && {IMMOBILE}")
        n.attendre("document.querySelector('#phrase')?.textContent === 'Arrière-arrière-petit-fils d’Antoine Morel, par 2 branches.'")
        n.evaluer("history.back()")
        n.attendre(f"!location.search.includes('lien') && {LIGNE} === '' && {IMMOBILE}")
        n = self.ouvrir("?personne=1-I1&fiche=1")
        n.attendre("document.querySelector('.fiche')?.innerText.replace(/\\s+/g, ' ').includes('Frères et sœurs : 1, n’a pas dépassé 5 ans Lucien Morel')")
        self.assertIn("demi-frère par le père", n.evaluer("document.querySelector('.fiche').innerText"))
        n = self.ouvrir("?personne=1-I3&fiche=1")  # ses parents, non ; son père, oui
        n.attendre(f"({self.APPARENTES}).includes('Aucun ancêtre commun connu entre ses parents.')")
        n.evaluer("document.querySelector('.apparentes summary').click()")
        self.assertIn("Consanguinité transmise : 0,78 % Celle de ses ancêtres, diluée de moitié à chaque génération.", n.evaluer(self.APPARENTES))
        self.assertIn("1 ancêtre aux parents apparentés Henri Louis Morel : 1,56 %", n.evaluer(self.APPARENTES))
        n.evaluer("document.querySelector('.apparentes details button').click()")
        n.attendre("document.querySelector('#identite h2').textContent.startsWith('Henri')")
        n = self.ouvrir("?personne=1-I6&fiche=1")  # mère inconnue
        n.attendre(f"({self.APPARENTES}).includes('Il faudrait connaître ses deux parents.')")

    def test_parents_apparentes_constellation(self):
        n = self.ouvrir_ciel("?personne=1-I1&autour=1-I1&fiche=1")
        n.attendre("document.querySelector('.voir-branches')")
        avant = self.image(n)
        n.evaluer("document.querySelector('.voir-branches').click()")
        n.attendre("document.querySelector('#phrase')?.textContent === 'Arrière-arrière-petit-fils d’Antoine Morel, par 2 branches.'")
        self.assertEqual(n.evaluer("location.pathname"), "/constellation")
        suivi = self.image(n)
        self.assertNotEqual(suivi, avant)
        n.evaluer("history.back()")
        n.attendre("!location.search.includes('lien')")
        self.assertNotEqual(self.image(n), suivi)
        n = self.ouvrir_statistiques("?personne=1-I1&fiche=1")  # un écran sans dessin de la lignée : la constellation s'ouvre
        n.attendre("document.querySelector('a.voir-branches')")
        n.evaluer("document.querySelector('a.voir-branches').click()")
        n.attendre(f"location.pathname === '/constellation' && location.search.includes('lien=') && {CIEL_PRET}")

    def test_parents_apparentes_telephone(self):
        n = self.ouvrir_ciel("?personne=1-I1&autour=1-I1&fiche=1", 360, 640)
        n.attendre("document.querySelector('.voir-branches')")
        n.evaluer("document.querySelector('.voir-branches').scrollIntoView({ block: 'center' })")
        n.attendre(n.ANIMATIONS_FINIES)
        self.assertEqual(n.evaluer("[document.documentElement.scrollWidth, document.querySelector('#contenu').scrollWidth - document.querySelector('#contenu').clientWidth]"), [360, 0])
        n.toucher(*n.centre(".voir-branches"))
        n.attendre("location.search.includes('lien=')")

    def test_cousins(self):
        """Bouton « Cousins » : combien à chaque degré, les ajouter, le choix retenu ; absent d'un lien."""
        n = self.ouvrir("?personne=1-I6")  # Auguste : Marie est issue de germains, et son épouse
        marie = "document.querySelectorAll('.personne[data-ref=\"1-I7\"]').length"
        self.assertEqual(n.evaluer(marie), 1)
        n.cliquer("#montrer-cousins")
        n.attendre("document.querySelector('#cousins:popover-open')")
        self.assertEqual(n.evaluer("[...document.querySelectorAll('#cousins label')].map((l) => l.innerText.trim().replace(/\\s+/g, ' ') + (l.querySelector('input').disabled ? ' -' : ''))"),
                         ["Aucun", "Germains 0 -", "Issus de germains 1", "3e degré 0 -", "4e degré 0 -", "5e degré 0 -"])
        n.cliquer("#cousins input[value='2']")
        n.attendre(f"{marie} === 2 && {IMMOBILE} && {NOMS}.includes('Anne') && {NOMS}.includes('Noémie')")
        self.retenu("cousins", "2")
        self.assertTrue(n.evaluer("document.querySelector('#cousins').matches(':popover-open') && document.querySelector('#montrer-cousins').matches('.actif')"))
        n = self.ouvrir("?personne=1-I14")  # Jules : le choix suit, Noémie est sa cousine germaine
        n.attendre(f"{NOMS}.includes('Noémie') && {IMMOBILE}")
        n.evaluer(TOUCHER % "1-I15")  # la toucher la met au centre
        n.attendre(f"document.querySelector('.centrale b').textContent === 'Noémie' && {NOMS}.includes('Jules') && {IMMOBILE}")
        n.evaluer("history.back()")
        n.attendre(f"document.querySelector('.centrale b').textContent === 'Jules' && {IMMOBILE}")
        n.cliquer("#lier")
        n.attendre("!document.querySelector('#montrer-cousins').offsetHeight")

    def test_cousins_telephone(self):
        """Un bouton de plus : tous restent dans l'arbre et se touchent, même sur un petit téléphone."""
        n = self.ouvrir("?personne=1-I14&cousins=1", 360, 640)
        self.assertEqual(n.evaluer("""(() => { const a = document.querySelector('#arbre').getBoundingClientRect();
            return [...document.querySelectorAll('.commandes button')].filter((b) => b.offsetHeight).filter((b) => { const c = b.getBoundingClientRect(), x = c.left + c.width / 2, y = c.top + c.height / 2;
              return c.top < a.top || c.left < a.left || c.right > a.right || c.bottom > a.bottom || !b.contains(document.elementFromPoint(x, y)); }).map((b) => b.id); })()"""), [])
        n.toucher(*n.centre("#montrer-cousins"))
        n.attendre("document.querySelector('#cousins:popover-open')")
        n.attendre(n.ANIMATIONS_FINIES)
        self.assertTrue(n.evaluer("(() => { const c = document.querySelector('#cousins').getBoundingClientRect(); return c.left >= 0 && c.right <= 360 && c.top >= 0 && c.bottom <= 640; })()"))
        n.toucher(*n.centre("#cousins input[value='0']"))
        n.attendre(f"!{NOMS}.includes('Noémie') && !location.search.includes('cousins') && {IMMOBILE}")

    def test_deplacer_et_zoomer(self):
        n = self.ouvrir()
        place = "document.querySelector('#blocs').style.transform"
        avant = n.evaluer(place)
        n.glisser_doigt(120, 700, 260, 760)
        n.attendre(f"{place} !== '{avant}'")
        deplace = n.evaluer(place)
        self.assertEqual(n.evaluer("document.querySelector('.centrale b').textContent"), "Émile")  # un glissé ne choisit personne
        n.molette(400, 400, -300)
        n.attendre(f"{place} !== '{deplace}'")

    def test_elan(self):
        """Lâché en plein glissé, l'arbre continue puis s'arrête sans laisser un écran vide ; un appui l'arrête sans choisir personne."""
        n = self.ouvrir(largeur=390, hauteur=844)
        n.evaluer(f"window.vues = []; (function noter() {{ const v = {VUE}; if (v.join() !== vues.at(-1)?.join()) vues.push(v); requestAnimationFrame(noter); }})(); 0")
        immobile = "await (async () => { let n; do { n = vues.length; await new Promise((r) => setTimeout(r, 200)); } while (n !== vues.length); })()"
        n.glisser_doigt(100, 300, 220, 300, 120)
        n.evaluer(f"(async () => {{ {immobile}; }})()")
        xs = [v[0] for v in n.evaluer("vues")]
        self.assertGreater(xs[-1] - xs[0], 160)  # 120 px sous le doigt, le reste sur l'élan
        self.assertEqual(xs, sorted(xs))
        for x0, x1 in ((60, 200), (200, 60), (200, 60)):  # vers un coin sans carte : la course est raccourcie
            n.evaluer("document.querySelector('#recadrer').click()")  # sinon le doigt seul, d'un glissé à l'autre, sortirait de l'arbre
            n.evaluer(f"(async () => {{ {immobile}; }})()")
            n.glisser_doigt(x0, 300, x1, 300 + 2 * (x1 - x0), 60)
            n.evaluer(f"(async () => {{ {immobile}; }})()")
            n.attendre(f"{CARTES} > 0")  # posées juste après l'arrêt

        depart = n.evaluer("vues[0][0]")
        n.evaluer("document.querySelector('#recadrer').click()")  # comme au clavier : pas pris pour la fin du glissé
        n.attendre(f"Math.abs({VUE}[0] - {depart}) < 1")  # la hauteur dépend du panneau, rempli après le premier dessin
        n.evaluer(f"(async () => {{ {immobile}; }})()")
        avant = n.evaluer("vues.at(-1)[0]")
        n.evaluer(f"window.avant = {avant}; 0")
        n.evaluer("""(async () => { const a = document.querySelector('#arbre'); a.setPointerCapture = () => {};
            let instant = 0;  // un geste toutes les 16 ms, même si le nas est chargé : la vitesse en dépend
            const geste = (cible, type, x) => cible.dispatchEvent(Object.defineProperty(new PointerEvent(type, { bubbles: true, button: 0, pointerId: 1, pointerType: 'touch',
                clientX: x, clientY: 300 }), 'timeStamp', { value: instant += 16 }));
            geste(a, 'pointerdown', 100);
            for (let k = 1; k < 8; k++) { await new Promise(requestAnimationFrame); geste(a, 'pointermove', 100 + 15 * k); }
            geste(a, 'pointerup', 205);
            for (const fin = performance.now() + 3000; vues.at(-1)[0] < avant + 115 && performance.now() < fin;) await new Promise(requestAnimationFrame);
            const carte = document.querySelector('.personne[data-ref]:not(.centrale)');
            geste(carte, 'pointerdown', 200); window.arret = vues.at(-1)[0]; geste(carte, 'pointerup', 200);
            carte.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
            await new Promise((r) => setTimeout(r, 500)); })()""")
        self.assertGreater(n.evaluer("arret"), avant + 105)  # l'élan avait commencé
        self.assertLess(n.evaluer("vues.at(-1)[0] - arret"), 100)  # deux images déjà en route au plus ; sans l'appui, plus de 200 px
        self.assertEqual(n.evaluer("document.querySelector('.centrale b').textContent"), "Émile")

    def test_double_appui(self):
        """Deux appuis rapprochent autour du doigt, sans choisir la carte touchée ; maintenu, le second règle le zoom en glissant."""
        n = self.ouvrir(largeur=390, hauteur=844)
        x, y = n.centre(".personne[data-ref='1-I1']")
        sous = lambda v: ((x - self.cadre[0] - v[0]) / v[2], (y - self.cadre[1] - v[1]) / v[2])  # point de l'arbre sous le doigt
        self.cadre = n.evaluer("(() => { const b = document.querySelector('#arbre').getBoundingClientRect(); return [b.left, b.top]; })()")
        depart = n.evaluer(VUE)
        n.toucher_deux_fois(x, y)
        n.attendre(f"Math.abs({VUE}[2] - {min(2.5, 2 * depart[2])}) < 1e-3")
        pres = n.evaluer(VUE)
        for a, b in zip(sous(depart), sous(pres)):
            self.assertAlmostEqual(a, b, delta=1)
        n.toucher_deux_fois(x, y, -120)
        loin = n.evaluer(VUE)
        self.assertLess(loin[2], pres[2] * 0.6)
        n.toucher_deux_fois(x, y, 60)
        self.assertGreater(n.evaluer(VUE)[2], loin[2] * 1.3)
        n.evaluer("new Promise((r) => setTimeout(r, 400))")  # plus que le délai du double appui : aucun appui n'est resté en attente
        self.assertEqual(n.evaluer("[document.querySelector('.centrale b').textContent, new URLSearchParams(location.search).get('personne')]"), ["Émile", "1-I3"])

        avant = n.evaluer(VUE)[2]
        n.toucher_deux_fois(*n.centre("#zoom-moins"))  # deux appuis sur un bouton restent deux appuis
        n.attendre(f"Math.abs({VUE}[2] - {avant / 1.69}) < 1e-3")
        bouton = n.centre("#zoom-plus")
        n.glisser_doigt(100, 300, 220, 300, 100)
        n.toucher(*bouton)  # pendant l'élan, un bouton agit
        n.attendre(f"Math.abs({VUE}[2] - {avant / 1.3}) < 1e-3")

    def test_fiche_et_proches(self):
        n = self.ouvrir("?personne=1-I6&fiche=1")
        n.attendre("document.querySelector('.fiche')")
        n.cliquer("#centrale")
        n.attendre("document.querySelector('#message:popover-open')?.textContent.endsWith('est la personne centrale par défaut') && document.querySelector('#centrale').hidden")
        texte = n.evaluer("document.querySelector('.fiche').textContent")
        for attendu in ("12 janvier 1888", "Union avec Rose Blanc", "Union avec Marie Fabre", "Cultivateur", "deuxième ligne, suite", "État civil fictif, vue 12"):
            self.assertIn(attendu, texte)
        n.evaluer("[...document.querySelectorAll('.proche')].find((e) => e.textContent.includes('Lucien')).click()")
        n.attendre("document.querySelector('#identite h2').textContent === 'Lucien Morel' && document.querySelector('.fiche')")

    def test_recherche_et_theme(self):
        n = self.ouvrir()
        n.cliquer("#chercher")
        n.touches(*"BERTHE")
        n.attendre("document.querySelectorAll('#recherche li').length === 1")
        n.touches("\ue007")
        n.attendre("document.querySelector('.centrale b').textContent === 'Berthe'")
        avant = n.evaluer("document.documentElement.dataset.theme")
        n.cliquer("#theme")
        self.assertNotEqual(n.evaluer("document.documentElement.dataset.theme"), avant)
        n.cliquer("#theme")

    def test_telephone(self):
        n = self.ouvrir(largeur=390, hauteur=844)
        self.assertEqual(n.evaluer("[document.documentElement.scrollWidth, document.documentElement.scrollHeight]"), [390, 844])  # aucun défilement
        n.toucher(*n.centre("#voir-fiche"))
        n.attendre("document.querySelector('.fiche') && !document.querySelector('#fermer-fiche').hidden")
        n.toucher(*n.centre("#fermer-fiche"))
        n.attendre("!document.querySelector('.fiche')")
        n.toucher(*n.centre(".personne[data-ref='1-I2']"))
        n.attendre("document.querySelector('.centrale b').textContent === 'Jeanne'")

    # --- constellation ---
    def ouvrir_ciel(self, parametres="?personne=1-I3&autour=1-I3", largeur=1280, hauteur=860):
        n = self.onglet(largeur, hauteur)
        n.aller(self.adresse + "constellation" + parametres, attendre=f"{CIEL_PRET} && document.fonts.status === 'loaded'")
        self.addCleanup(lambda: self.assertEqual(n.erreurs(), []))
        return n

    @staticmethod
    def image(n):
        """Dessin affiché, une fois immobile."""
        return n.evaluer("""(async () => { const c = document.querySelector('#dessin'); let avant, image = c.toDataURL();
            do { avant = image; await new Promise((r) => setTimeout(r, 200)); image = c.toDataURL(); } while (image !== avant); return image; })()""")

    @staticmethod
    def bulle(n, ref):
        """Point de l'écran où se trouve une bulle des ascendants d'Émile, le même calcul que la page donnant sa place."""
        return n.evaluer("""(async () => { const { Vue, charger, lireCiel, Attraction, dimensionner, versEcran } = await import('/js/calculs.js');
            const cadre = document.querySelector('#ciel'), b = cadre.getBoundingClientRect(), poser = Vue.prototype.poser;
            Vue.prototype.poser = function (...place) { window.vueCiel = this; return poser.apply(this, place); };
            cadre.dispatchEvent(new WheelEvent('wheel', { deltaY: 0, cancelable: true }));  // sans effet : la vue se fait connaître
            const ciel = lireCiel(await charger('1-I3'), 'ascendants');
            dimensionner(ciel, { bulle: [6, 62], trait: [3, 23] });
            new Attraction(ciel).avancer(Infinity);
            const p = ciel.personnes[ciel.rang.get('REF')];
            const [x, y] = versEcran(vueCiel, p.x, p.y);
            return [Math.round(b.left + x), Math.round(b.top + y)]; })()""".replace("REF", ref))

    def test_constellation_stable(self):
        """Deux ouvertures, même dessin ; l'autre sens le change, revenir le rend à l'identique."""
        n = self.ouvrir_ciel("?personne=1-I3")
        depart = self.image(n)
        self.assertEqual(n.evaluer(COMPTE), "12 ascendants, 5 générations")
        self.assertEqual(self.image(self.ouvrir_ciel("?personne=1-I3")), depart)
        self.assertNotEqual(self.image(self.ouvrir_ciel("?personne=1-I3&a=1900")), depart)
        self.retenu("a", "1900")  # hors période : retirées ; l'onglet a fini d'envoyer sa session
        self.session(a="tout")
        n = self.ouvrir_ciel("?personne=1-I3")
        n.cliquer("[data-sens=descendants]")
        n.attendre(f"{COMPTE} === '1 descendant, 1 génération' && location.search.includes('sens=descendants') && {CIEL_PRET}")
        self.assertNotEqual(self.image(n), depart)
        n.cliquer("[data-sens=ascendants]")
        n.attendre(f"{COMPTE} === '12 ascendants, 5 générations' && {CIEL_PRET}")
        n.pointer(5, 5)
        self.assertEqual(self.image(n), depart)

    def test_constellation_choix(self):
        """Survol, choix d'une bulle sans changer le dessin, puis recentrage ; Précédent défait chaque étape."""
        n = self.ouvrir_ciel("?personne=1-I3")
        depart = self.image(n)
        n.pointer(*self.bulle(n, "1-I1"))
        n.attendre("document.querySelector('#qui b').textContent.includes('Henri')")   # survol
        self.assertNotEqual(self.image(n), depart)
        n.pointer(*self.bulle(n, "1-I1"), clic=True)
        n.attendre("location.search.includes('personne=1-I1') && location.search.includes('autour=1-I3') && !document.querySelector('#autour').hidden")
        self.assertEqual(n.evaluer(COMPTE), "12 ascendants, 5 générations")
        dessous = self.image(n)  # souris encore sur la bulle : le lien jusqu'au centre se voit déjà
        n.pointer(5, 5)
        self.assertEqual(self.image(n), dessous)
        n.evaluer("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))")
        self.assertNotEqual(self.image(n), dessous)
        n.pointer(*self.bulle(n, "1-I1"))  # la survoler suffit à montrer le même lien
        self.assertEqual(self.image(n), dessous)
        n.pointer(5, 5)
        n.cliquer("#qui")
        n.attendre("document.querySelector('#panneau').offsetWidth > 200 && document.querySelector('#phrase')?.textContent.includes('Morel')")
        n.evaluer("history.back()")
        n.attendre("!document.querySelector('#panneau').offsetWidth")
        self.assertEqual(n.evaluer("document.querySelector('#autour').textContent.trim()"), "Centrer sur Henri")
        n.cliquer("#autour")
        n.attendre(f"{COMPTE} === '8 ascendants, 4 générations' && document.querySelector('#autour').hidden && {CIEL_PRET}")
        n.evaluer("history.back()")
        n.attendre(f"{COMPTE} === '12 ascendants, 5 générations' && !document.querySelector('#autour').hidden && {CIEL_PRET}")
        n.evaluer("history.back()")
        n.attendre("document.querySelector('#qui b').textContent.includes('Émile') && document.querySelector('#autour').hidden")

    def test_constellation_valeurs(self):
        """De près, à la souris comme au doigt, la valeur qui colore s'écrit dans la bulle ; de loin, ou sans valeur, rien. Un nom long ne déplace pas le dessin."""
        guet = """void (() => { const p = CanvasRenderingContext2D.prototype, vrai = p.fillText; window.ecrits = [];
            p.fillText = function (texte, ...place) { window.ecrits.push(texte); return vrai.call(this, texte, ...place); }; })()"""
        self.session(coloration="duree")
        for largeur, hauteur in ((1280, 860), (390, 844)):
            n = self.ouvrir_ciel("?personne=1-I3", largeur, hauteur)
            n.evaluer(guet)
            x, y = self.bulle(n, "1-I1")
            n.molette(x, y, 500)
            self.image(n)
            n.evaluer("void (window.ecrits = [])")  # sans les images du zoom en cours
            n.molette(x, y, 20)
            self.image(n)
            self.assertTrue(n.evaluer("ecrits.length"))
            self.assertFalse(n.evaluer("ecrits.includes('75')"))
            if largeur > 400:
                n.molette(x, y, -1200)
            else:
                for _ in range(2):  # deux petits écarts : les doigts restent à l'écran, où que soit la bulle
                    n.pincer(*self.bulle(n, "1-I1"), 40, 160)
            n.attendre("ecrits.includes('75')")
            self.assertFalse(n.evaluer("ecrits.some((t) => /null|Inconnu/.test(t))"))
        n = self.ouvrir_ciel("?personne=1-I3")
        hauteur = "document.querySelector('#ciel').clientHeight"  # un nom long ne prend pas une ligne de plus : le dessin bougerait
        avant = n.evaluer(hauteur)
        n.evaluer("void (document.querySelector('#qui b').textContent = 'Prénom '.repeat(60))")
        self.assertEqual(n.evaluer(hauteur), avant)

    def test_constellation_personne_de_l_arbre(self):
        """La personne choisie dans l'arbre est au centre ; le sélecteur s'applique à la personne choisie dans le graphe ; sans descendant, on le dit."""
        n = self.ouvrir("?personne=1-I1")
        n.evaluer("document.querySelector('nav a[href*=constellation]').click()")
        n.attendre(f"location.pathname.endsWith('constellation') && {CIEL_PRET} && {COMPTE} === '8 ascendants, 4 générations'")
        n = self.ouvrir_ciel("?personne=1-I6&autour=1-I3")
        n.cliquer("[data-sens=descendants]")  # ceux d'Auguste, pas d'Émile
        n.attendre(f"{COMPTE} === '4 descendants, 3 générations' && !location.search.includes('autour') && {CIEL_PRET}")
        n = self.ouvrir_ciel("?personne=1-I4&sens=descendants")
        self.assertEqual(n.evaluer("[document.querySelector('#vide').hidden, document.querySelector('#vide').textContent]"), [False, "Aucun descendant connu pour Sophie Morel"])

    def test_lien_et_filtres(self):
        n = self.ouvrir_ciel("?personne=1-I1&autour=1-I3&fiche=1&lien=1-I4")
        n.attendre("document.querySelector('#phrase')?.textContent === 'Grand-père de Sophie Morel.'")
        avec = self.image(n)
        n.evaluer("[...document.querySelectorAll('.choix-lien button')].find((b) => b.textContent === 'Effacer').click()")
        n.attendre("!location.search.includes('lien')")
        self.assertEqual(self.image(n), avec)  # reste le lien au centre, le même : celui de Sophie passe par Émile
        n.evaluer("[...document.querySelectorAll('.choix-lien button')].at(0).click()")
        n.touches(*"JEANNE")
        n.attendre("document.querySelectorAll('#recherche li').length === 1")
        n.touches("\ue007")
        n.attendre("document.querySelector('#phrase')?.textContent === 'Conjoint de Jeanne Vasseur.'")
        self.assertIn("personne=1-I1", n.evaluer("location.search"))
        # hors période : retirés, sauf les deux personnes du lien ; Auguste et Marie, nés avant 1900, restent
        self.assertEqual(n.evaluer(COMPTE), "12 ascendants, 5 générations")
        n.evaluer("(() => { const a = document.querySelector('#filtre-a'); a.value = 1900; a.dispatchEvent(new Event('change')); })()")
        n.attendre(f"location.search.includes('a=1900') && {COMPTE} === '12 ascendants, 5 générations' && {CIEL_PRET}")
        n.evaluer("[...document.querySelectorAll('.choix-lien button')].find((b) => b.textContent === 'Effacer').click()")
        n.attendre(f"{COMPTE} === '11 ascendants, 5 générations' && {CIEL_PRET}")  # Jeanne, née en 1923 ; Henri est la personne choisie
        n.evaluer("history.back()")
        n.attendre(f"{COMPTE} === '12 ascendants, 5 générations' && document.querySelector('#phrase')?.textContent === 'Conjoint de Jeanne Vasseur.'")
        # l'autre écran garde personne, lien et filtres
        n.evaluer("document.querySelector('nav a').click()")
        n.attendre(f"document.querySelectorAll('.numero').length === 2 && {IMMOBILE} && document.querySelector('#phrase')")
        self.assertEqual(n.evaluer(PLACES), "Jeanne / Henri")
        n.cliquer("#lier")  # lien quitté : l'arbre d'Henri, avec les filtres
        n.attendre(f"document.querySelector('.centrale b')?.textContent === 'Henri' && !document.querySelector('.numero') && {IMMOBILE} && "
                   "document.querySelector('.personne[data-ref=\"1-I6\"]') && !document.querySelector('.personne[data-ref=\"1-I3\"]')")  # Émile, né après 1900, n'est plus là

    def test_constellation_gestes_du_doigt(self):
        """Comme dans l'arbre : élan, double appui sans choisir la bulle touchée, second appui maintenu ; un appui seul choisit toujours."""
        n = self.ouvrir_ciel("?personne=1-I3", 390, 844)
        self.bulle(n, "1-I3")  # la vue se fait connaître
        vue, qui = "[vueCiel.x, vueCiel.y, vueCiel.echelle]", "document.querySelector('#qui b').textContent"
        depart = n.evaluer(vue)
        n.glisser_doigt(200, 300, 200, 380, 80)
        self.image(n)
        self.assertGreater(n.evaluer(vue)[1] - depart[1], 110)  # 80 px sous le doigt, le reste sur l'élan
        n.evaluer("document.querySelector('#accueil').click()")
        self.image(n)

        personne = n.evaluer(qui)
        cadre = n.evaluer("(() => { const b = document.querySelector('#ciel').getBoundingClientRect(); return [b.left, b.top]; })()")
        avant = n.evaluer(vue)
        x, y = self.bulle(n, "1-I1")
        n.toucher_deux_fois(x, y)
        n.attendre(f"Math.abs({vue}[2] - {min(4, 2 * avant[2])}) < 1e-3")
        pres = n.evaluer(vue)
        for axe, doigt in enumerate((x, y)):  # le point sous le doigt n'a pas bougé
            self.assertAlmostEqual((doigt - cadre[axe] - avant[axe]) / avant[2], (doigt - cadre[axe] - pres[axe]) / pres[2], delta=1)
        n.toucher_deux_fois(x, y, -100)
        self.assertLess(n.evaluer(vue)[2], pres[2] * 0.7)
        n.evaluer("new Promise((r) => setTimeout(r, 400))")  # plus que le délai du double appui
        self.assertEqual(n.evaluer(qui), personne)
        n.toucher(*self.bulle(n, "1-I1"))
        n.attendre(f"location.search.includes('personne=1-I1') && {qui} !== '{personne}'")

    def test_constellation_filtre_sans_recadrer(self):
        """Une période ou une branche refait le dessin sans toucher à la vue, ni déplacer les branches ; Précédent non plus."""
        n = self.ouvrir_ciel("?personne=1-I3")
        x, y = self.bulle(n, "1-I1")
        n.evaluer("document.querySelector('#ciel').dispatchEvent(new WheelEvent('wheel', { deltaY: 0, cancelable: true }))")
        vue, depart = "[vueCiel.x, vueCiel.y, vueCiel.echelle, vueCiel.angle]", n.evaluer(COMPTE)
        avant = n.evaluer(vue)
        n.evaluer(self.CHAMP % ("#filtres [name=branche]", "1"))
        n.attendre(f"{COMPTE} !== '{depart}' && {CIEL_PRET}")
        self.assertEqual(n.evaluer(vue), avant)
        n.pointer(x, y)
        n.attendre("document.querySelector('#qui b').textContent.includes('Henri')")  # toujours sous la souris
        n.evaluer("history.back()")
        n.attendre(f"{COMPTE} === '{depart}' && {CIEL_PRET} && !document.querySelector('#ciel').classList.contains('calcul')")
        self.image(n)
        self.assertEqual(n.evaluer(vue), avant)
        n.glisser_doigt(*self.piste(n, "de"), *self.piste(n, "a"))
        n.attendre(f"{COMPTE} !== '{depart}' && {CIEL_PRET}")
        self.assertEqual(n.evaluer(vue), avant)

    def test_constellation_telephone(self):
        n = self.ouvrir_ciel("?personne=1-I3&autour=1-I3", 390, 844)
        self.assertEqual(n.evaluer("[document.documentElement.scrollWidth, document.documentElement.scrollHeight]"), [390, 844])
        self.assertEqual(n.evaluer("document.querySelector('[data-sens=ascendants]').getAttribute('aria-pressed')"), "true")
        depart = self.image(n)
        n.glisser_doigt(100, 300, 200, 400)
        deplace = self.image(n)
        self.assertNotEqual(deplace, depart)
        self.assertIn("personne=1-I3", n.evaluer("location.search"))
        n.pincer(200, 350, 60, 160)
        self.assertNotEqual(self.image(n), deplace)
        n.toucher(*n.centre("[data-sens=descendants]"))
        n.attendre(f"location.search.includes('sens=descendants') && {CIEL_PRET}")
        externes = n.evaluer("performance.getEntriesByType('resource').map((r) => r.name).filter((u) => !u.startsWith(location.origin))")
        self.assertEqual(externes, [])

    # --- carte et lieux ---
    def ouvrir_carte(self, parametres="?perimetre=tous&parcours=non", largeur=1280, hauteur=860):
        n = self.onglet(largeur, hauteur)
        n.aller(self.adresse + "carte" + parametres, attendre="document.querySelector('#carte').dataset.pret && document.querySelector('.maplibregl-canvas')")
        self.addCleanup(lambda: self.assertEqual(n.erreurs(), []))
        return n

    def test_carte(self):
        n = self.ouvrir_carte()
        titre = "document.querySelector('#liste h2').textContent"
        self.assertEqual(n.evaluer(titre), "Déplacements")
        self.assertIn("Privas → Lyon, 1919", n.evaluer("document.querySelector('#liste-contenu').textContent"))
        # la liste suit le geste, puis la période choisie ; Précédent la rétablit
        x, y = self.piste(n, "a")
        n.glisser_doigt(x, y, 0, y)
        n.attendre("!document.querySelector('#liste-contenu').textContent.includes('1919') && !location.search.includes('a=tout')")
        n.evaluer("history.back()")
        n.attendre("document.querySelector('#liste-contenu').textContent.includes('1919') && location.search.includes('a=tout')")
        # parcours d'une personne, puis sa fiche, puis Précédent
        n.evaluer("[...document.querySelectorAll('#liste-contenu button')].find((b) => b.textContent.includes('Auguste')).click()")
        n.attendre(f"{titre}.startsWith('Auguste')")
        self.assertIn("Attesté à Lyon", n.evaluer("document.querySelector('#liste-contenu').textContent"))
        n.evaluer("[...document.querySelectorAll('#liste-contenu button')].at(-1).click()")
        n.attendre("document.querySelector('.fiche') && !document.querySelector('#liste').offsetWidth")
        n.evaluer("history.go(-2)")
        n.attendre(f"{titre} === 'Déplacements' && document.querySelector('#liste').offsetWidth")
        externes = n.evaluer("performance.getEntriesByType('resource').map((r) => r.name).filter((u) => !u.startsWith(location.origin) && !u.startsWith('blob:'))")
        self.assertEqual(externes, [])

    # --- frise de la période ---
    PERIODE = "['de', 'a'].map((c) => new URLSearchParams(location.search).get(c))"
    CHAMP = "(() => { const c = document.querySelector('%s'); c.value = '%s'; c.dispatchEvent(new Event('change')); })()"

    def piste(self, n, partie):
        """Milieu d'une partie de la piste, à l'écran : poignée (.de, .a), plage."""
        return n.evaluer(f"(() => {{ const b = document.querySelector('.piste > .{partie}').getBoundingClientRect(); return [Math.round(b.left + b.width / 2), Math.round(b.top + b.height / 2)]; }})()")

    def test_frise_en_colonne(self):
        """Téléphone tenu droit : toute la hauteur à gauche, le plus ancien en haut ; les personnes hors période quittent la page."""
        n = self.ouvrir("?personne=1-I3", 390, 844)
        self.assertEqual(n.evaluer("[document.documentElement.scrollWidth, document.documentElement.scrollHeight]"), [390, 844])
        self.assertEqual(n.evaluer("""(() => { const [f, e, a] = ['#frise', '#ecran', '#arbre'].map((s) => document.querySelector(s).getBoundingClientRect());
            return [f.left, f.width, f.height === e.height, a.left >= f.right, document.querySelector('#filtre-de').offsetWidth]; })()"""), [0, 48, True, True, 0])
        n.cliquer("#tout-voir")
        n.attendre(f"{NOMS}.includes('Antoine') && {NOMS}.includes('Sophie') && {IMMOBILE}")
        # la fin, tirée vers le haut : Sophie (1976) puis Émile disparaissent sous le doigt ; un seul Précédent défait le geste
        entrees = n.evaluer("history.length")
        n.evaluer("(() => { window.apercus = []; document.querySelector('.piste').addEventListener('pointermove', () => requestAnimationFrame(() => apercus.push([getComputedStyle(document.querySelector('.personne[data-ref=\"1-I4\"]') ?? document.body).visibility, location.search]))); })()")
        x, y = self.piste(n, "a")
        n.glisser_doigt(x, y, x, y - 100)
        n.attendre(f"{self.PERIODE}[1] !== 'tout' && {IMMOBILE} && !document.querySelector('.personne[data-ref=\"1-I4\"]')")
        self.assertEqual(n.evaluer("history.length") - entrees, 1)
        self.assertIn(["hidden", "?personne=1-I3&de=tout&a=tout"], n.evaluer("apercus"))
        de, a = n.evaluer(self.PERIODE)
        self.assertEqual([de, a], ["tout", n.evaluer("document.querySelector('.piste > .a').textContent")])
        self.assertLess(int(a), 1976)
        self.assertIn("Émile", n.evaluer(NOMS))  # la personne centrale reste
        # la plage entière, vers le haut : la durée est gardée
        n.evaluer(self.CHAMP % ("#filtre-de", 1800))
        n.attendre(f"{self.PERIODE}[0] === '1800'")
        x, y = self.piste(n, "plage")
        n.glisser_doigt(x, y, x, y - 30)
        n.attendre(f"{self.PERIODE}[0] < 1800")
        apres = [int(v) for v in n.evaluer(self.PERIODE)]
        self.assertEqual(apres[1] - apres[0], int(a) - 1800)
        # la même sur les autres écrans
        for page, pret in (("constellation", CIEL_PRET), ("carte", "document.querySelector('#carte')?.dataset.pret"), ("statistiques", CARTES_PRETES)):
            n.evaluer(f"document.querySelector('nav a[href*={page}]').click()")
            n.attendre(f"location.pathname.endsWith('{page}') && {pret}")
            self.assertEqual(n.evaluer(f"[...{self.PERIODE}.map(Number), document.querySelector('#frise').offsetWidth, document.querySelector('#frise').offsetHeight === document.querySelector('#ecran').offsetHeight, document.documentElement.scrollWidth]"), [*apres, 48, True, 390])

    def test_frise_clavier_et_champs(self):
        n = self.ouvrir("?personne=1-I3")
        n.evaluer("document.querySelector('.piste > .de').focus()")
        entrees = n.evaluer("history.length")
        n.touches("\ue00e", "\ue014")  # Page précédente (haut) : 10 ans ; flèche droite : 1 an
        debut = n.evaluer("Number(document.querySelector('.piste > .de').ariaValueMin)")
        n.attendre(f"{self.PERIODE}[0] === '{debut + 11}'")
        self.assertEqual(n.evaluer("history.length") - entrees, 2)
        n.touches("\ue011")  # Début : plus de limite
        n.attendre(f"{self.PERIODE}[0] === 'tout'")
        n.evaluer(self.CHAMP % ("#filtre-de", 1900))
        n.evaluer(self.CHAMP % ("#filtre-a", 1850))  # bornes croisées : l'autre suit
        n.attendre(f"{self.PERIODE}.join() === '1850,1850' && {IMMOBILE} && {CARTES} < 6")
        n.cliquer("#filtrer")
        n.cliquer("#sans-filtre")
        n.attendre(f"{self.PERIODE}.join() === 'tout,tout' && {CARTES} > 6 && {IMMOBILE}")

    def test_frise_etendue(self):
        """Bouton de la barre : la période garde ce qui y tient ; au bout d'une barre réglée, elle limite ; l'étendue est retrouvée ailleurs."""
        n = self.ouvrir("?personne=1-I3&de=1850&a=tout")
        n.cliquer("#regler-frise")
        n.attendre("document.querySelector('#bornes').matches(':popover-open')")
        n.evaluer(self.CHAMP % ("[data-barre=a]", 1950))
        n.attendre(f"{self.PERIODE}.join() === '1850,1950'")
        n.evaluer(self.CHAMP % ("[data-barre=a]", 1850))
        n.evaluer(self.CHAMP % ("[data-barre=de]", 1800))
        n.attendre(f"{self.PERIODE}.join() === '1850,1850'")
        n.evaluer(self.CHAMP % ("[data-barre=a]", ""))
        n.evaluer(self.CHAMP % ("[data-barre=de]", 1900))  # rien de la période n'y tient : toute la barre
        n.attendre(f"{self.PERIODE}.join() === '1900,tout'")
        n.evaluer("document.querySelector('nav a[href*=statistiques]').click()")
        n.attendre(f"location.pathname.endsWith('statistiques') && {CARTES_PRETES}")
        self.assertEqual(n.evaluer("document.querySelector('.piste > .de').ariaValueMin"), "1900")
        self.assertEqual(self.session()["barre_de"], "1900")

    def test_frise_carte(self):
        n = self.ouvrir_carte("?perimetre=tous&parcours=non&de=1850&a=1920", 390, 844)
        self.assertEqual(n.evaluer("[document.documentElement.scrollWidth, document.documentElement.scrollHeight]"), [390, 844])
        x, y = self.piste(n, "plage")
        n.glisser_doigt(x, y, x, y + 20)
        n.attendre(f"{self.PERIODE}[0] > 1850")
        de, a = [int(v) for v in n.evaluer(self.PERIODE)]
        self.assertEqual(a - de, 70)

    def test_generations_ecartees(self):
        """Auguste (mort en 1961) et Jeanne (née en 1923) hors période : leurs parents restent, reliés par-dessus."""
        n = self.ouvrir("?personne=1-I4&de=1840&a=1860")  # Sophie ; Jules, né en 1850, et Noémie
        n.cliquer("#tout-voir")
        n.attendre(f"{NOMS}.includes('Jules') && {IMMOBILE}")
        noms = n.evaluer(NOMS)
        self.assertIn("Sophie", noms)
        self.assertFalse({"Émile", "Henri", "Auguste", "Marie"} & set(noms))
        n = self.ouvrir_ciel("?personne=1-I4&de=1840&a=1860")
        self.assertIn("ascendants", n.evaluer(COMPTE))

    def test_session(self):
        """Une adresse nue retrouve, sur un autre appareil, la personne et les réglages ; sans choix fait, la période part de 1850."""
        n = self.ouvrir_ciel("?personne=1-I6&sens=descendants&de=1900&a=tout")
        n.attendre(f"{COMPTE} === '4 descendants, 3 générations'")
        for _ in range(50):
            if self.session()["sens"] == "descendants":
                break
            time.sleep(0.1)
        n = self.ouvrir_ciel("")
        self.assertEqual(n.evaluer(f"[{COMPTE}, ...{self.PERIODE}, new URLSearchParams(location.search).get('personne')]"), ["4 descendants, 3 générations", "1900", "tout", "1-I6"])
        n.evaluer("document.querySelector('nav a').click()")  # aussitôt après un choix : l'écran suivant ne relit pas l'ancien
        n.attendre(f"document.querySelector('.centrale b')?.textContent === 'Auguste' && {IMMOBILE}")
        self.session(personne="9-I999")
        n = self.ouvrir("")  # personne disparue de la base : la personne centrale
        self.assertNotIn("personne", n.evaluer("location.search"))

    def test_charger_un_fichier(self):
        """« Charger » est cochée d'office ; la décocher annonce le retrait de la branche, sans toucher à l'arbre avant un rafraîchissement."""
        n = self.onglet(1280, 860)
        self.addCleanup(lambda: self.assertEqual(n.erreurs(), []))
        cases = "[...document.querySelectorAll('.fichier input[type=checkbox]')]"
        n.aller(self.adresse + "donnees", attendre=f"{cases}.length === 2")
        self.assertEqual(n.evaluer(f"{cases}.map((c) => [c.parentElement.textContent.trim(), c.checked])"), [["Charger", True]] * 2)
        self.assertEqual(n.evaluer("document.querySelectorAll('.fichier select').length"), 0)  # un fichier n'a pas de couleur
        jeton = "document.querySelector('.fichier .jeton').textContent"
        n.evaluer(f"{cases}[0].click()")
        n.attendre(f"{jeton} === 'retiré au prochain rafraîchissement' && !{cases}[0].checked")
        n.evaluer(f"{cases}[0].click()")
        n.attendre(f"{jeton} === 'inchangé' && {cases}[0].checked")

    # --- couleurs, tailles, rotation ---
    def choisir_couleur(self, n, variable):
        n.evaluer(f"(() => {{ const s = document.querySelector('select[aria-label^=Colorer]'); s.value = '{variable}'; s.onchange(); }})()")

    def retenu(self, cle, valeur):
        for _ in range(50):
            if self.session().get(cle) == valeur:
                return
            time.sleep(0.1)
        self.fail(f"{cle} : {self.session().get(cle)!r} au lieu de {valeur!r}")

    def test_couleurs(self):
        """La couleur dit la variable choisie, la même dans l'arbre et la constellation, et se retrouve à l'ouverture suivante."""
        n = self.ouvrir()
        teintes = "Object.fromEntries([...document.querySelectorAll('.personne[data-ref]')].map((e) => [e.dataset.ref, e.style.getPropertyValue('--teinte')]))"
        legende = "[...document.querySelectorAll('.legende li')].map((e) => e.textContent)"
        self.assertEqual(n.evaluer(legende), ["Morel", "Vasseur", "Fabre", "Lemoine", "Sophie", "Proches"])
        branches = n.evaluer(teintes)
        self.assertNotIn(branches["1-I4"], {t for ref, t in branches.items() if ref != "1-I4"} - {branches.get("1-I5")})  # une fille : une couleur, celle aussi de son mari
        self.assertEqual(branches["1-I6"], branches["1-I1"])  # le père et son père
        self.assertNotEqual(branches["1-I7"], branches["1-I1"])  # sa mère a la sienne
        self.choisir_couleur(n, "duree")
        self.assertEqual(n.evaluer("[document.querySelectorAll('.degrade i').length > 1, document.querySelectorAll('.puce.creuse').length]"), [True, 1])
        durees = n.evaluer(teintes)
        self.assertTrue(durees["1-I1"].startswith("rgb("), durees)
        self.assertTrue(n.evaluer("document.querySelector(\".personne[data-ref='1-I14']\").matches('.sans-valeur')"))
        self.retenu("coloration", "duree")
        self.choisir_couleur(n, "consanguinite")  # Henri seul a des parents apparentés
        n.attendre("document.querySelector('.degrade')?.innerText.includes('1,56') && document.querySelector('.legende').innerText.includes('Aucune connue')")
        self.assertEqual(n.evaluer("[...document.querySelectorAll('.personne[data-ref]:not(.sans-valeur, .centrale)')].map((e) => e.dataset.ref)"), ["1-I1"])
        self.choisir_couleur(n, "transmise")  # et ses descendants, Émile au centre et Sophie, chacun moitié moins
        n.attendre("document.querySelector('.degrade')?.innerText.includes('0,39')")
        self.assertEqual(n.evaluer("[...document.querySelectorAll('.personne[data-ref]:not(.sans-valeur, .centrale)')].map((e) => e.dataset.ref).sort()"), ["1-I1", "1-I4"])
        self.retenu("coloration", "transmise")
        self.choisir_couleur(n, "duree")
        self.retenu("coloration", "duree")
        n.cliquer("#theme")  # le gradient suit le fond
        n.attendre(f"document.documentElement.dataset.theme === 'sombre' && ({teintes})['1-I1'] !== ''")
        n.cliquer("#theme")
        n = self.ouvrir_ciel("?personne=1-I3")
        self.assertEqual(n.evaluer("document.querySelector('.entete-ciel select').value"), "duree")
        depart = self.image(n)
        self.choisir_couleur(n, "generation")
        self.assertNotEqual(self.image(n), depart)
        bornes = "(() => { const i = [...document.querySelectorAll('.legende .degrade i')].map((e) => e.textContent); return [i[0], i.at(-1)]; })()"
        self.assertEqual(n.evaluer(bornes), ["0", "5"])

    def test_arbre_valeurs(self):
        """De près, à la souris comme au doigt, le nombre qui colore s'écrit sous la carte ; de loin, sans valeur, ou pour une branche, rien."""
        ecrites = """Object.fromEntries([...document.querySelectorAll('.personne[data-ref] > .valeur')].filter((e) => e.offsetHeight)
            .map((e) => [e.parentElement.dataset.ref, e.textContent]))"""
        self.session(coloration="duree")
        for largeur, hauteur in ((1280, 860), (390, 844)):
            n = self.ouvrir("?personne=1-I3", largeur, hauteur)
            x, y = n.evaluer("(() => { const b = document.querySelector('.centrale').getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; })()")
            if largeur > 400:
                n.molette(x, y, -300)
            else:
                n.pincer(x, y, 60, 180)
            n.attendre(f"({ecrites})['1-I1'] === '75'")
            lues = n.evaluer(ecrites)
            self.assertFalse({"1-I3", "1-I14"} & set(lues), lues)  # Émile, vivant ; sans décès connu
            self.assertTrue(all(v.isdigit() for v in lues.values()), lues)
            if largeur > 400:
                self.choisir_couleur(n, "consanguinite")
                n.attendre(f"JSON.stringify({ecrites}) === '{{\"1-I1\":\"1,56\"}}'")
                self.choisir_couleur(n, "branche")
                n.attendre(f"JSON.stringify({ecrites}) === '{{}}'")
                self.choisir_couleur(n, "duree")
                n.attendre(f"({ecrites})['1-I1'] === '75'")
                n.molette(x, y, 900)
                n.attendre(f"document.querySelector('.personne') && JSON.stringify({ecrites}) === '{{}}'")

    def test_arbre_metier(self):
        """De près, le métier s'écrit sous les dates, et le couple garde une seule hauteur ; de loin, les cartes reprennent la leur."""
        metiers = """Object.fromEntries([...document.querySelectorAll('.personne > .metier')].filter((e) => e.offsetHeight && e.textContent)
            .map((e) => [e.parentElement.dataset.ref, e.textContent]))"""
        hauteurs = "['1-I1', '1-I2', '1-I3'].map((ref) => document.querySelector(`.personne[data-ref='${ref}']`).offsetHeight)"
        n = self.ouvrir("?personne=1-I3")
        x, y = n.evaluer("(() => { const b = document.querySelector('.centrale').getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; })()")
        n.molette(x, y, -200)
        n.attendre(f"({metiers})['1-I1'] === 'Instituteur'")
        self.assertEqual(n.evaluer(hauteurs), [76, 76, 62])  # Henri et Jeanne ; Émile, sans métier
        n.molette(x, y, 700)
        n.attendre(f"document.querySelector('.personne') && JSON.stringify({metiers}) === '{{}}'")
        self.assertEqual(n.evaluer(hauteurs), [62, 62, 62])

    def choisir_palette(self, n, palette, legende=".legende"):
        n.evaluer(f"document.querySelector('{legende} button').scrollIntoView({{ block: 'center' }})")
        n.cliquer(f"{legende} button")
        n.attendre("document.querySelector('.palettes:popover-open button')")
        n.cliquer(f".palettes:popover-open [data-palette={palette}]")
        n.attendre("!document.querySelector('.palettes:popover-open')")

    def test_palettes(self):
        """Toucher la légende propose des dégradés pour un nombre, des palettes pour des catégories ; le choix change le dessin et se retrouve ailleurs."""
        n = self.ouvrir()
        teinte = "document.querySelector(\".personne[data-ref='1-I1']\").style.getPropertyValue('--teinte')"
        choix = "[...document.querySelectorAll('.palettes button')].map((b) => b.textContent + (b.ariaPressed === 'true' ? ' *' : ''))"
        origine = n.evaluer(teinte)
        self.choisir_palette(n, "set1")
        self.assertNotEqual(n.evaluer(teinte), origine)
        self.assertEqual(n.evaluer(choix), ["D’origine *", "Jet", "Paired", "Set1"])
        self.retenu("palette", "set1")
        self.choisir_couleur(n, "duree")
        depart = n.evaluer(teinte)
        self.choisir_palette(n, "pubu")
        self.assertNotEqual(n.evaluer(teinte), depart)
        self.assertEqual(n.evaluer(choix), ["YlOrRd *", "Jet", "PuBu", "YlGn", "Oranges"])
        self.retenu("degrade", "pubu")
        n = self.ouvrir_ciel("?personne=1-I3", 390, 844)
        depart = self.image(n)
        self.choisir_palette(n, "jet")
        self.assertNotEqual(self.image(n), depart)
        n.cliquer(".legende button")
        self.assertTrue(n.evaluer("(() => { const r = document.querySelector('.palettes').getBoundingClientRect(); return r.left >= 0 && r.right <= 390 && r.top >= 0 && r.bottom <= 844 && r.height > 200; })()"))

    def test_statistiques_activites(self):
        """Toucher une aire liste les personnes de ce domaine et de cette période ; au clavier, toute la période ; la légende change les couleurs."""
        n = self.ouvrir_statistiques()
        carte = "[...document.querySelectorAll('.carte-n')].find((c) => c.querySelector('h2').textContent === 'Domaines d’activité')"
        n.evaluer(f"(() => {{ const c = {carte}; c.id = 'activites'; c.scrollIntoView(); }})()")
        nombre = "Number(document.querySelector('#activites .evolution button').ariaLabel.match(/(\\d+) \\p{L}+$/u)[1])"
        n.evaluer(f"window.compte = {nombre}; document.querySelector('#activites .evolution button').click()")
        n.attendre("document.querySelector('#liste h2').textContent === 'Profession connue' && document.querySelectorAll('.comptees > li').length === window.compte")
        n.cliquer("#activites .evolution button")
        n.attendre("document.querySelector('#sous-titre').textContent.includes('Domaine d’activité') && document.querySelector('.restrictions')")
        self.assertIn(n.evaluer("document.querySelector('#liste h2').textContent"), n.evaluer("[...document.querySelectorAll('#activites .legende li')].map((e) => e.textContent)"))
        depart = n.evaluer("document.querySelector('#activites .aire').getAttribute('fill')")
        self.choisir_palette(n, "paired", "#activites .legende")
        self.assertNotEqual(n.evaluer("document.querySelector('#activites .aire').getAttribute('fill')"), depart)

    def test_tailles(self):
        """Les réglettes changent le dessin et sont retenues ; « Tailles d'origine » les remet."""
        n = self.ouvrir_ciel("?personne=1-I3")
        depart = self.image(n)
        n.cliquer("[popovertarget=affichage]")
        n.evaluer("(() => { const c = document.querySelectorAll('#tailles input')[1]; c.value = 100; c.oninput(); })()")
        self.assertEqual(n.evaluer("document.querySelector('#tailles output').textContent"), "6 à 100")
        self.retenu("bulle_max", 100)
        n.evaluer("(() => { const c = document.querySelectorAll('#tailles input')[1]; c.value = 8; c.oninput(); document.querySelectorAll('#tailles input')[0].value = 40; document.querySelectorAll('#tailles input')[0].oninput(); })()")
        self.assertEqual(n.evaluer("document.querySelector('#tailles output').textContent"), "10 à 12")  # chacune s'arrête au bout de sa réglette
        self.assertNotEqual(self.image(n), depart)
        n.cliquer("#tailles-initiales")
        self.retenu("bulle_max", None)
        self.assertEqual(n.evaluer("document.querySelector('#tailles output').textContent"), "6 à 62")

    def test_rotation(self):
        """Deux doigts font tourner autour de leur milieu, clic droit à la souris ; la boussole redresse, au trait près ; l'angle est retenu."""
        n = self.ouvrir_ciel("?personne=1-I3")
        n.cliquer("#tout-voir")
        droit = self.image(n)
        n = self.ouvrir_ciel("?personne=1-I3", 390, 844)
        self.bulle(n, "1-I3")
        angle, cachee = "Math.round(vueCiel.angle * 180 / Math.PI)", "document.querySelector('#boussole').hidden"
        n.pincer(200, 400, 120, 200, tour=5)  # sous le seuil : zoom seul
        self.assertEqual(n.evaluer(f"[{angle}, {cachee}]"), [0, True])
        n.pincer(200, 400, 160, 160, tour=80)
        tourne = n.evaluer(angle)
        self.assertTrue(60 <= tourne <= 80, tourne)
        self.assertFalse(n.evaluer(cachee))
        self.retenu("rotation", tourne)
        n.toucher(*self.bulle(n, "1-I1"))  # la bulle est bien là où elle se dessine
        n.attendre("location.search.includes('personne=1-I1')")
        n = self.ouvrir_ciel("?personne=1-I3")
        self.bulle(n, "1-I3")
        self.assertEqual(n.evaluer(angle), tourne)
        n.cliquer("#boussole")
        n.attendre(f"{cachee} && {angle} === 0")
        self.retenu("rotation", None)
        n.cliquer("#tout-voir")
        self.assertEqual(self.image(n), droit)

    def test_carte_lieu(self):
        n = self.ouvrir_carte("?perimetre=tous&parcours=non&lieu=arras|62000|pas de calais|france")
        n.attendre("document.querySelector('#liste h2').textContent === 'Arras'")
        self.assertIn("Berthe", n.evaluer("document.querySelector('#liste-contenu').textContent"))
        n.cliquer("#fermer-liste")
        n.attendre("document.querySelector('#liste h2').textContent === 'Déplacements'")
        # un appui sur le cercle ouvre le même lieu : Arras est le plus au nord
        n.evaluer("new Promise((r) => setTimeout(r, 700))")  # fin du cadrage animé de la carte
        x, y = n.evaluer("""(() => { const c = document.querySelector('#migrations'), b = c.getBoundingClientRect(), f = c.width / b.width, d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
            const encre = getComputedStyle(document.documentElement).getPropertyValue('--texte').trim(), v = [1, 3, 5].map((k) => parseInt(encre.slice(k, k + 2), 16));
            const plein = (x, y) => { const i = (y * c.width + x) * 4; return v.every((a, k) => d[i + k] === a); };
            for (let y = 4; y < c.height - 4; y++) for (let x = 4; x < c.width - 4; x++) if ([[0, 0], [2, 0], [-2, 0], [0, 2], [0, 4]].every(([a, b]) => plein(x + a, y + b))) return [Math.round(b.left + x / f), Math.round(b.top + (y + 2) / f)]; })()""")
        n.pointer(x, y, clic=True)
        n.attendre("document.querySelector('#liste h2').textContent === 'Arras' && location.search.includes('lieu=arras')")

    def test_carte_telephone(self):
        n = self.ouvrir_carte("?parcours=non", 390, 844)
        self.assertEqual(n.evaluer("[document.documentElement.scrollWidth, document.documentElement.scrollHeight]"), [390, 844])
        n.toucher(*n.centre("[data-mode=points]"))
        n.attendre("location.search.includes('mode=points') && document.querySelectorAll('.faits button').length === 2")
        self.assertEqual(n.evaluer("document.querySelector('#liste').offsetWidth"), 0)

    def test_carte_naissances_et_deces(self):
        """La légende choisit ce que l'on voit, dessin et liste ; tailles et regroupement suivent les réglettes ; le tout est retenu."""
        n = self.ouvrir_carte("?perimetre=tous&parcours=non&mode=points")
        n.evaluer("new Promise((r) => setTimeout(r, 700))")  # fin du cadrage animé de la carte
        encre = """(() => { const c = document.querySelector('#migrations'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; return ['--domaine-1', '--domaine-2'].map((nom) => {
            const v = [1, 3, 5].map((k) => parseInt(getComputedStyle(document.documentElement).getPropertyValue(nom).trim().slice(k, k + 2), 16)); let n = 0;
            for (let i = 0; i < d.length; i += 4) if (v.every((x, k) => d[i + k] === x)) n += 1; return n; }); })()"""
        actifs = "[...document.querySelectorAll('.faits button')].map((b) => b.ariaPressed)"
        naissances, deces = n.evaluer(encre)
        self.assertTrue(naissances > 50 and deces > 20, (naissances, deces))
        n.cliquer("[data-fait=deces]")
        n.attendre(f"{actifs}.join() === 'true,false' && {encre}[1] === 0")
        self.assertGreater(n.evaluer(encre)[0], 50)
        self.retenu("faits", "naissance")
        n.cliquer("[data-fait=naissance]")  # le dernier montré : les deux reviennent
        n.attendre(f"{actifs}.join() === 'true,true' && {encre}[1] === {deces}")
        n.evaluer("(() => { const c = document.querySelectorAll('#tailles input')[1]; c.value = 100; c.dispatchEvent(new Event('input')); })()")
        n.attendre(f"{encre}[0] > {2 * naissances}")
        self.retenu("cercle_max", 100)

    def test_lieux(self):
        n = self.onglet(1280, 860)
        self.addCleanup(lambda: self.assertEqual(n.erreurs(), []))
        resume = "document.querySelector('#resume').textContent"
        choisir = "[...document.querySelectorAll('.lieu')].find((b) => b.textContent.startsWith('{}')).click()"
        n.aller(self.adresse + "lieux", attendre=f"{resume} === '2 à vérifier, 0 traité'")
        self.assertIn("position contraire au département", n.evaluer("document.querySelector('#lieux').textContent"))
        # Privas-le-Vieux : la proposition vient d'une commune de même code postal
        n.evaluer(choisir.format("Privas-le-Vieux"))
        n.attendre("!document.querySelector('#accepter').hidden && document.querySelectorAll('.repere').length === 2")
        n.cliquer("#accepter")
        n.attendre(f"{resume} === '1 à vérifier, 1 traité'")
        # Aubenas : aucune proposition, placé près d'une commune cherchée par son nom
        n.evaluer(choisir.format("Aubenas"))
        n.cliquer("#trouver")
        n.touches(*"tournon")
        n.attendre("document.querySelector('#trouves button')")
        n.evaluer("document.querySelector('#trouves button').click()")
        n.cliquer("#enregistrer")
        n.attendre(f"{resume} === '0 à vérifier, 2 traités'")
        # les corrections se retirent
        n.cliquer("[data-corriges='1']")
        for reste in (1, 0):
            n.evaluer("document.querySelector('.lieu').click()")
            n.cliquer("#annuler")
            n.attendre(f"{resume} === '{2 - reste} à vérifier, {reste} traité'")


    # --- statistiques ---
    def ouvrir_statistiques(self, parametres="?personne=1-I4", largeur=1280, hauteur=860):
        n = self.onglet(largeur, hauteur)
        n.aller(self.adresse + "statistiques" + parametres, attendre=CARTES_PRETES)
        self.addCleanup(lambda: self.assertEqual(n.erreurs(), []))
        return n

    def test_statistiques(self):
        """Chaque nombre écrit dans une carte ouvre une liste de cette longueur : une ligne de chaque répartition, et les nombres de la phrase."""
        n = self.ouvrir_statistiques()
        for carte in range(n.evaluer("document.querySelectorAll('.carte-n').length")):
            for cible in ("ul .ligne-n", ".tete .nombre:last-of-type"):
                with self.subTest(carte=carte, cible=cible):
                    ici = f"document.querySelectorAll('.carte-n')[{carte}].querySelector('{cible}')"
                    if not n.evaluer(f"Boolean({ici})"):  # un graphe, ou aucune valeur dans cette lignée
                        if n.evaluer(f"Boolean(document.querySelectorAll('.carte-n')[{carte}].querySelector('.evolution'))"):
                            continue
                        self.assertIn("Aucune donnée", n.evaluer(f"document.querySelectorAll('.carte-n')[{carte}].textContent"))
                        continue
                    n.evaluer(f"document.querySelector('#fermer-liste').click(); window.compte = Number(({ici}.querySelector('.total') ?? {ici}).textContent); {ici}.click()")
                    n.attendre("!document.querySelector('#liste').hidden && document.querySelectorAll('.comptees > li').length === window.compte")
                    self.assertTrue(n.evaluer("document.querySelector('#sous-titre').textContent.startsWith(String(window.compte))"))

    def test_statistiques_explication(self):
        """Aucune explication dans les cartes : elle s'ouvre sous le logo, entière dans l'écran, et se ferme en touchant ailleurs ; un logo sans explication n'est pas un bouton."""
        for largeur, hauteur in ((1280, 860), (390, 844)):
            with self.subTest(largeur=largeur):
                n = self.ouvrir_statistiques("?personne=1-I6", largeur, hauteur)
                self.assertEqual(n.evaluer("[...document.querySelectorAll('.carte-n:not(:has(button.pastille)) h2')].map((h) => h.textContent)"), ["Lieux de naissance et de décès", "Prénoms", "Noms de famille"])
                self.assertNotIn("de 10 ans en 10 ans", n.evaluer("document.querySelector('#cartes').innerText"))
                n.cliquer("button.pastille")
                n.attendre("document.querySelector('.explication:popover-open')")
                texte, boite = n.evaluer("(() => { const e = document.querySelector('.explication:popover-open'), r = e.getBoundingClientRect(); return [e.innerText, [r.left, r.top, innerWidth - r.right, innerHeight - r.bottom]]; })()")
                self.assertTrue(texte.startswith("Âge") and "de 10 ans en 10 ans" in texte, texte)
                self.assertGreaterEqual(min(boite), 0)
                n.cliquer("#qui")
                n.attendre("!document.querySelector('.explication:popover-open')")

    def test_statistiques_evolution(self):
        """Quatre graphes, dont deux à plusieurs vues ; toucher une période ouvre la liste de ce qu'elle compte."""
        n = self.ouvrir_statistiques("?personne=1-I6")  # Auguste : un enfant mort à un jour
        self.assertEqual(n.evaluer("[...document.querySelectorAll('.carte-n:has(.evolution) h2')].map((h) => h.textContent)"),
                         ["Âge", "Nombre d’enfants", "Mortalité avant 5 ans", "Domaines d’activité"])
        self.assertEqual(n.evaluer("[...document.querySelectorAll('.carte-n:has(.evolution) .vues button')].map((b) => b.textContent)"), ["Au décès", "Au premier mariage", "Par couple", "Fratrie", "Fratrie > 5 ans"])
        for graphe, vue in ((0, 0), (0, 1), (1, 0), (2, 2), (2, 3), (2, 4), (3, 0)):
            with self.subTest(graphe=graphe, vue=vue):
                n.evaluer(f"document.querySelectorAll('.carte-n:has(.evolution) .vues button')[{vue}].click()")
                ici = f"document.querySelectorAll('.evolution')[{graphe}].querySelector('button')"
                n.evaluer(f"document.querySelector('#fermer-liste').click(); window.compte = Number({ici}.ariaLabel.match(/(\\d+) \\p{{L}}+$/u)[1]); {ici}.click()")
                n.attendre("!document.querySelector('#liste').hidden && document.querySelector('.restrictions') && document.querySelectorAll('.comptees > li').length === window.compte")

    def test_statistiques_lieux(self):
        """Deux menus : le lieu, puis le regroupement, gardé d'un lieu à l'autre ; la distance n'existe que pour le décès."""
        n = self.ouvrir_statistiques("?personne=1-I4&population=base")
        menus, communs = "[...document.querySelectorAll('.menus:has([aria-label=Lieu]) select')]", ["Communes", "Départements", "Par période"]
        etat = f"[{menus}.map((m) => m.value), [...{menus}[1].options].map((o) => o.value), Number(document.querySelector('.carte-n:has([aria-label=Lieu]) .tete .nombre').textContent)]"

        def attendre(lieu, regroupement, mesure, compteur="differents"):
            with urllib.request.urlopen(f"{self.adresse}api/statistiques?mesure={mesure}&sens=base") as reponse:
                premier = json.load(reponse)["mesures"][mesure][compteur]
            attendu = [[f"Lieu de {lieu}", regroupement], communs + ["Distance"] * (lieu == "décès"), premier]
            n.attendre(f"JSON.stringify({etat}) === {json.dumps(json.dumps(attendu, ensure_ascii=False, separators=(',', ':')), ensure_ascii=False)}")

        def choisir(menu, valeur):
            n.evaluer(f"(() => {{ const m = {menus}[{menu}]; m.value = '{valeur}'; m.dispatchEvent(new Event('change', {{ bubbles: true }})); }})()")

        attendre("naissance", "Communes", "communes_naissance")
        for menu, valeur, attendu in ((1, "Départements", ("naissance", "Départements", "departements_naissance")), (0, "Lieu de décès", ("décès", "Départements", "departements_deces")),
                                      (1, "Distance", ("décès", "Distance", "distances", "connus")), (0, "Lieu de naissance", ("naissance", "Communes", "communes_naissance"))):
            choisir(menu, valeur)
            attendre(*attendu)

    def test_statistiques_prenoms(self):
        """Le sexe choisi dans la carte vaut pour tous ses nombres et ses listes, sans toucher aux autres cartes ; celui des filtres l'emporte."""
        n = self.ouvrir_statistiques("?personne=1-I4&population=base")
        ici = "document.querySelector('.carte-n:has([aria-label=Sexe])')"
        connus, resume = f"Number({ici}.querySelectorAll('.tete .nombre')[1].textContent)", "document.querySelector('#resume').textContent"

        def compter(sexe):
            with urllib.request.urlopen(f"{self.adresse}api/statistiques?mesure=prenoms&sens=base{sexe}") as reponse:
                return json.load(reponse)["mesures"]["prenoms"]["connus"]

        tous, femmes, avant = compter(""), compter("&sexe=F"), n.evaluer(resume)
        self.assertEqual((n.evaluer(connus), tous > femmes > 0), (tous, True))
        n.evaluer(f"performance.clearResourceTimings(); (() => {{ const m = {ici}.querySelector('[aria-label=Sexe]'); m.value = 'F'; m.dispatchEvent(new Event('change', {{ bubbles: true }})); }})()")
        n.attendre(f"{CARTES_PRETES} && {connus} === {femmes}")
        self.assertEqual(n.evaluer(f"[{resume}, performance.getEntriesByType('resource').filter((r) => r.name.includes('/api/statistiques')).length]"), [avant, 1])
        for cible, compte in ((".tete .nombre:nth-of-type(2)", femmes), (".ligne-n", f"Number({ici}.querySelector('.ligne-n .total').textContent)")):
            n.evaluer(f"{ici}.querySelector('{cible}').click()")
            n.attendre(f"!document.querySelector('#liste').hidden && parseInt(document.querySelector('#sous-titre').textContent) === {compte} && document.querySelector('#sous-titre').textContent.includes('femmes')")
            n.evaluer("document.querySelector('#fermer-liste').click()")
            n.attendre("document.querySelector('#liste').hidden")
        n.evaluer(f"{ici}.querySelector('.tete .nombre:nth-of-type(2)').click()")
        n.attendre("!document.querySelector('#liste').hidden")
        n.evaluer("(() => { const s = document.querySelector('#filtres [name=sexe]'); s.value = 'M'; s.dispatchEvent(new Event('change')); })()")
        n.attendre(f"{CARTES_PRETES} && {connus} === {compter('&sexe=M')} && parseInt(document.querySelector('#sous-titre').textContent) === {compter('&sexe=M')}")

    def test_statistiques_lignee(self):
        """Une personne et sa lignée, ou toute la base ; ouvrir une fiche ne change pas les nombres, un bouton le fait ; la carte montre les mêmes personnes."""
        self.session(sens="descendants")  # celui de la constellation, sans effet ici
        n = self.ouvrir_statistiques()
        nom, resume = "document.querySelector('#qui').textContent", "document.querySelector('#resume').textContent"
        self.assertEqual(n.evaluer(f"[{nom}, {resume}.split('.')[0]]"), ["Sophie Morel", "14 personnes"])
        vers_la_carte = "[...document.querySelectorAll('.suite a')].find((a) => a.textContent === 'Voir sur la carte').getAttribute('href')"
        n.cliquer("[data-population=base]")
        n.attendre(f"{nom} === 'Toute la base' && parseInt({resume}) > 20 && {CARTES_PRETES} && !document.querySelector('#effectifs, .piste > .naissance')")
        self.assertIn("perimetre=tous", n.evaluer(vers_la_carte))
        self.retenu("population", "base")
        n.evaluer("history.back()")
        n.attendre(f"{resume}.startsWith('14 personnes') && {CARTES_PRETES}")
        carte = n.evaluer(vers_la_carte)
        n.cliquer(".carte-n .nombre")
        n.attendre("document.querySelector('.comptees li')")
        n.evaluer("[...document.querySelectorAll('.comptees button')].find((b) => b.textContent.includes('Henri')).click()")
        n.attendre("document.querySelector('#centrer').offsetWidth && document.querySelector('#centrer').textContent === 'Statistiques de Henri'")
        self.assertEqual(n.evaluer(nom), "Sophie Morel")
        n.cliquer("#centrer")
        n.attendre(f"{nom} === 'Henri Louis Morel' && {CARTES_PRETES} && !{resume}.startsWith('13 ')")
        n = self.ouvrir_carte(carte.removeprefix("/carte"))
        self.assertTrue(n.evaluer("document.querySelector('[name=perimetre][value=lignee]').checked"))
        self.assertEqual(n.evaluer("new URLSearchParams(location.search).get('autour')"), "1-I4")

    def test_statistiques_effectifs(self):
        """Nombres d'ascendants et de descendants : tous ceux connus, avec leur liste ; puis ceux que gardent les filtres, avec la leur."""
        n = self.ouvrir_statistiques("?personne=1-I1")
        effectifs = "document.querySelector('#effectifs').innerText.replace(/\\s+/g, ' ')"
        self.assertEqual(n.evaluer(effectifs), "8 ascendants 2 descendants")
        n.cliquer("#filtrer")
        n.evaluer("(() => { const s = document.querySelector('#filtres [name=sexe]'); s.value = 'F'; s.dispatchEvent(new Event('change')); })()")
        n.attendre(f"location.search.includes('sexe=F') && {CARTES_PRETES} && {effectifs}.startsWith('8 ascendants dont ')")
        retenus = int(n.evaluer("document.querySelector('#effectifs small button').textContent"))
        self.assertTrue(0 < retenus < 8, retenus)
        for bouton, titre, longueur in (("[data-moitie=ascendants]", "Ascendants", 8), ("#effectifs small button", "Ascendants", retenus), ("[data-moitie=descendants]", "Descendants", 2)):
            with self.subTest(bouton=bouton):
                n.evaluer(f"document.querySelector('{bouton}').click()")
                n.attendre(f"document.querySelector('#liste h2').textContent === '{titre}' && document.querySelectorAll('.comptees > li').length === {longueur}")
        n.evaluer("document.querySelector('.colonnes button').click()")  # resserrée à une période, elle reste celle de tous les descendants
        n.attendre("document.querySelector('.restrictions') && document.querySelectorAll('.comptees > li').length === 1")

    REPERE = "(() => { const p = document.querySelector('.piste').getBoundingClientRect(), r = document.querySelector('.piste > .naissance')?.getBoundingClientRect(); return r && [(r.left + r.width / 2 - p.left - 20) / (p.width - 40), r.top >= p.top && r.bottom <= p.bottom]; })()"

    def test_statistiques_naissance_dans_la_frise(self):
        """Un trait à la naissance de la personne, dans la piste ; aucun si elle est inconnue ou hors de la barre."""
        n = self.ouvrir_statistiques("?personne=1-I1")  # Henri, 1919
        bornes = "[...['min', 'max'].map((b) => Number(document.querySelector('.piste .de').getAttribute(`aria-value${b}`)))]"
        (debut, fin), (part, dedans) = n.evaluer(bornes), n.evaluer(self.REPERE)
        self.assertAlmostEqual(part, (1919 - debut) / (fin - debut), delta=0.01)
        self.assertTrue(dedans)
        self.assertEqual(n.evaluer("document.querySelector('.piste > .naissance').ariaLabel"), "Naissance de Henri, 1919")
        x, y = self.piste(n, "naissance")  # il ne prend pas la place d'une poignée : glisser à cet endroit déplace toujours la période
        self.assertFalse(n.evaluer(f"document.elementFromPoint({x}, {y}).matches('.naissance')"))
        n.cliquer("#regler-frise")
        n.evaluer(self.CHAMP % ("[data-barre=de]", 1950))
        n.attendre(f"!document.querySelector('.piste > .naissance') && {CARTES_PRETES}")
        self.session(barre_de="tout", barre_a="tout")
        n = self.ouvrir_statistiques("?personne=1-I12")  # Antoine, sans date
        self.assertEqual(n.evaluer("[document.querySelector('#qui').textContent, document.querySelector('.piste > .naissance') === null]"), ["Antoine Morel", True])

    def test_statistiques_liste_et_fiche(self):
        n = self.ouvrir_statistiques("?personne=1-I4&liste=mesure%3Dnoms%26cle%3Dmorel")
        n.attendre("document.querySelector('#liste h2').textContent === 'Morel' && document.querySelector('.colonnes button')")
        total = n.evaluer("document.querySelectorAll('.comptees > li').length")
        n.evaluer("document.querySelector('.colonnes button').click()")
        n.attendre(f"document.querySelector('.restrictions') && document.querySelectorAll('.comptees > li').length < {total}")
        n.cliquer(".restrictions button")
        n.attendre(f"!document.querySelector('.restrictions') && document.querySelectorAll('.comptees > li').length === {total}")
        n.evaluer("[...document.querySelectorAll('.comptees button')].find((b) => b.textContent.includes('Jules')).click()")
        n.attendre("document.querySelector('.fiche') && document.querySelector('#identite h2').textContent === 'Jules Morel' && !document.querySelector('#liste').offsetWidth")
        n.evaluer("history.back()")
        n.attendre(f"document.querySelector('#liste').offsetWidth > 200 && document.querySelectorAll('.comptees > li').length === {total}")

    def test_statistiques_filtres(self):
        n = self.ouvrir_statistiques()
        effectif = "Number(document.querySelector('.carte-n .nombre:last-of-type').textContent)"
        tous = n.evaluer(effectif)
        n.evaluer("(() => { const s = document.querySelector('#filtres [name=sexe]'); s.value = 'F'; s.dispatchEvent(new Event('change')); })()")
        n.attendre(f"location.search.includes('sexe=F') && {CARTES_PRETES} && {effectif} < {tous} && document.querySelector('.menus [aria-label=Sexe]').disabled && document.querySelector('.menus [aria-label=Sexe]').value === 'F'")
        externes = n.evaluer("performance.getEntriesByType('resource').map((r) => r.name).filter((u) => !u.startsWith(location.origin))")
        self.assertEqual(externes, [])

    def test_statistiques_par_fichier(self):
        """Un fichier en a moins que toute la base, le bouton le signale, et la carte ouverte d'ici garde ce choix."""
        personnes = "Number(document.querySelector('#resume').textContent.match(/^[\\d\\s]+/)[0].replace(/\\s/g, ''))"
        n = self.ouvrir_statistiques("?personne=1-I4&population=base")
        tous = n.evaluer(personnes)
        n.evaluer("(() => { const s = document.querySelector('#filtres [name=branche]'); s.value = '2'; s.dispatchEvent(new Event('change')); })()")
        n.attendre(f"location.search.includes('branche=2') && {CARTES_PRETES} && {personnes} < {tous} && document.querySelector('#filtrer').matches('.actif')")
        self.assertIn("branche=2", n.evaluer("[...document.querySelectorAll('#cartes a')].find((a) => a.textContent === 'Voir sur la carte').href"))
        n.evaluer("document.querySelector('#sans-filtre').click()")
        n.attendre(f"!location.search.includes('branche') && {CARTES_PRETES} && {personnes} === {tous}")

    def test_statistiques_telephone(self):
        n = self.ouvrir_statistiques("?personne=1-I4", 390, 844)
        self.assertEqual(n.evaluer("[document.documentElement.scrollWidth, document.documentElement.scrollHeight]"), [390, 844])
        self.assertTrue(n.evaluer("(() => { const c = document.querySelector('#colonne'); return c.scrollWidth <= c.clientWidth && c.scrollHeight > 2 * c.clientHeight; })()"))
        self.assertEqual(n.evaluer("""(() => { const p = document.querySelector('.verticale .piste').getBoundingClientRect(), r = document.querySelector('.piste > .naissance').getBoundingClientRect();
            return [r.left >= p.left && r.right <= p.right && r.top > p.top && r.bottom < p.bottom, r.height, document.querySelector('#effectifs').scrollWidth <= document.querySelector('#effectifs').clientWidth]; })()"""), [True, 3, True])
        n.evaluer("document.querySelector('.carte-n .ligne-n').scrollIntoView({ block: 'center' })")
        n.toucher(*n.centre(".carte-n .ligne-n"))
        n.attendre("document.querySelector('.comptees li')")
        n.attendre(n.ANIMATIONS_FINIES)  # le volet monte du bas
        self.assertTrue(n.evaluer("document.querySelector('#liste').getBoundingClientRect().bottom <= 844"))
        n.toucher(*n.centre("#fermer-liste"))
        n.attendre("document.querySelector('#liste').hidden")

    def test_regroupements(self):
        """Une proposition regroupée, retirée, puis gardée séparée."""
        n = self.onglet(1280, 860)
        self.addCleanup(lambda: self.assertEqual(n.erreurs(), []))
        etat, bouton = "document.querySelector('#etat').textContent", "[...document.querySelectorAll('.ecriture button')].find((b) => b.textContent === '{}').click()"
        n.aller(self.adresse + "regroupements?domaine=metiers", attendre=f"{etat} === '1 à décider'")
        self.assertIn("Cultivatrice (1) avec Cultivateur (1)", n.evaluer("document.querySelector('.ecriture').textContent"))
        for choix, attendu in (("Regrouper", "comptée avec Cultivateur"), ("Séparer", "gardée séparée")):
            n.evaluer(bouton.format(choix))
            n.attendre(f"{etat} === '0 à décider'")
            n.cliquer("[data-decides='1']")
            n.attendre(f"document.querySelector('.ecriture')?.textContent.includes('{attendu}')")
            n.evaluer(bouton.format("Retirer"))
            n.attendre(f"{etat} === '1 à décider'")
            n.cliquer("[data-decides='0']")

    # --- mouvement ---
    def test_onde(self):
        """Une onde par appui, retirée ensuite ; elle ne change pas l'icône du thème."""
        n = self.ouvrir()
        icones = "[...document.querySelectorAll('#theme .icone')].filter((e) => getComputedStyle(e).display !== 'none').length"
        appui = "(type) => document.querySelector('#theme').dispatchEvent(new PointerEvent(type, { bubbles: true, button: 0, clientX: 5, clientY: 5 }))"
        self.assertEqual(n.evaluer(f"(({appui})('pointerdown'), [document.querySelectorAll('#theme .onde').length, {icones}])"), [1, 1])
        n.evaluer(f"({appui})('pointerup')")
        n.attendre("!document.querySelector('.onde')")
        n.evaluer("document.querySelector('.centrale').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }))")
        self.assertEqual(n.evaluer("document.querySelectorAll('.onde').length"), 0)  # pas sur les cartes de l'arbre

    def test_replis(self):
        """Sources d'un événement : ouvertes, refermées, puis inversées en plein mouvement."""
        n = self.ouvrir("?personne=1-I6&fiche=1")
        n.attendre("document.querySelector('.fiche details')")
        n.evaluer("window.d = document.querySelector('.fiche details'); window.appuyer = () => d.firstChild.click(); window.ferme = d.offsetHeight; 0")
        etat = "[d.open, d.offsetHeight > ferme, d.getAnimations().length]"
        for attendu in ([True, True, 0], [False, False, 0]):
            n.evaluer("appuyer()")
            n.attendre(n.ANIMATIONS_FINIES)
            self.assertEqual(n.evaluer(etat), attendu)
        # ouverture inversée à mi-course : la hauteur repart d'où elle est, puis se referme
        sauts = n.evaluer("""(async () => { appuyer(); d.getAnimations()[0].currentTime = 60; const avant = d.offsetHeight; appuyer(); const apres = d.offsetHeight;
            await d.getAnimations()[0].finished; await new Promise(requestAnimationFrame); return [Math.abs(apres - avant), avant > ferme]; })()""")
        self.assertLessEqual(sauts[0], 1)
        self.assertTrue(sauts[1])
        self.assertEqual(n.evaluer(etat), [False, False, 0])

    def test_volet_telephone(self):
        """La fiche descend avant de se fermer ; deux appuis ne la font descendre qu'une fois ; elle se rouvre en place."""
        n = self.ouvrir(largeur=390, hauteur=844)
        n.toucher(*n.centre("#voir-fiche"))
        n.attendre(f"document.querySelector('#panneau').matches('.ouvert') && {n.ANIMATIONS_FINIES}")
        haut = "document.querySelector('#panneau').getBoundingClientRect().top"
        pose = n.evaluer(haut)
        self.assertEqual(n.evaluer("""(() => { const b = document.querySelector('#fermer-fiche'); b.click(); b.click();
            return [document.querySelector('#panneau').getAnimations().filter((a) => a.id === 'sortie').length, !!document.querySelector('.fiche')]; })()"""), [1, True])
        n.attendre("!document.querySelector('.fiche') && !document.querySelector('#panneau').getAnimations().length")
        self.assertNotIn("fiche", n.evaluer("location.search"))
        n.toucher(*n.centre("#voir-fiche"))
        n.attendre(f"document.querySelector('.fiche') && {n.ANIMATIONS_FINIES}")
        self.assertEqual(n.evaluer(haut), pose)

    def test_arbre_departs(self):
        """Deux choix rapprochés : aucune carte ni aucun lien partant ne reste."""
        n = self.ouvrir()
        n.evaluer("document.querySelector('.personne[data-ref=\"1-I1\"]').click()")
        n.attendre("document.querySelector('.centrale b').textContent === 'Henri'")
        n.evaluer("document.querySelector('.personne[data-ref=\"1-I6\"]').click()")
        n.attendre(f"document.querySelector('.centrale b').textContent === 'Auguste' && {IMMOBILE} && !document.querySelector('.partante')")
        refs = n.evaluer("[...document.querySelectorAll('.personne:not(.inconnue)')].map((e) => e.dataset.ref)")
        self.assertTrue(all(refs))
        n.evaluer("document.querySelector('#recadrer').click()")
        self.assertEqual(n.evaluer("document.querySelectorAll('.partante').length"), 0)

    def test_balayage(self):
        """Statistiques → Carte en gardant la branche ; sous le seuil ou à l'extrémité, retour en place ; l'arbre garde ses gestes."""
        place = "[...document.querySelector('#ecran').children].map((e) => e.style.transform + e.getAnimations().length).every((v) => v === '0')"
        n = self.ouvrir_statistiques("?branche=1", 390, 844)
        for x1, duree in ((250, 1500), (60, 250)):  # trop court et lent ; vers la gauche, rien après Statistiques
            n.glisser_doigt(200, 400, x1, 402, duree)
            n.attendre(place)
            self.assertIn("statistiques", n.evaluer("location.pathname"))
            self.assertTrue(n.evaluer("document.querySelector('#liste').hidden"))  # le doigt n'a rien choisi
        n.glisser_doigt(80, 400, 330, 405)
        n.attendre("location.pathname.endsWith('carte') && document.querySelector('#carte')?.dataset.pret && !document.documentElement.dataset.entree")
        self.assertIn("branche=1", n.evaluer("location.search"))
        n = self.ouvrir(largeur=390, hauteur=844)
        n.glisser_doigt(330, 200, 60, 205)
        self.assertEqual(n.evaluer("[location.pathname, document.querySelector('#arbre').style.transform]"), ["/", ""])

    def test_mouvement_reduit(self):
        """Mêmes états finaux, aussitôt, sans onde ni élément partant."""
        n = self.onglet(390, 844)
        n._appeler("script.addPreloadScript", {"contexts": [n.contexte], "functionDeclaration": """() => { const vraie = window.matchMedia.bind(window);
            window.matchMedia = (q) => (q.includes('reduced-motion') ? { matches: true, addEventListener() {} } : vraie(q)); }"""})
        n.aller(self.adresse + "?personne=1-I6&fiche=1", attendre="document.querySelector('.fiche details')")
        self.addCleanup(lambda: self.assertEqual(n.erreurs(), []))
        self.assertEqual(n.evaluer("""(() => { const d = document.querySelector('.fiche details'), b = document.querySelector('#fermer-fiche'); d.firstChild.click(); const ouvert = d.open;
            b.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 })); b.click(); return [ouvert, document.querySelectorAll('.onde').length, !!document.querySelector('.fiche')]; })()"""), [True, 0, False])
        n.evaluer("document.querySelector('.personne:not(.centrale):not(.inconnue)').click()")
        n.attendre("document.querySelector('.centrale b').textContent !== 'Auguste'")
        self.assertEqual(n.evaluer("document.querySelectorAll('.partante').length"), 0)


if __name__ == "__main__":
    unittest.main()
