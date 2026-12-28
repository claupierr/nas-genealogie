// Écran Lieux à vérifier : communes sans position, ou dont la position contredit le département. Une correction vaut pour toutes leurs occurrences.
import { $, creer, enfoncer, surAppui } from '../noyau/dom.js';
import { envoyer, lire } from '../noyau/api.js';
import { signaler, tenter } from '../noyau/message.js';
import { nombre, pluriel } from '../noyau/format.js';
import { suivreFrappe } from '../gestes/frappe.js';
import { bouton } from '../rendu/elements.js';
import { creerFond } from '../rendu/fond.js';
import { Marker } from '../../vendor/maplibre/maplibre-gl.mjs';
import { preparer } from './demarrage.js';

const ETATS = { absent: 'sans position', douteux: 'position contraire au département', corrige: 'corrigé', ecarte: 'laissé hors de la carte' };
let lieux = [], choisi = null, corriges = false, carte, reperes = [], repere = null;

const precision = (l) => [l.code, l.departement, l.pays].filter(Boolean).join(', ');
const aVerifier = (l) => l.etat === 'absent' || l.etat === 'douteux';
const visibles = () => lieux.filter((l) => aVerifier(l) !== corriges);

// --- Liste ---

function montrerListe() {
  const liste = visibles(), propositions = lieux.filter((l) => l.proposition).length;
  $('#resume').textContent = `${nombre(lieux.filter(aVerifier).length)} à vérifier, ${pluriel(lieux.filter((l) => !aVerifier(l)).length, 'traité')}`;
  enfoncer('corriges', (v) => (v === '1') === corriges);
  $('#tout-accepter').hidden = corriges || !propositions;
  $('#tout-accepter').textContent = `Accepter les ${nombre(propositions)} propositions`;
  $('#lieux').replaceChildren(...liste.map((l) => creer('li', {}, bouton({ className: 'lieu', ariaPressed: l === choisi, onclick: () => choisir(l) },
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
  await tenter(async () => {
    await envoyer('PUT', '/api/lieux', { corrections });
    signaler(message);
    const rang = visibles().indexOf(choisi);
    lieux = await lire('/api/lieux');
    choisir(visibles()[Math.max(0, rang)] ?? null);  // le suivant prend sa place dans la liste
  });
}

$('#accepter').onclick = () => corriger([{ cle: choisi.cle, point: choisi.proposition.point }], 'Position enregistrée');
$('#garder').onclick = () => corriger([{ cle: choisi.cle, point: choisi.lu }], 'Position du fichier gardée');
$('#enregistrer').onclick = () => corriger([{ cle: choisi.cle, point: repere.point }], 'Position enregistrée');
$('#ecarter').onclick = () => corriger([{ cle: choisi.cle, point: 'ecarte' }], 'Lieu laissé hors de la carte');
$('#annuler').onclick = () => corriger([{ cle: choisi.cle, point: null }], 'Correction retirée');
$('#tout-accepter').onclick = () => corriger(lieux.filter((l) => l.proposition).map((l) => ({ cle: l.cle, point: l.proposition.point })), 'Propositions acceptées : elles sont dans « Traités »');
surAppui('corriges', (v) => { corriges = v === '1'; choisir(null); });

suivreFrappe($('#trouver'), () => tenter(async () => {
  const texte = $('#trouver').value, trouves = texte.trim() ? await lire(`/api/lieux/recherche?q=${encodeURIComponent(texte)}`) : [];
  if (texte !== $('#trouver').value) return;  // une frappe plus récente
  $('#trouves').replaceChildren(...trouves.map((t) => creer('li', {}, bouton({ className: 'lieu', onclick: () => { $('#trouves').replaceChildren(); placer(t.point); viser(t.point, 9); } },
    creer('b', { textContent: t.nom }), creer('small', { textContent: t.precision })))));
}));

// --- Démarrage ---

preparer();
carte = creerFond($('#fond'), { villes: true });
carte.on('click', (e) => { if (choisi) placer([e.lngLat.lat, e.lngLat.lng]); });
tenter(async () => {
  lieux = await lire('/api/lieux');
  montrerListe();
});
