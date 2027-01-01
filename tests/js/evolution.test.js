// Graphes d'évolution sans page (donnees/evolution.ts) : axes, bandes, textes.
import assert from 'node:assert/strict';
import { decouper, dire, direParts, disposer, empiler, graduer, reperes, toucher } from '../../page/src/donnees/evolution.ts';

const p = (tranche, valeur, bas = null, haut = null, n = 9) => ({ tranche, valeur, bas, haut, n });

Deno.test('axe : de zéro à un compte rond, cinq repères au plus', () => {
  assert.deepEqual([0, 3, 7, 31, 78, 100].map((v) => graduer(v)), [[1, 1], [1, 3], [2, 8], [10, 40], [20, 80], [25, 100]].map(([pas, sommet]) => ({ pas, sommet })));
});

Deno.test('années : écart selon la longueur', () => {
  assert.deepEqual(reperes(1850, 1900), [1850, 1900]);
  assert.deepEqual(reperes(1775, 1925), [1800, 1850, 1900]);
  assert.deepEqual(reperes(1625, 2025), [1700, 1800, 1900, 2000]);
});

Deno.test('bande : coupée où l’étendue est inconnue ou la période vide', () => {
  const { de, a, bandes, sommet } = disposer([p(1700, 50, 30, 71), p(1710, 52, 31, 70), p(1720, 90), p(1730, 60, 40, 72), p(1750, 61, 40, 75)]);
  assert.deepEqual([de, a, sommet], [1700, 1800, 100]);
  assert.deepEqual(bandes.map((b) => b.map((q) => q.tranche)), [[1700, 1710], [1730], [1750]]);
});

Deno.test('texte d’un point', () => {
  assert.deepEqual(dire(p(1700, 61, 40, 78, 19), { unite: 'an', qui: 'personne' }), ['Médiane : 61 ans', '70 % entre 40 et 78 ans', '19 personnes']);
  assert.deepEqual(dire(p(1700, 1, null, null, 1), { unite: 'enfant', qui: 'couple' }), ['Médiane : 1 enfant', '1 couple']);
  assert.deepEqual(dire(p(1700, 33.3, null, null, 3), { qui: 'enfant', taux: 'morts avant 5 ans' }), ['33,3 % morts avant 5 ans', '3 enfants']);
});

Deno.test('aires : parts empilées jusqu’à 100 %, coupées à une période vide ; valeur touchée', () => {
  const points = [{ tranche: 1700, n: 4, parts: { a: 1, c: 3 } }, { tranche: 1710, n: 2, parts: { c: 1, a: 1 } }, { tranche: 1730, n: 1, parts: { c: 1 } }];
  const { de, a, valeurs, suites } = empiler(points, ['c', 'b', 'a']);
  assert.deepEqual([de, a, valeurs, suites.map((s) => s.map((q) => q.tranche))], [1700, 1780, ['c', 'a'], [[1700, 1710], [1730]]]);
  assert.deepEqual([...suites[0][0].etages], [['c', [0, 75]], ['a', [75, 100]]]);
  assert.deepEqual([toucher(suites[0], 0, 0.5, 74), toucher(suites[0], 0, 0.5, 76), toucher(suites[0], 0, 1, 70), toucher(suites[0], 0, 0, 74)], ['c', 'a', 'a', 'c']);
  assert.deepEqual([toucher(suites[1], 0, 0.9, 100), toucher(suites[1], 0, 0.9, 101)], ['c', undefined]);
  assert.deepEqual(direParts(points[0], 'personne'), ['c : 75 % (3)', 'a : 25 % (1)', '4 personnes']);
});

Deno.test('courbe : en tirets où il y a peu de valeurs, et par-dessus une période absente', () => {
  const p = (tranche, n) => ({ tranche, n, valeur: 1, bas: null, haut: null }), dire = (points) => decouper(points).map(({ sur, suite }) => [sur, suite.map((q) => q.tranche)]);
  assert.deepEqual(dire([p(1700, 9), p(1710, 9), p(1720, 2), p(1730, 9), p(1740, 9), p(1760, 9)]), [[true, [1700, 1710]], [false, [1710, 1720, 1730]], [true, [1730, 1740]], [false, [1740, 1760]]]);
  assert.deepEqual([dire([p(1700, 9)]), dire([p(1700, 2)]), dire([])], [[[true, [1700]]], [[false, [1700]]], []]);
});
