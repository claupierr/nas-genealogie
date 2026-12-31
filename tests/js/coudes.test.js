// Traits coudés de la constellation (donnees/coudes.ts).
import assert from 'node:assert/strict';
import { lireCiel } from '../../page/src/donnees/ciel.ts';
import { DOUBLE, choisirCoudes, cleLien, trajet } from '../../page/src/donnees/coudes.ts';
import { sansCollision } from '../../page/src/donnees/etiquettes.ts';

const FORMES = [0, 1, DOUBLE, DOUBLE + 1, DOUBLE + 2];
const personne = (ref, ...parents) => ({ ref, branche: 1, parents });
const longueur = ([x1, y1], [x2, y2]) => Math.hypot(x2 - x1, y2 - y1);

Deno.test('coudes : seulement 0, 45 ou 90°, d’un bout à l’autre, dans le rectangle des deux bouts', () => {
  for (let i = 0; i < 48; i++) {
    const a = [12, -7], b = [12 + 90 * Math.cos(i * Math.PI / 24), -7 + 90 * Math.sin(i * Math.PI / 24)];
    for (const forme of FORMES) {
      const points = trajet(a, b, forme, 10, 20);
      assert.deepEqual([points[0], points.at(-1)], [a, b]);
      for (const [n, q] of points.slice(1).entries()) {
        const p = points[n], tours = Math.atan2(q[1] - p[1], q[0] - p[0]) / (Math.PI / 4);
        assert.ok(longueur(p, q) < 1e-9 || Math.abs(tours - Math.round(tours)) < 1e-6, `${i}, forme ${forme}`);
        for (const c of [0, 1]) assert.ok(q[c] > Math.min(a[c], b[c]) - 1e-9 && q[c] < Math.max(a[c], b[c]) + 1e-9);
      }
    }
    const [, u, v] = trajet(a, b, DOUBLE);  // trait d'un couple : ses enfants partent de son milieu
    for (const c of [0, 1]) assert.ok(Math.abs((u[c] + v[c]) / 2 - (a[c] + b[c]) / 2) < 1e-9);
  }
  for (const forme of FORMES) assert.ok(trajet([3, 3], [3, 3], forme).flat().every((v) => v === 3));  // au même endroit
});

// moi et son parent p ; autre : une troisième bulle, reliée à p.
const poser = (places) => {
  const ciel = lireCiel(personne('moi', personne('p', personne('autre'))), 'ascendants');
  for (const [k, [x, y]] of places.entries()) Object.assign(ciel.personnes[k], { x, y, r: 10 });
  return ciel;
};
const forme = (ciel, angle = 0) => { choisirCoudes(ciel, angle); return ciel.coudes.get(cleLien(0, [1])); };

Deno.test('coudes : le trait contourne une bulle, tourne deux fois si le coude serait caché, et suit la rotation', () => {
  assert.equal(forme(poser([[0, 0], [200, 100], [0, 400]])), 0);
  assert.equal(forme(poser([[0, 0], [200, 100], [100, 100]])), 1);   // l'oblique d'abord passerait sur l'autre
  assert.equal(forme(poser([[0, 0], [200, 100], [100, 0]])), 0);
  assert.equal(forme(poser([[0, 0], [200, 8], [0, 400]])), 0);       // trop peu d’écart pour deux virages
  assert.ok([0, 1].includes(forme(poser([[0, 0], [200, 200], [0, 400]]))));
  const cache = poser([[0, 0], [200, 16], [0, 400]]);
  for (const p of cache.personnes) p.r = 30;
  assert.equal(forme(cache), DOUBLE);
  const tourne = poser([[0, 0], [200, 100], [100, 100]]);
  assert.deepEqual([forme(tourne), forme(tourne, -Math.PI / 2), forme(tourne)], [1, 1, 1]);  // un quart de tour : les mêmes traits, tournés
});

Deno.test('noms : hors des traits s’il y a la place, sinon dessus, en version courte', () => {
  const nom = { versions: [{ places: [[0, 0], [0, 40]], l: 40, h: 40, textes: 4 }, { places: [[0, 0], [0, 40]], l: 40, h: 14, textes: 2 }] }, trait = (y) => ({ x: 0, y, r: 3 });
  const lire = (...traits) => sansCollision([nom], [], traits).map((g) => [g.textes, g.y]);
  assert.deepEqual(lire(), [[4, 0]]);
  assert.deepEqual(lire(trait(0)), [[4, 40]]);
  assert.deepEqual(lire(trait(0), trait(55)), [[2, 40]]);
  assert.deepEqual(lire(trait(0), trait(40)), [[2, 0]]);
  assert.deepEqual(sansCollision([nom], [{ x: 0, y: 0, r: 5 }, { x: 0, y: 40, r: 5 }], [trait(0)]), []);  // jamais sur une bulle
});
