// Noms et dates (noyau/format.ts), réunion et désaccords des événements (donnees/evenements.ts).
import assert from 'node:assert/strict';
import { direAge, direDemi, direFratrie } from '../../page/src/donnees/fiche.ts';
import { annees, direMetier, naissance, nomPropre, pourcentage, vie } from '../../page/src/noyau/format.ts';
import { direLien } from '../../page/src/donnees/parente.ts';
import { desaccords, metiers, ordonner, reunir } from '../../page/src/donnees/evenements.ts';

const p = (plus) => ({ sexe: 'F', naissance: 1750, signe_naissance: '', lieu_naissance: '', deces: null, signe_deces: '', deces_connu: false, vivant: false, ...plus });
const e = (plus) => ({ type: 'BIRT', valeur: '', fichier: 1, couple: null, date: '1750', date_origine: '1750', ordre: '1750-01-01', lieu: null, notes: [], sources: [], temoins: [], ...plus });
const lieu = (commune, subdivision = '') => ({ commune, subdivision, departement: '', pays: '' });

Deno.test('noms : capitales ramenées, particules gardées', () => {
  assert.equal(nomPropre('SAINT-ÉLOI'), 'Saint-Éloi');
  assert.equal(nomPropre("de L'ISLE"), "de L'Isle");
});

Deno.test('métier : une majuscule en tête, les sigles gardés', () => {
  assert.deepEqual(['ingénieur principal SNCF', 'LABOUREUR', 'élagueur'].map(direMetier), ['Ingénieur principal SNCF', 'Laboureur', 'Élagueur']);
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

Deno.test('petites parts : deux décimales, jamais un faux zéro', () => {
  assert.deepEqual([1 / 4, 1 / 8, 1 / 16, 1 / 256, 1 / 4096, 1 / 8192, 1 / 16384, 1 / 524288].map(pourcentage), ['25,00 %', '12,50 %', '6,25 %', '0,39 %', '0,02 %', '0,01 %', '< 0,01 %', '< 0,01 %']);
});

Deno.test('fratrie : combien, et combien ont dépassé 5 ans ; demi-frères par l’un ou l’autre', () => {
  assert.deepEqual([[7, 4], [7, 1], [7, 7], [7, 0], [1, 1], [1, 0]].map(([n, s]) => direFratrie(n, s)),
    ['7, dont 4 ont dépassé 5 ans', '7, dont 1 a dépassé 5 ans', '7, tous ont dépassé 5 ans', '7, aucun n’a dépassé 5 ans', '1, a dépassé 5 ans', '1, n’a pas dépassé 5 ans']);
  assert.deepEqual([['F', 0], ['F', 1], ['M', 2]].map(([sexe, communs]) => direDemi({ sexe, communs })), ['', 'demi-sœur par le père', 'demi-frère par la mère']);
});

Deno.test('âge : exact au jour près si les deux dates le disent, sinon « env. » ; rien sur une borne ou une estimation', () => {
  const de = (ne, mort, plus = {}) => p({ naissance: Number(ne.slice(-4)), deces: mort && Number(mort.slice(-4)), evenements: [e({ date: ne, ordre: plus.ne ?? '' }), ...(mort ? [e({ type: 'DEAT', date: mort, ordre: plus.mort ?? '' })] : [])], ...plus });
  const jours = { ne: '1750-06-15', mort: '1801-06-14' };
  assert.equal(direAge(de('15 juin 1750', '14 juin 1801', jours)), '50 ans');
  assert.equal(direAge(de('15 juin 1750', '15 juin 1801', { ...jours, mort: '1801-06-15' })), '51 ans');
  assert.equal(direAge(de('1750', '14 juin 1801', jours)), 'env. 51 ans');
  assert.equal(direAge(de('1er mars 1750', '2 mars 1750', { ne: '1750-03-01', mort: '1750-03-02' })), 'moins d’un an');
  assert.equal(direAge(de('15 juin 1990', null, { ne: '1990-06-15', vivant: true }), '2027-01-01'), '36 ans');
  const mai = { ne: '1990-05-01', vivant: true };  // le mois seul : avant l'anniversaire, après
  assert.deepEqual(['2027-01-02', '2027-06-01'].map((jour) => direAge(de('mai 1990', null, mai), jour)), ['env. 36 ans', 'env. 37 ans']);
  assert.equal(direAge(de('1750', null)), null);
  for (const signe of ['av', 'ap', 'est']) assert.equal(direAge(de('1750', '1801', { signe_naissance: signe })), null);
});

Deno.test('lien : ce que l’une est pour l’autre, avec son article', () => {
  const b = { sexe: 'F', prenoms: 'Marie Anne', nom: 'FABRE' }, a = { sexe: 'M', prenoms: 'Paul', nom: 'BLANC' }, rose = { sexe: 'F', prenoms: 'Rose', nom: 'IDE' };
  assert.equal(direLien(b, { etapes: [{ lien: 'femme', personne: a }, { lien: 'cousin', personne: rose }] }), 'Marie est la femme de Paul Blanc, cousin de Rose Ide');
  assert.equal(direLien(b, { etapes: [{ lien: 'arrière-grand-mère', personne: a }] }), 'Marie est l’arrière-grand-mère de Paul Blanc');
  assert.equal(direLien(a, { etapes: [{ lien: 'mari', personne: b }] }), 'Paul est le mari de Marie Fabre');
});
