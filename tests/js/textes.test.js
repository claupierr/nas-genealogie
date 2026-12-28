// Noms et dates (noyau/format.ts), réunion et désaccords des événements (donnees/evenements.ts).
import assert from 'node:assert/strict';
import { annees, naissance, nomPropre, vie } from '../../page/src/noyau/format.ts';
import { desaccords, metiers, ordonner, reunir } from '../../page/src/donnees/evenements.ts';

const p = (plus) => ({ sexe: 'F', naissance: 1750, signe_naissance: '', lieu_naissance: '', deces: null, signe_deces: '', deces_connu: false, vivant: false, ...plus });
const e = (plus) => ({ type: 'BIRT', valeur: '', fichier: 1, couple: null, date: '1750', date_origine: '1750', ordre: '1750-01-01', lieu: null, notes: [], sources: [], temoins: [], ...plus });
const lieu = (commune, subdivision = '') => ({ commune, subdivision, departement: '', pays: '' });

Deno.test('noms : capitales ramenées, particules gardées', () => {
  assert.equal(nomPropre('SAINT-ÉLOI'), 'Saint-Éloi');
  assert.equal(nomPropre("de L'ISLE"), "de L'Isle");
});

Deno.test('années : une date non sûre est toujours marquée', () => {
  assert.equal(annees(p({ deces: 1801, deces_connu: true })), '1750 – 1801');
  assert.equal(annees(p({ signe_naissance: 'est' })), '~1750 – ?');
  assert.equal(annees(p({ signe_naissance: 'av', deces: 1801, signe_deces: 'ap' })), '<1750 – >1801');
  assert.equal(annees(p({ naissance: 1990, vivant: true })), 'n. 1990');
  assert.equal(naissance(p({ signe_naissance: 'b', lieu_naissance: 'Lyon' })), 'baptisée en 1750 à Lyon');
  assert.equal(naissance(p({ signe_naissance: 'est' })), 'naissance estimée vers 1750');
  assert.equal(vie(p({ sexe: '', deces: 1801 })), 'né(e) en 1750, mort(e) en 1801');
});

Deno.test('un même événement de deux fichiers n’apparaît qu’une fois, avec le lieu le plus précis', () => {
  const unis = reunir([e({ lieu: lieu('Lyon') }), e({ fichier: 2, lieu: lieu('Lyon', 'Croix-Rousse'), sources: ['acte'] })]);
  assert.deepEqual([unis.length, unis[0].fichiers, unis[0].lieu.subdivision, unis[0].sources], [1, [1, 2], 'Croix-Rousse', ['acte']]);
  assert.equal(reunir([e(), e({ fichier: 2, date_origine: '1751' })]).length, 2);
  assert.equal(reunir([e({ type: 'OCCU', valeur: 'Meunier' }), e({ type: 'OCCU', valeur: 'Meunier' })]).length, 2);  // même fichier : rien à réunir
  assert.deepEqual(metiers([e({ type: 'OCCU', valeur: 'Meunier' }), e({ type: 'OCCU', valeur: 'meunier' })]), ['meunier']);
});

Deno.test('désaccords : contradictions seulement, pas les précisions', () => {
  const fiche = (evenements, plus = {}) => ({ evenements, fiches: [1, 2].map((fichier) => ({ fichier, nom: 'MOREL', prenoms: 'Anne', sexe: 'F', retenus: [], ...plus[fichier] })) });
  assert.deepEqual(desaccords(fiche([e({ lieu: lieu('Lyon') }), e({ fichier: 2, lieu: lieu('Lyon', 'Vaise') })])), []);
  const [conflit] = desaccords(fiche([e(), e({ fichier: 2, date: '1751', date_origine: '1751' })], { 2: { retenus: ['BIRT'] } }));
  assert.deepEqual(conflit.valeurs.map((v) => v.affichee), [false, true]);
  assert.deepEqual(desaccords(fiche([], { 2: { prenoms: 'Anna' } })).map((c) => c.champ), ['prenoms']);
});

Deno.test('ordre de la vie, même sans date', () => {
  const ordre = ordonner([e({ type: 'DEAT', ordre: '' }), e({ type: 'MARR', ordre: '1775' }), e({ type: 'BIRT', ordre: '' })]).map((x) => x.type);
  assert.deepEqual(ordre, ['BIRT', 'MARR', 'DEAT']);
});
