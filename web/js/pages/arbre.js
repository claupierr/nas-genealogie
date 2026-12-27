// Écran Arbre : personne centrale (portée par l'adresse), cadrage, panneau de la personne, réglages d'affichage.
import { $ } from '../noyau/dom.js';
import { envoyer, lire } from '../noyau/api.js';
import { signaler } from '../noyau/message.js';
import { activerOndulations } from '../noyau/mouvement.js';
import { poserPictos } from '../noyau/pictos.js';
import { TELEPHONE, changerAdresse, lireAdresse, reprendreSession, suivreRetour } from '../noyau/adresse.js';
import { nomComplet, prenom } from '../noyau/format.js';
import { colorer } from '../donnees/coloration.js';
import { lireFiltres, retenue } from '../donnees/filtres.js';
import { disposer } from '../donnees/disposition.js';
import { chargerLiaison, chercherPlace, disposerLiaison } from '../donnees/liaison.js';
import { restreindre } from '../donnees/restriction.js';
import { charger } from '../donnees/sablier.js';
import { activerBalayage } from '../gestes/balayage.js';
import { Vue } from '../gestes/vue.js';
import { activerReplis, animer } from '../rendu/animation.js';
import { DessinArbre, LISIBLE } from '../rendu/arbre.js';
import { definirBranches } from '../rendu/branches.js';
import { ChoixCouleur, variable } from '../rendu/couleurs.js';
import { chercherPersonne, montrerEtat, preparerFiltres, preparerRecherche } from '../rendu/entete.js';
import { PastilleLien } from '../rendu/lien.js';
import { Panneau } from '../rendu/panneau.js';

const ECHELLE_MIN = 0.45;  // à l'ouverture, jamais moins : en deçà, les cartes ne se lisent plus
const ECHELLE_LECTURE = 0.8;
const MARGE = 8;
const REGLAGES = ['conjoints', 'fratries'];
let etat, fiche, panneau, disposition, couleurs, demande = 0;
let arbre;                // { cle, centre (référence, toujours montrée), placer(options) → disposition, lignee (à colorer), liaison (lien entre deux personnes) | absent, avis }
let attente = null;       // mode lien ouvert, une place encore vide : [personne 1, personne 2], null à la place vide
let place = null;         // place touchée (1 ou 2) : la prochaine personne choisie la prend, au lieu de remplacer la plus proche
let change = null;        // dernier remplacement, à annoncer une fois l'arbre dessiné : { place, ancien, touchee, proche }
const noms = new Map();   // adresse → { prenom, complet }, pour les deux places

const cadre = $('#arbre');
const vue = new Vue(cadre, () => { cadre.classList.toggle('de-loin', vue.echelle < LISIBLE); dessin.demander(); }, { min: 0.15, max: 2.5 },
  { selecteur: '#dessin, #blocs', visible: (v) => dessin.visible(v) });
const dessin = new DessinArbre($('#dessin'), $('#blocs'), vue, (ref) => choisir(ref));

// --- Disposition ---

function options() {
  const petit = TELEPHONE.matches, proches = petit ? [2, 2] : [3, 2];
  const carte = petit ? { l: 86, h: 58, centrale: 116, ecart: 8 } : { l: 104, h: 62, centrale: 134, ecart: 12 };
  const pas = (cadre.clientHeight - carte.h - 60) / (proches[0] + proches[1]);
  return { garde: selonFiltres(), conjoints: etat.reglages.conjoints, fratries: etat.reglages.fratries, carte, pas: Math.min(carte.h + 74, Math.max(carte.h + 36, pas)), proches };
}

const echellePour = ({ x1, x2, y1, y2 }) => Math.min(1, (cadre.clientWidth - 2 * MARGE) / (x2 - x1), (cadre.clientHeight - 2 * MARGE) / (y2 - y1));

// Montre toute la zone, ou la personne centrale au milieu si la zone est trop grande pour l'échelle minimale.
function cadrage(zone, minimum) {
  const echelle = Math.max(minimum, echellePour(zone));
  const caler = (taille, a, b) => ((b - a) * echelle <= taille ? (taille - (a + b) * echelle) / 2 : taille / 2);
  return { x: caler(cadre.clientWidth, zone.x1, zone.x2), y: caler(cadre.clientHeight, zone.y1, zone.y2), echelle };
}

const presDuCentre = () => cadrage(disposition.proche, arbre.liaison ? LISIBLE : ECHELLE_MIN);  // les deux bouts d'un lien, même plus petits

function selonFiltres() {
  const filtres = lireFiltres(lireAdresse());
  return (p) => p.ref === arbre.centre || retenue(p, filtres);
}

function choisirCouleurs() {
  const coloration = colorer(variable(), arbre.lignee);
  couleurs.montrer(coloration.legende);
  return coloration;
}

function redessiner(recadrer) {
  if (!arbre) return;  // rien n'est encore chargé
  disposition = arbre.placer(options());
  vue.zoom.min = Math.min(0.15, echellePour(disposition.cadre));
  dessin.montrer(disposition, { coloration: choisirCouleurs(), garde: selonFiltres(), chemin: disposition.chemin ?? null }, recadrer || !dessin.verrait(disposition) ? vue.trajet(presDuCentre()) : () => {});
}

// --- Mode lien. Dans l'adresse : `personne`, celle dont on montre la fiche, et `lien`, l'autre ; `bout` = 1 si `personne` est la première ---

function lireBouts() {
  const adresse = lireAdresse(), ref = adresse.get('personne') ?? etat.centrale, autre = adresse.get('lien');
  if (!autre || autre === ref) return { actif: null, un: null, deux: null };
  return adresse.get('bout') === '1' ? { actif: 1, un: ref, deux: autre } : { actif: 2, un: autre, deux: ref };
}

const placeAttendue = () => place ?? (lireBouts().actif || !attente ? null : attente.indexOf(null) + 1);
const allerAuLien = (k, ref, autre) => changerAdresse({ personne: ref, lien: autre, bout: k === 1 ? 1 : null });
const nommer = (p) => ({ prenom: prenom(p), complet: nomComplet(p) });

async function montrerLien() {
  const { actif, un, deux } = lireBouts(), refs = actif ? [un, deux] : attente;
  const inconnue = refs?.find((ref) => ref && !noms.has(ref));
  if (inconnue) {
    noms.set(inconnue, nommer(await lire(`/api/personnes/${encodeURIComponent(inconnue)}`)));
    return montrerLien();  // relire l'état : il a pu changer entre-temps
  }
  $('#panneau').classList.toggle('lie', !!actif);
  $('#panneau').classList.toggle('mode-lien', !!refs);
  pastille.montrer({ ouvert: !!refs, noms: refs?.map((ref) => noms.get(ref) ?? null), active: placeAttendue() });
  if (!actif || !change) return;
  const nouvelle = noms.get(change.place === 1 ? un : deux), ancienne = noms.get(change.ancien);
  pastille.annoncer(change.place, change.touchee ? '' : `${nouvelle.prenom} remplace ${ancienne.prenom}${change.proche ? ', plus proche' : ''}`);
  change = null;
}

function basculerLien() {
  const ref = lireAdresse().get('personne') ?? etat.centrale;
  if (lireBouts().actif || attente) {
    quitterLien();
    changerAdresse({ lien: null, bout: null });
  } else if (ref === etat.centrale) attente = [ref, null];
  else allerAuLien(2, ref, etat.centrale);
  suivreAdresse();
}

const quitterLien = () => { attente = place = change = null; };

// Toucher une place la réserve à la prochaine personne choisie ; la toucher encore y renonce.
function toucherPlace(k) {
  place = place === k ? null : k;
  montrerLien();
}

// Poubelle de la consigne : retire la personne de la place touchée, qui redevient à choisir. Sans lien complet, il n'y a rien à garder : on quitte.
function viderPlace() {
  const { actif, un, deux } = lireBouts(), vide = placeAttendue(), reste = vide === 1 ? deux : un;
  if (!actif) { basculerLien(); return; }
  quitterLien();
  attente = vide === 1 ? [null, reste] : [reste, null];
  changerAdresse({ personne: reste, lien: null, bout: null });
  suivreAdresse();
}

// En mode lien, la personne choisie prend la place touchée, sinon la place vide, sinon celle de la plus proche des deux.
async function placer(ref) {
  const { actif, un, deux } = lireBouts(), refs = actif ? [un, deux] : attente, attendue = placeAttendue(), deja = refs.indexOf(ref) + 1;
  if (deja) {
    if (attendue && attendue !== deja) { signaler(`C’est déjà la personne ${deja}.`); return; }
    place = null;
    if (actif && ref !== fiche?.ref) allerAuLien(deja, ref, refs[2 - deja]);  // l'autre bout du lien : on montre sa fiche
    else if (!attendue) changerAdresse({ personne: ref, fiche: 1 });
  } else {
    const numero = ++demande, { place: k, proche } = attendue ? { place: attendue } : await chercherPlace(ref, un, deux);
    if (numero !== demande) return;  // une autre personne a été choisie entre-temps
    const autre = refs[2 - k];
    if (actif) change = { place: k, ancien: refs[k - 1], touchee: !!attendue, proche };
    place = null;
    attente = autre ? null : k === 1 ? [ref, null] : [null, ref];
    if (autre) allerAuLien(k, ref, autre); else changerAdresse({ personne: ref });
  }
  suivreAdresse();
}

const pastille = new PastilleLien({ surBouton: basculerLien, surPlace: toucherPlace, surRecherche: () => chercherPersonne(choisir),
  surPoubelle: viderPlace });

// --- Personne choisie, et arbre à dessiner : le sien, ou son lien avec l'autre personne ---

async function chargerArbre(ref, { actif, un, deux }) {
  const liaison = actif && await chargerLiaison(un, deux);
  if (liaison?.chemin.length) return { liaison, lignee: { bouts: [liaison.chemin[0], liaison.chemin.at(-1)] }, placer: (o) => disposerLiaison(liaison, o), avis: liaison.sang ? '' : 'Aucun ancêtre commun connu : lien par mariage.' };
  const centre = await charger(ref);
  return { centre: centre.ref, lignee: { centre }, placer: (o) => disposer(restreindre(centre, o.garde), o), avis: actif ? 'Aucun lien connu entre ces deux personnes.' : '' };
}

async function suivreAdresse(relire = false) {
  const numero = ++demande, ref = lireAdresse().get('personne') ?? etat.centrale, bouts = lireBouts();
  const cle = bouts.actif ? `${bouts.un} ${bouts.deux}` : ref, memeArbre = !relire && cle === arbre?.cle;
  try {
    const [recu, lue] = await Promise.all([memeArbre ? arbre : chargerArbre(ref, bouts),
      !relire && ref === fiche?.ref ? fiche : lire(`/api/personnes/${encodeURIComponent(ref)}`)]);
    if (numero !== demande) return;  // une autre personne a été choisie entre-temps
    arbre = memeArbre ? recu : { ...recu, cle };
    fiche = lue;
    noms.set(ref, nommer(fiche));
    if (!memeArbre) redessiner(true);
    panneau.montrer(fiche);
    document.title = `${nomComplet(fiche)} — Généalogie`;
    if (!memeArbre && arbre.avis) signaler(arbre.avis);
    await montrerLien();
  } catch (erreur) { signaler(erreur.message, true); }
}

function choisir(ref, relire = false) {
  if (!relire && (attente || lireBouts().actif)) { placer(ref).catch((erreur) => signaler(erreur.message, true)); return; }
  if (!relire) changerAdresse(ref === fiche?.ref ? { personne: ref, fiche: 1 } : { personne: ref });
  suivreAdresse(relire);
}

$('#accueil').onclick = () => {
  quitterLien();
  changerAdresse({ personne: null, lien: null, bout: null, fiche: null });
  suivreAdresse();
};

// --- Commandes de l'arbre ---

$('#zoom-plus').onclick = () => vue.zoomer(1.3);
$('#zoom-moins').onclick = () => vue.zoomer(1 / 1.3);
$('#recadrer').onclick = () => animer(vue.trajet(presDuCentre()));
$('#tout-voir').onclick = () => animer(vue.trajet(cadrage(disposition.cadre, 0)));
// Vues de loin, les cartes ne sont pas des boutons : l'appui rapproche de l'endroit touché.
cadre.addEventListener('click', (e) => {
  if (vue.echelle >= LISIBLE || !disposition || e.target !== $('#dessin')) return;
  const b = cadre.getBoundingClientRect(), { x, y } = dessin.proche(e.clientX - b.left, e.clientY - b.top), echelle = ECHELLE_LECTURE;
  animer(vue.trajet({ x: cadre.clientWidth / 2 - x * echelle, y: cadre.clientHeight / 2 - y * echelle, echelle }));
});
for (const cle of REGLAGES) {
  $(`#${cle}`).onchange = async ({ target: caseACocher }) => {
    caseACocher.disabled = true;  // jusqu'à l'enregistrement, l'arbre suit encore l'ancien réglage
    try {
      etat.reglages = await envoyer('PATCH', '/api/reglages', { [cle]: caseACocher.checked });
      redessiner(true);
    } catch (erreur) { caseACocher.checked = etat.reglages[cle]; signaler(erreur.message, true); } finally { caseACocher.disabled = false; }
  };
}

// --- Démarrage ---

poserPictos();
activerOndulations();
activerReplis();
activerBalayage();
preparerRecherche(choisir, () => (placeAttendue() ? `Personne ${placeAttendue()} : ` : ''));
let largeur = 0, hauteur = 0;
new ResizeObserver(() => {
  dessin.dimensionner();
  const { clientWidth: l, clientHeight: h } = cadre, change = l !== largeur || (arbre?.liaison && h !== hauteur);  // la phrase du lien, au téléphone, prend de la hauteur
  if (l) [largeur, hauteur] = [l, h];
  if (arbre && l && change) redessiner(true);
}).observe(cadre);
try {
  etat = await lire('/api/etat');
  reprendreSession(etat.session, signaler);
  montrerEtat(etat);
  if (etat.base) {
    definirBranches(etat.branches);
    couleurs = new ChoixCouleur($('#legende'), () => { if (arbre) dessin.colorer(choisirCouleurs()); });
    const ranger = () => (TELEPHONE.matches ? $('#affichage') : $('#place-legende')).append($('#legende'));  // au téléphone, le panneau n'a pas la place
    TELEPHONE.addEventListener('change', ranger);
    ranger();
    for (const cle of REGLAGES) $(`#${cle}`).checked = etat.reglages[cle];
    panneau = new Panneau(etat, { surChoix: choisir, surCentrale: montrerLien, surLien: suivreAdresse });
    const montrerFiltres = preparerFiltres(etat, () => redessiner(false), { surApercu: () => { if (arbre) dessin.filtrer(selonFiltres()); } });
    suivreRetour(() => { quitterLien(); montrerFiltres(); redessiner(false); suivreAdresse(); });
    $('#ecran').hidden = false;
    dessin.dimensionner();
    [largeur, hauteur] = [cadre.clientWidth, cadre.clientHeight];
    suivreAdresse();
  } else $('#sans-donnees').hidden = false;
} catch (erreur) { signaler(erreur.message, true); }
