// Écran Lieux à vérifier : communes sans position, ou dont la position contredit le département. Une correction vaut pour toutes leurs occurrences.
import { $, $$, creer } from '../noyau/dom.js';
import { envoyer, lire } from '../noyau/api.js';
import { signaler } from '../noyau/message.js';
import { activerOndulations } from '../noyau/mouvement.js';
import { poserPictos } from '../noyau/pictos.js';
import { nombre, pluriel } from '../noyau/format.js';
import { activerReplis } from '../rendu/animation.js';
import { creerFond } from '../rendu/fond.js';
import { Marker } from '../../vendor/maplibre/maplibre-gl.mjs';

const ETATS = { absent: 'sans position', douteux: 'position contraire au département', corrige: 'corrigé', ecarte: 'laissé hors de la carte' };
let lieux = [], choisi = null, corriges = false, carte, reperes = [], repere = null, attente;

const precision = (l) => [l.code, l.departement, l.pays].filter(Boolean).join(', ');
const aVerifier = (l) => l.etat === 'absent' || l.etat === 'douteux';
const visibles = () => lieux.filter((l) => aVerifier(l) !== corriges);

// --- Liste ---

function montrerListe() {
  const liste = visibles(), propositions = lieux.filter((l) => l.proposition).length;
  $('#resume').textContent = `${nombre(lieux.filter(aVerifier).length)} à vérifier, ${pluriel(lieux.filter((l) => !aVerifier(l)).length, 'traité')}`;
  for (const b of $$('[data-corriges]')) b.setAttribute('aria-pressed', (b.dataset.corriges === '1') === corriges);
  $('#tout-accepter').hidden = corriges || !propositions;
  $('#tout-accepter').textContent = `Accepter les ${nombre(propositions)} propositions`;
  $('#lieux').replaceChildren(...liste.map((l) => creer('li', {}, creer('button', { type: 'button', className: 'lieu', ariaPressed: l === choisi, onclick: () => choisir(l) },
    creer('b', { textContent: l.commune }), creer('small', { textContent: precision(l) }),
    creer('small', { textContent: `${pluriel(l.personnes, 'personne')} · ${ETATS[l.etat]}${l.proposition ? ` · proposé : ${l.proposition.motif}` : ''}` })))));
  if (!liste.length) $('#lieux').append(creer('li', { className: 'discret', textContent: corriges ? 'Aucune correction.' : 'Tous les lieux sont situés.' }));
}

// --- Lieu choisi ---

function poser(point, texte, teinte) {
  return new Marker({ element: creer('div', { className: 'repere', dataset: { teinte }, textContent: texte }) }).setLngLat([point[1], point[0]]).addTo(carte);
}

// Au milieu de la partie visible, au-dessus du panneau de correction.
function viser(point, zoom = 8) {
  carte.jumpTo({ center: [point[1], point[0]], zoom, padding: { top: 0, right: 0, left: 0, bottom: $('#correction').offsetHeight } });
}

function placer(point) {
  repere?.marque.remove();
  repere = point && { point, marque: poser(point, 'Ici', 'vert') };
  $('#enregistrer').hidden = !repere;
}

function choisir(l) {
  choisi = l;
  for (const r of reperes) r.remove();
  reperes = [];
  placer(null);
  $('#correction').hidden = !l;
  montrerListe();
  if (!l) return;
  $('#correction h2').textContent = l.commune;
  $('#correction .discret').textContent = `${precision(l)} · touchez la carte pour placer ce lieu`;
  $('#trouver').value = '';
  $('#trouves').replaceChildren();
  if (l.lu && l.etat !== 'corrige') reperes.push(poser(l.lu, 'Position du fichier', 'orange'));
  if (l.point) reperes.push(poser(l.point, 'Position retenue', 'vert'));
  if (l.proposition) reperes.push(poser(l.proposition.point, 'Proposition', 'bleu'));
  $('#accepter').hidden = !l.proposition;
  $('#garder').hidden = l.etat !== 'douteux';
  $('#ecarter').hidden = l.etat === 'ecarte';
  $('#annuler').hidden = aVerifier(l);
  const connu = l.point ?? l.proposition?.point, point = connu ?? l.alentours ?? l.lu;  // une position douteuse trompe : le département d'abord
  if (point) viser(point, connu ? 8 : 7);
}

async function corriger(corrections, message) {
  try {
    await envoyer('PUT', '/api/lieux', { corrections });
    signaler(message);
    const rang = visibles().indexOf(choisi);
    lieux = await lire('/api/lieux');
    choisir(visibles()[Math.max(0, rang)] ?? null);  // le suivant prend sa place dans la liste
  } catch (erreur) { signaler(erreur.message, true); }
}

$('#accepter').onclick = () => corriger([{ cle: choisi.cle, point: choisi.proposition.point }], 'Position enregistrée');
$('#garder').onclick = () => corriger([{ cle: choisi.cle, point: choisi.lu }], 'Position du fichier gardée');
$('#enregistrer').onclick = () => corriger([{ cle: choisi.cle, point: repere.point }], 'Position enregistrée');
$('#ecarter').onclick = () => corriger([{ cle: choisi.cle, point: 'ecarte' }], 'Lieu laissé hors de la carte');
$('#annuler').onclick = () => corriger([{ cle: choisi.cle, point: null }], 'Correction retirée');
$('#tout-accepter').onclick = () => corriger(lieux.filter((l) => l.proposition).map((l) => ({ cle: l.cle, point: l.proposition.point })), 'Propositions acceptées : elles sont dans « Traités »');
for (const b of $$('[data-corriges]')) b.onclick = () => { corriges = b.dataset.corriges === '1'; choisir(null); };

$('#trouver').oninput = (e) => {
  clearTimeout(attente);
  attente = setTimeout(async () => {
    try {
      const texte = e.target.value, trouves = texte.trim() ? await lire(`/api/lieux/recherche?q=${encodeURIComponent(texte)}`) : [];
      if (texte !== e.target.value) return;  // une frappe plus récente
      $('#trouves').replaceChildren(...trouves.map((t) => creer('li', {}, creer('button', { type: 'button', className: 'lieu',
        onclick: () => { $('#trouves').replaceChildren(); placer(t.point); viser(t.point, 9); } }, creer('b', { textContent: t.nom }), creer('small', { textContent: t.precision })))));
    } catch (erreur) { signaler(erreur.message, true); }
  }, 150);
};

// --- Démarrage ---

poserPictos();
activerOndulations();
activerReplis();
carte = creerFond($('#fond'), { villes: true });
carte.on('click', (e) => { if (choisi) placer([e.lngLat.lat, e.lngLat.lng]); });
try {
  lieux = await lire('/api/lieux');
  montrerListe();
} catch (erreur) { signaler(erreur.message, true); }
