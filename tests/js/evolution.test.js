// Graphes d'évolution sans page (donnees/evolution.js) : axes, bandes, textes.
import assert from 'node:assert/strict';
import { dire, disposer, graduer, reperes } from '../../web/js/donnees/evolution.js';

const p = (tranche, valeur, bas = null, haut = null, n = 9) => ({ tranche, valeur, bas, haut, n });

Deno.test('axe : de zéro à un compte rond, cinq repères au plus', () => {
  assert.deepEqual([0, 3, 7, 31, 78, 100].map((v) => graduer(v)), [[1, 1], [1, 3], [2, 8], [10, 40], [20, 80], [25, 100]].map(([pas, sommet]) => ({ pas, sommet })));
});

Deno.test('années : écart selon la longueur', () => {
  assert.deepEqual(reperes(1850, 1900), [1850, 1875, 1900]);
  assert.deepEqual(reperes(1775, 1925), [1800, 1850, 1900]);
  assert.deepEqual(reperes(1625, 2025), [1700, 1800, 1900, 2000]);
});

Deno.test('bande : coupée où l’étendue est inconnue ou la période vide', () => {
  const { de, a, bandes, sommet } = disposer([p(1700, 50, 30, 71), p(1725, 52, 31, 70), p(1750, 90), p(1775, 60, 40, 72), p(1825, 61, 40, 75)]);
  assert.deepEqual([de, a, sommet], [1700, 1850, 100]);
  assert.deepEqual(bandes.map((b) => b.map((q) => q.tranche)), [[1700, 1725], [1775], [1825]]);
});

Deno.test('texte d’un point', () => {
  assert.deepEqual(dire(p(1700, 61, 40, 78, 19), { unite: 'an', qui: 'personne' }), ['Médiane : 61 ans', '70 % entre 40 et 78 ans', '19 personnes']);
  assert.deepEqual(dire(p(1700, 1, null, null, 1), { unite: 'enfant', qui: 'couple' }), ['Médiane : 1 enfant', '1 couple']);
  assert.deepEqual(dire(p(1700, 33.3, null, null, 3), { qui: 'enfant', taux: 'morts avant 5 ans' }), ['33,3 % morts avant 5 ans', '3 enfants']);
});
