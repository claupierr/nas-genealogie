// Couleurs d'une lignée (donnees/coloration.js, donnees/jet.js), tailles (donnees/tailles.js) et repère tourné (noyau/repere.js).
import assert from 'node:assert/strict';
import { Attraction } from '../../web/js/donnees/attraction.js';
import { lireCiel } from '../../web/js/donnees/ciel.js';
import { RANGS, VARIABLES, colorer } from '../../web/js/donnees/coloration.js';
import { contraste, jet } from '../../web/js/donnees/jet.js';
import { dimensionner } from '../../web/js/donnees/tailles.js';
import { auPlusCourt, versEcran, versSurface, vueSur } from '../../web/js/noyau/repere.js';

const personne = (ref, plus = {}) => ({ ref, prenoms: ref, ...plus });
const lignee = (ref, n) => personne(ref, n ? { parents: [lignee(`${ref}p`, n - 1), lignee(`${ref}m`, n - 1)] } : {});
const proche = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ${b}`);

Deno.test('branche familiale : un grand-parent et toute son ascendance ; père et mère chacun sa couleur, centre à part', () => {
  const { de, legende } = colorer('branche', { centre: lignee('', 4) }, 'ascendants');
  assert.deepEqual(['', 'p', 'm', 'pp', 'pm', 'mp', 'mm', 'mpmm'].map((ref) => de({ ref })), ['gris', 'pere', 'mere', 'branche-1', 'branche-2', 'branche-3', 'branche-4', 'branche-3']);
  assert.deepEqual(legende.classes.map(([c]) => c), ['pere', 'mere', 'branche-1', 'branche-2', 'branche-3', 'branche-4', 'gris']);
  const sansMere = { centre: personne('', { parents: [lignee('p', 2), null] }) };
  assert.deepEqual(colorer('branche', sansMere).legende.classes.map(([c]) => c), ['pere', 'branche-1', 'branche-2', 'gris']);
});

Deno.test('branche familiale : ancêtre par deux chemins, le plus court ; boucle dans les données', () => {
  const g = personne('g'), pp = personne('pp', { parents: [personne('x', { parents: [g, null] }), null] }), mm = personne('mm', { parents: [g, null] });
  g.parents = [pp, null];
  const { de } = colorer('branche', { centre: personne('', { parents: [personne('p', { parents: [pp, null] }), personne('m', { parents: [null, mm] })] }) });
  assert.equal(de({ ref: 'g' }), 'branche-4');
});

Deno.test('descendants : une couleur par enfant ; conjoints avec leur famille ; lien : un côté chacun', () => {
  const petit = personne('petit'), bru = personne('bru'), a = personne('a', { couples: [{ conjoint: bru, enfants: [petit] }] }), b = personne('b');
  const centre = personne('c', { couples: [{ conjoint: personne('e'), enfants: [a] }, { conjoint: null, enfants: [b] }] });
  for (const sens of ['descendants', null]) {  // sans grands-parents connus, les descendants d'eux-mêmes
    const { de, legende } = colorer('branche', { centre }, sens);
    assert.deepEqual(['a', 'petit', 'bru', 'b', 'c', 'e'].map((ref) => de({ ref })), ['domaine-1', 'domaine-1', 'domaine-1', 'domaine-2', 'gris', 'gris']);
    assert.deepEqual(legende.classes.map(([, nom]) => nom), ['a', 'b', 'Proches']);
  }
  const commun = personne('commun'), un = personne('un', { parents: [commun, null] }), deux = personne('deux', { parents: [null, personne('x', { parents: [commun, null] })] });
  assert.deepEqual([un, deux, { ref: 'x' }, commun].map(colorer('branche', { bouts: [un, deux] }).de), ['pere', 'mere', 'mere', 'gris']);
});

Deno.test('nombres : gradient continu sur toute la lignée, valeur folle ramenée au bout, inconnu à part', () => {
  const parents = Array.from({ length: 100 }, (_, k) => personne(`${k}`, { duree: 20 + (k % 61) }));
  parents.push(personne('fou', { duree: 400 }));
  const centre = parents.reduceRight((suite, p) => Object.assign(p, { parents: [suite, null] }), null);  // l'un au-dessus de l'autre
  const { de, legende } = colorer('duree', { centre });
  assert.deepEqual([de({ duree: null }), de({}), de({ duree: 400 }), de({ duree: 0 })], [null, null, `jet-${RANGS}`, 'jet-0']);
  assert.equal(legende.graduations.at(-1)[1].split(' ')[1], 'ans');
  assert.ok(legende.graduations.every(([part], k, t) => part >= 0 && part <= 1 && (!k || part > t[k - 1][0])) && legende.graduations.length <= 7);
  const { de: cran, legende: crans } = colorer('generation', { centre: lignee('', 5) });
  assert.deepEqual([cran({ ref: '' }), cran({ ref: 'ppppp' }), crans.graduations.length], ['jet-0', `jet-${RANGS}`, 6]);
  for (const [cle] of VARIABLES) colorer(cle, { centre: personne('seul') });  // personne d'autre : aucune erreur
  assert.deepEqual([{ domaine: 'Transport' }, { domaine: 'Autres métiers' }, { domaine: null }].map(colorer('domaine', { centre }).de), ['domaine-3', 'gris', null]);
});

Deno.test('jet : du bleu au rouge, toujours détaché du fond', () => {
  for (const sombre of [false, true]) for (let k = 0; k <= RANGS; k++) assert.ok(contraste(jet(k / RANGS, sombre), sombre) >= 1.99, `${k} ${sombre}`);
  const [debut, fin] = [jet(0.1), jet(0.95)];
  assert.ok(debut[2] > debut[0] && fin[0] > fin[2]);
});

Deno.test('tailles : selon ceux qui sont au-delà, chacun compté une fois ; bulles jamais superposées, même grandes', () => {
  const g = personne('g'), ciel = lireCiel(personne('', { parents: [personne('p', { parents: [g, null] }), personne('m', { parents: [g, null] })] }), 'ascendants');
  dimensionner(ciel, { bulle: [8, 80], trait: [1, 12] });
  assert.deepEqual(ciel.personnes.map((p) => p.n), [3, 1, 1, 0]);
  assert.deepEqual([ciel.personnes[0].r, ciel.personnes[3].r, ciel.personnes[0].trait, ciel.personnes[3].trait], [80, 8, 12, 1]);
  for (const bulle of [[8, 80], [30, 240]]) {
    const grand = lireCiel(lignee('r', 8), 'ascendants');
    dimensionner(grand, { bulle, trait: [1, 12] });
    const forces = new Attraction(grand);
    while (forces.avancer(Infinity));
    const ps = grand.personnes;
    for (let i = 0; i < ps.length; i++) for (let j = 0; j < i; j++) assert.ok(Math.hypot(ps[i].x - ps[j].x, ps[i].y - ps[j].y) >= ps[i].r + ps[j].r - 0.5, `${bulle} : ${i} et ${j}`);
  }
});

Deno.test('repère tourné : aller et retour, point visé sous le doigt', () => {
  const vue = vueSur([30, -12], [200, 100], 1.7, 2.1);
  versEcran(vue, 30, -12).forEach((v, i) => proche(v, [200, 100][i]));
  versSurface(vue, ...versEcran(vue, 5, 9)).forEach((v, i) => proche(v, [5, 9][i]));
  proche(auPlusCourt(3 * Math.PI / 2), -Math.PI / 2);
});
