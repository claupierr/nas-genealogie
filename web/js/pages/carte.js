// Écran Carte : déplacements attestés pendant la période choisie. Une personne choisie montre son parcours ; un lieu, les personnes concernées.
import { $, $$ } from '../noyau/dom.js';
import { envoyer, lire } from '../noyau/api.js';
import { signaler } from '../noyau/message.js';
import { activerOndulations, calme } from '../noyau/mouvement.js';
import { poserPictos } from '../noyau/pictos.js';
import { TELEPHONE, changerAdresse, lireAdresse, lirePerimetre, reprendreSession, suivreRetour } from '../noyau/adresse.js';
import { nombre } from '../noyau/format.js';
import { faitRetenu, lireFiltres } from '../donnees/filtres.js';
import { cercleSous, essentiel, lireMigrations, lirePersonnes } from '../donnees/migrations.js';
import { activerBalayage } from '../gestes/balayage.js';
import { activerReplis, refermer } from '../rendu/animation.js';
import { definirBranches, legende } from '../rendu/branches.js';
import { montrerEtat, preparerFiltres, preparerRecherche } from '../rendu/entete.js';
import { creerFond } from '../rendu/fond.js';
import { montrerGroupe, montrerLieu, montrerParcours, montrerTrajets } from '../rendu/liste.js';
import { DessinMigrations } from '../rendu/migrations.js';
import { Panneau } from '../rendu/panneau.js';

const INTERVALLE_LISTE = 250;    // ms : pendant un geste sur la frise, la liste ne suit pas chaque image
const DOIGT = 14;
let etat, carte, dessin, panneau, donnees, demande = 0;
let listeDue = 0;
let personne = null, etapes = null, lieu = null, groupe = null;

const filtres = () => lireFiltres(lireAdresse());
const enPoints = () => lireAdresse().get('mode') === 'points';

// --- Affichage ---

// `vite` : le geste continue, la liste peut attendre.
function montrer(vite = false) {
  if (!donnees) return;
  dessin.montrer({ donnees, filtres: filtres(), points: enPoints(), parcours: etapes, branche: personne?.branche });
  if (vite && performance.now() < listeDue) return;
  listeDue = performance.now() + INTERVALLE_LISTE;
  montrerListe();
}

function montrerListe() {
  const f = filtres();
  if (etapes) montrerParcours(personne, etapes, () => { changerAdresse({ fiche: 1 }); suivreAdresse(); });
  else if (lieu) montrerLieu(lieu.nom, lieu.faits.filter((x) => x.annee === null || faitRetenu(x.personne.branche, x.annee, f)), choisir);
  else if (groupe) montrerGroupe(groupe, ouvrirLieu);
  else montrerTrajets(donnees.trajets.filter((t) => faitRetenu(t.personne.branche, t.annee, f)), donnees.sites, choisir);
}

function montrerCommandes() {
  for (const b of $$('[data-mode]')) b.setAttribute('aria-pressed', (b.dataset.mode === 'points') === enPoints());
  $(`[name="perimetre"][value="${lirePerimetre()}"]`).checked = true;
  $('#distance').value = etat.reglages.distance_min;
  $('#cles-points').hidden = !enPoints();
  const { sans_lieu, a_verifier, sans_date } = donnees.absents;
  $('#non-localises').textContent = `${nombre(sans_lieu + a_verifier)} événements non localisés`;
  $('#detail-absents').textContent = `${nombre(sans_lieu)} sans lieu dans les fichiers, ${nombre(a_verifier)} dont le lieu est à vérifier. ${nombre(sans_date)} autres ont un lieu mais pas de date.`;
}

// --- Cadrage ---

function cadrer(points, part) {
  if (!points.length) return;
  carte.fitBounds(essentiel(points, part), { padding: { top: 70, right: TELEPHONE.matches ? 40 : 90, bottom: 50, left: TELEPHONE.matches ? 40 : 110 }, maxZoom: 9, duration: calme.matches ? 0 : 500 });
}

const toutVoir = () => cadrer(donnees.comptes.map((c) => donnees.sites[c.site]));

// --- Adresse : périmètre, personne, lieu ---

function choisir(ref) {
  changerAdresse({ personne: ref, parcours: null, lieu: null });
  suivreAdresse();
}

function ouvrirLieu(cle) {
  changerAdresse({ lieu: cle, parcours: 'non', fiche: null });
  suivreAdresse();
}

// Relit l'adresse ; `relire` : les données du serveur ont changé.
async function suivreAdresse(relire = false) {
  const numero = ++demande, adresse = lireAdresse(), perimetre = lirePerimetre(), ref = adresse.get('parcours') === 'non' ? null : adresse.get('personne');
  const cle = adresse.get('lieu'), connu = !relire && donnees?.perimetre === perimetre;
  try {
    const [recu, lue, suite, faits] = await Promise.all([connu ? donnees : lire(`/api/carte?perimetre=${perimetre}`), ref && lire(`/api/personnes/${encodeURIComponent(ref)}`),
      ref && lire(`/api/parcours/${encodeURIComponent(ref)}`), cle && !ref && lire(`/api/carte/lieu?perimetre=${perimetre}&cle=${encodeURIComponent(cle)}`)]);
    if (numero !== demande) return;  // un autre choix a été fait entre-temps
    const premier = !donnees, change = ref !== (personne?.ref ?? null);
    if (!connu) donnees = { ...lireMigrations(recu), perimetre };
    [personne, etapes, groupe] = [lue || null, suite || null, null];
    lieu = null;
    if (faits) {
      const personnes = lirePersonnes(faits);
      lieu = { nom: faits.commune, faits: faits.faits.map(([p, type, an, signe]) => ({ personne: personnes[p], type, annee: an, signe })) };
    }
    montrerCommandes();
    listeDue = 0;
    montrer();
    if (personne) panneau.montrer(personne); else $('#panneau').classList.remove('ouvert');
    if (etapes?.length && change) cadrer(etapes, 0);
    else if (premier) toutVoir();
    $('#carte').dataset.pret = numero;
  } catch (erreur) { signaler(erreur.message, true); }
}

// --- Commandes ---

for (const b of $$('[data-mode]')) b.onclick = () => { changerAdresse({ mode: b.dataset.mode === 'points' ? 'points' : null }); montrerCommandes(); montrer(); };
for (const r of $$('[name="perimetre"]')) r.onchange = () => { changerAdresse({ perimetre: r.value }); suivreAdresse(); };
$('#distance').onchange = async (e) => {
  try {
    etat.reglages = await envoyer('PATCH', '/api/reglages', { distance_min: Number(e.target.value) });
    suivreAdresse(true);
  } catch (erreur) { e.target.value = etat.reglages.distance_min; signaler(erreur.message, true); }
};
$('#tout-voir').onclick = toutVoir;
$('#fermer-liste').onclick = () => refermer($('#liste'), () => { changerAdresse({ parcours: 'non', lieu: null }); return suivreAdresse(); });

// --- Démarrage ---

poserPictos();
activerOndulations();
activerReplis();
activerBalayage();
preparerRecherche(choisir);
try {
  etat = await lire('/api/etat');
  reprendreSession(etat.session, signaler);
  montrerEtat(etat);
  if (etat.base) {
    definirBranches(etat.branches);
    $('.place-legende').replaceChildren(legende(etat.jonction, true));
    $('#ecran').hidden = false;
    carte = creerFond($('#fond'));
    dessin = new DessinMigrations($('#migrations'), carte);
    new ResizeObserver(() => dessin.dimensionner()).observe($('#carte'));
    dessin.dimensionner();
    const sous = (e) => cercleSous(dessin.cercles, e.point.x, e.point.y, DOIGT);
    carte.on('mousemove', (e) => { carte.getCanvas().style.cursor = sous(e) ? 'pointer' : ''; });
    carte.on('click', (e) => {
      const c = sous(e);
      if (!c) return;
      if (c.groupe.sites.length === 1) { ouvrirLieu(c.groupe.sites[0].cle); return; }
      [personne, etapes, lieu, groupe] = [null, null, null, c.groupe];
      changerAdresse({ parcours: 'non', lieu: null, fiche: null });
      $('#panneau').classList.remove('ouvert');
      montrer();
    });
    panneau = new Panneau(etat, { surChoix: (ref) => choisir(ref), surCentrale: () => suivreAdresse(true) });
    const montrerFiltres = preparerFiltres(etat, montrer, { surApercu: () => montrer(true) });
    suivreRetour(() => { montrerFiltres(); suivreAdresse(); });
    await suivreAdresse();
  } else $('#sans-donnees').hidden = false;
} catch (erreur) { signaler(erreur.message, true); }
