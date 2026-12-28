// Écran Constellation : les ascendants ou les descendants d'une personne, en graphe libre. Elle est au centre ; choisir une bulle ne change pas le dessin.
import { $, $$ } from '../noyau/dom.js';
import { lire } from '../noyau/api.js';
import { signaler } from '../noyau/message.js';
import { activerOndulations, calme } from '../noyau/mouvement.js';
import { poserPictos } from '../noyau/pictos.js';
import { changerAdresse, lireAdresse, reprendreSession, suivreRetour } from '../noyau/adresse.js';
import { nomComplet, pluriel, prenom, vie } from '../noyau/format.js';
import { retenir, session } from '../noyau/session.js';
import { Attraction } from '../donnees/attraction.js';
import { bulleSous, famille, fil, lireCiel, orientations } from '../donnees/ciel.js';
import { colorer } from '../donnees/coloration.js';
import { SENS, lireFiltres, lireSens, retenue } from '../donnees/filtres.js';
import { restreindre } from '../donnees/restriction.js';
import { charger } from '../donnees/sablier.js';
import { dimensionner } from '../donnees/tailles.js';
import { activerBalayage } from '../gestes/balayage.js';
import { tourner, versSurface, vueSur } from '../noyau/repere.js';
import { Vue } from '../gestes/vue.js';
import { activerReplis, animer } from '../rendu/animation.js';
import { definirBranches } from '../rendu/branches.js';
import { DessinCiel } from '../rendu/ciel.js';
import { ChoixCouleur, variable } from '../rendu/couleurs.js';
import { montrerEtat, preparerFiltres, preparerRecherche } from '../rendu/entete.js';
import { Panneau } from '../rendu/panneau.js';
import { etendue, poserReglettes } from '../rendu/reglettes.js';

const DOIGT = 14;           // pixels autour d'une bulle qui répondent encore à l'appui
const ECHELLE_MIN = 0.7;    // à l'ouverture : tout le dessin s'il se lit à cette échelle, sinon les générations proches
const AVANCE = 250;         // ms de calcul avant de montrer le dessin ; la suite se fait sous les yeux
const PART = 12;            // ms de calcul par image
const DEGRE = Math.PI / 180, DROIT = 1;  // à un degré près, le dessin est droit
const TAILLES = { bulle: { nom: 'Bulles', cles: ['bulle_min', 'bulle_max'], bornes: [[2, 60], [8, 240]], pas: 1, defaut: [8, 80] },
  trait: { nom: 'Traits', cles: ['trait_min', 'trait_max'], bornes: [[0.5, 10], [1, 25]], pas: 0.5, defaut: [1, 12] } };  // comme stockage/session.py
const cadre = $('#ciel');
let etat, centre, directions, ciel, forces, fiche, panneau, couleurs, coloration, demande = 0;  // centre : personne au milieu, avec toute sa lignée ; directions : où va chaque branche ; ciel : ce qu'en gardent les filtres
let survolee = null, appuyee = false, lien = null;  // lien : celui demandé dans la fiche, les personnes dans l'ordre
let pose = null;            // vue posée à l'ouverture d'un dessin : tant qu'elle n'a pas bougé, elle le suit pendant qu'il se forme ; un filtre la fige

const vue = new Vue(cadre, () => { dessin.demander(); orienter(); }, { min: 0.02, max: 4 }, { selecteur: '#dessin', visible: (v) => dessin.visible(v) }, true);
const dessin = new DessinCiel($('#dessin'), vue);

const choisie = () => (fiche ? ciel.rang.get(fiche.ref) ?? null : null);

// --- Affichage ---

// À montrer : la période et la branche choisies, et toujours le centre, la personne choisie et le lien demandé.
function garder() {
  const filtres = lireFiltres(lireAdresse()), toujours = new Set([centre.ref, fiche.ref, ...(lien ?? []).map((p) => p.ref)]);
  return (p) => toujours.has(p.ref) || retenue(p, filtres);
}

function montrer() {
  const k = choisie(), chemin = lien && lien.map((p) => ciel.rang.get(p.ref)).filter((j) => j !== undefined), suite = chemin ?? (appuyee && k ? fil(ciel, k) : []);
  const pres = survolee ?? (chemin || !suite.length ? null : k);  // celle dont on montre les proches ; le lien suivi reste visible pendant le survol
  const accent = pres === null ? chemin && new Set(chemin) : new Set([...famille(ciel, pres), ...suite]);
  dessin.montrer({ ciel, coloration, choisie: k, accent, suite, garde: garder() });
  const p = survolee !== null ? ciel.personnes[survolee] : fiche;
  $('#qui b').textContent = nomComplet(p);
  $('#qui span').textContent = vie(p);
}

// Le dessin de ce qui est à montrer, à ses tailles.
function composer(sens) {
  const compose = lireCiel(restreindre(centre, garder()), sens, directions);
  dimensionner(compose, tailles());
  return compose;
}

const tailles = () => Object.fromEntries(Object.entries(TAILLES).map(([cle, r]) => [cle, etendue(r)]));

function choisirCouleurs(sens) {
  coloration = colorer(variable(), { centre }, sens);
  couleurs.montrer(coloration.legende);
}

// Refait le dessin si les filtres, ou le lien demandé, y changent quelqu'un. Un geste sur la frise ne fait que cacher : le dessin se refait au relâchement.
// Un filtre ne touche pas à la vue ; un lien demandé la recadre, pour se voir en entier.
function filtrer(recadrer = false) {
  if (!ciel) return;  // la frise est là avant le dessin
  const nouveau = composer(ciel.sens);
  if (nouveau.personnes.length !== ciel.personnes.length || nouveau.personnes.some((p) => !ciel.rang.has(p.ref))) {
    ciel = nouveau;
    if (!recadrer) pose = null;
    survolee = null;
    former(recadrer);
  }
  montrerCommandes();
  montrer();
}

function montrerCommandes() {
  const lignee = ciel.personnes.filter((p) => !p.conjoint).length - 1, mot = ciel.sens.slice(0, -1);
  for (const b of $$('[data-sens]')) b.setAttribute('aria-pressed', b.dataset.sens === ciel.sens);
  $('#compte').textContent = lignee ? `${pluriel(lignee, mot)}, ${pluriel(ciel.generations, 'génération')}` : '';
  $('#vide').hidden = !!lignee;
  const connus = ciel.sens === SENS[0] ? centre.parents?.some(Boolean) : centre.couples?.some((c) => c.enfants.length);
  $('#vide').textContent = connus ? `Aucun ${mot} de ${nomComplet(centre)} dans cette période` : `Aucun ${mot} connu pour ${nomComplet(centre)}`;
  $('#autour').hidden = fiche.ref === ciel.racine;
  $('#autour > span').textContent = `Centrer sur ${prenom(fiche)}`;
}

// --- Cadrage ---

function cadrage(minimum) {
  const { clientWidth: l, clientHeight: h } = cadre, marge = 30, { angle } = vue, places = ciel.personnes.map((p) => [...tourner(p.x, p.y, angle), p.r]);
  const [[x1, x2], [y1, y2]] = [0, 1].map((i) => [Math.min(...places.map((p) => p[i] - p[2])) - marge, Math.max(...places.map((p) => p[i] + p[2])) + marge]), entier = Math.min(1.5, l / (x2 - x1), h / (y2 - y1));
  if (entier < minimum) return { x: l / 2, y: h / 2, echelle: minimum, angle };  // le centre du dessin est en (0, 0)
  return { x: l / 2 - (x1 + x2) / 2 * entier, y: h / 2 - (y1 + y2) / 2 * entier, echelle: entier, angle };
}

function poser({ x, y, echelle }) {
  vue.poser(x, y, echelle);
  pose = [x, y, echelle, vue.angle];
}

const intacte = () => !!pose && [vue.x, vue.y, vue.echelle, vue.angle].every((v, i) => v === pose[i]);

// Boussole : là seulement quand le dessin est tourné ; sa pointe montre ce qui était en haut.
function orienter() {
  const degres = Math.round(vue.angle / DEGRE);
  $('#boussole').hidden = Math.abs(degres) < DROIT;
  $('#boussole svg').style.transform = `rotate(${degres}deg)`;
  retenir({ rotation: degres || null });
}

function viser(p) {
  const echelle = Math.max(vue.echelle, ECHELLE_MIN);
  animer(vue.trajet(vueSur([p.x, p.y], [cadre.clientWidth / 2, cadre.clientHeight / 2], echelle, vue.angle)));
}

// Le dessin prend sa forme : une part du calcul à chaque image, sans bloquer les gestes. D'un coup si l'appareil demande de réduire les mouvements.
function former(recadrer = true) {
  const miennes = forces = new Attraction(ciel);
  forces.avancer(calme.matches ? Infinity : AVANCE);
  if (recadrer || intacte()) poser(cadrage(ECHELLE_MIN));
  const suite = () => {
    if (miennes !== forces) return;  // un autre dessin l'a remplacé
    const encore = forces.avancer(PART);
    if (intacte()) poser(cadrage(ECHELLE_MIN));
    dessin.demander();
    if (encore) requestAnimationFrame(suite); else cadre.dataset.forme = '';
  };
  delete cadre.dataset.forme;
  requestAnimationFrame(suite);
}

// --- Personne choisie ---

// Une bulle garde le dessin en cours ; une personne qui n'y est pas en devient le centre.
function choisir(ref, relire = false) {
  changerAdresse({ personne: ref, autour: ciel?.rang.has(ref) && ref !== ciel.racine ? ciel.racine : null });
  suivreAdresse(relire);
}

// Relit l'adresse : dessin (seulement s'il change, ou si `relire`), personne, filtres. `retour` : par Précédent, qui ne vise que si la personne change.
async function suivreAdresse(relire = false, retour = false) {
  const numero = ++demande, avant = fiche?.ref, adresse = lireAdresse(), ref = adresse.get('personne') ?? etat.centrale, sens = lireSens(adresse);
  const autour = adresse.get('autour') ?? ref, connu = !relire && ciel?.racine === autour && ciel.sens === sens && ciel.rang.has(ref);
  cadre.classList.toggle('calcul', !connu);
  try {
    let [lue, lignee] = await Promise.all([lire(`/api/personnes/${encodeURIComponent(ref)}`), connu ? null : charger(autour)]);
    if (lignee && ref !== autour && !lireCiel(lignee, sens).rang.has(ref)) lignee = await charger(ref);  // adresse écrite à la main, ou base qui a changé
    if (numero !== demande) return;  // un autre choix a été fait entre-temps
    fiche = lue;
    if (!connu) {
      centre = lignee;
      directions = orientations(centre, sens);
      lien = null;
      ciel = composer(sens);
      choisirCouleurs(sens);
      survolee = null;
      appuyee = fiche.ref !== ciel.racine;
      former();
      $('.reglages').inert = false;
    }
    montrerCommandes();
    montrer();
    panneau.montrer(fiche);
    document.title = `${nomComplet(fiche)}, ${sens} — Généalogie`;
    if (connu && !(retour && fiche.ref === avant)) viser(ciel.personnes[choisie()]);
  } catch (erreur) { signaler(erreur.message, true); } finally { if (numero === demande) cadre.classList.remove('calcul'); }
}

function montrerChemin(personnes) {
  if (personnes || lien) { lien = personnes; filtrer(!!personnes); } else montrer();
  const dehors = (personnes ?? []).filter((p) => !ciel.rang.has(p.ref)).length;
  if (dehors) signaler(`${pluriel(dehors, 'personne')} du chemin ${dehors > 1 ? 'ne figurent' : 'ne figure'} pas dans ce dessin.`);
}

// --- Gestes ---

function sous(e) {
  const b = cadre.getBoundingClientRect();
  return bulleSous(ciel, ...versSurface(vue, e.clientX - b.left, e.clientY - b.top), DOIGT / vue.echelle);
}

cadre.addEventListener('pointermove', (e) => {
  if (!ciel || e.pointerType !== 'mouse' || e.buttons) return;
  const k = sous(e);
  if (k === survolee) return;
  survolee = k;
  cadre.classList.toggle('sur-bulle', k !== null);
  montrer();
});
cadre.addEventListener('pointerleave', () => { if (survolee !== null) { survolee = null; montrer(); } });
cadre.addEventListener('click', (e) => {
  if (!ciel) return;
  const k = sous(e);
  appuyee = k !== null;
  if (k === null) lacher();
  else choisir(ciel.personnes[k].ref);
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && ciel && !document.querySelector(':popover-open') && $('#recherche').hidden) lacher(); });

// Plus rien en évidence : ni proches, ni lien demandé (Précédent le rétablit).
function lacher() {
  appuyee = false;
  if (lireAdresse().has('lien')) { changerAdresse({ lien: null }); panneau.montrer(fiche); }
  montrer();
}

// --- Commandes ---

// Le sélecteur s'applique à la personne choisie : elle devient le centre.
for (const b of $$('[data-sens]')) b.onclick = () => { changerAdresse({ sens: b.dataset.sens === SENS[0] ? null : b.dataset.sens, autour: null }); suivreAdresse(); };
$('#autour').onclick = () => { changerAdresse({ autour: null }); suivreAdresse(); };
$('#boussole').onclick = (e) => { e.stopPropagation(); animer(vue.trajet(vue.droite())); };
$('#tout-voir').onclick = () => animer(vue.trajet(cadrage(0)));
$('#accueil').onclick = () => { changerAdresse({ personne: etat.centrale, autour: null }); suivreAdresse(); };
$('#qui').onclick = () => { changerAdresse({ fiche: lireAdresse().has('fiche') ? null : 1 }); suivreAdresse(); };

// Tailles : appliquées sous le doigt ; le dessin se détend ensuite, pour que les bulles ne se touchent pas.
let detente;
function redimensionner() {
  if (!ciel) return;
  dimensionner(ciel, tailles());
  dessin.demander();
  clearTimeout(detente);
  detente = setTimeout(former, 300, false);
}
const montrerTailles = () => poserReglettes($('#tailles'), Object.values(TAILLES), redimensionner);
$('#tailles-initiales').onclick = () => {
  retenir(Object.fromEntries(Object.values(TAILLES).flatMap((r) => r.cles.map((cle) => [cle, null]))));
  montrerTailles();
  redimensionner();
};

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
    couleurs = new ChoixCouleur($('.entete-ciel > .place-legende'), () => { if (ciel) { choisirCouleurs(ciel.sens); montrer(); } });
    montrerTailles();
    vue.angle = (session.rotation ?? 0) * DEGRE;
    panneau = new Panneau(etat, { surChoix: choisir, surChemin: montrerChemin, surCentrale: () => suivreAdresse() });
    const montrerFiltres = preparerFiltres(etat, () => filtrer(), { surApercu: () => { if (ciel) montrer(); } });
    suivreRetour(() => { montrerFiltres(); filtrer(); suivreAdresse(false, true); });
    $('#ecran').hidden = false;
    let largeur = 0, hauteur = 0;
    new ResizeObserver(() => {
      const { clientWidth: l, clientHeight: h } = cadre;
      if (largeur) {
        if (intacte()) poser(cadrage(ECHELLE_MIN));
        else vue.poser(vue.x + (l - largeur) / 2, vue.y + (h - hauteur) / 2, vue.echelle);
      }
      [largeur, hauteur] = [l, h];
      dessin.dimensionner();
    }).observe(cadre);
    dessin.dimensionner();
    await suivreAdresse();
  } else $('#sans-donnees').hidden = false;
} catch (erreur) { signaler(erreur.message, true); }
