// Cercles des naissances et des décès (donnees/anneaux.ts).
import assert from 'node:assert/strict';
import { basculerFait, faitsMontres, partager } from '../../page/src/donnees/anneaux.ts';

Deno.test('surface proportionnelle au total, parts qui se suivent, lieu sans événement absent', () => {
  const [a, b, c, d] = partager([{ naissance: 75, deces: 25 }, { naissance: 0, deces: 25 }, { naissance: 0, deces: 0 }, { naissance: 1, deces: 0 }], ['naissance', 'deces'], [0, 40]);
  assert.deepEqual([a.n, a.r, b.r, c.r, c.parts], [100, 40, 20, 0, []]);
  assert.deepEqual(a.parts.map(([f, debut, fin]) => [f, debut, fin].map((x) => (typeof x === 'number' ? Math.round(x / Math.PI * 180) : x))), [['naissance', -90, 180], ['deces', 180, 270]]);
  assert.deepEqual([b.parts.length, d.parts.length], [1, 1]);
  assert.ok(partager([{ naissance: 9, deces: 1 }, { naissance: 1, deces: 0 }], ['naissance', 'deces'], [30, 10]).every(({ r }) => r === 30));  // minimum au-delà du maximum
});

Deno.test('un seul fait : tailles recalculées ; légende', () => {
  const [a, b] = partager([{ naissance: 75, deces: 25 }, { naissance: 0, deces: 100 }], ['deces'], [0, 40]);
  assert.deepEqual([a.n, a.r, b.r, a.parts.length], [25, 20, 40, 1]);
  assert.deepEqual([faitsMontres(null), faitsMontres('deces'), faitsMontres('autre')], [['naissance', 'deces'], ['deces'], ['naissance', 'deces']]);
  assert.deepEqual([basculerFait(['naissance', 'deces'], 'naissance'), basculerFait(['deces'], 'naissance'), basculerFait(['deces'], 'deces')], ['deces', null, null]);  // le dernier : les deux
});
