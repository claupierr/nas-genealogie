// Carte des migrations (donnees/migrations.ts) : regroupements, période, courbes.
import assert from 'node:assert/strict';
import { cercleSous } from '../../page/src/noyau/repere.ts';
import { courbe, essentiel, grouper, lireMigrations, mercator, rassembler } from '../../page/src/donnees/migrations.ts';

const LIBRE = { branche: null, de: null, a: null };
// Lyon et Villeurbanne (voisines), Paris ; trajets de deux branches
const donnees = lireMigrations({ champs_personne: ['ref', 'branche'], personnes: [['a', 1], ['b', 2]], champs_site: ['cle', 'commune', 'latitude', 'longitude'],
  sites: [['l', 'Lyon', 45.75, 4.85], ['v', 'Villeurbanne', 45.77, 4.88], ['p', 'Paris', 48.85, 2.35]], champs_trajet: ['personne', 'de', 'a', 'annee', 'signe'],
  trajets: [[0, 0, 2, 1800, ''], [0, 1, 2, 1810, ''], [1, 2, 0, 1820, 'v'], [1, 0, 1, 1830, '']], champs_compte: ['site', 'annee', 'branche', 'type', 'n'],
  comptes: [[0, 1790, 1, 'naissance', 3], [1, 1795, 1, 'deces', 1], [2, 1825, 2, '', 2]], absents: {} });
const groupes = (zoom) => grouper(donnees.sites, 512 * 2 ** zoom, 26);

Deno.test('mercator : Greenwich et l’équateur au centre', () => {
  const { x, y } = mercator(0, 0);
  assert.ok(Math.abs(x - 0.5) < 1e-9 && Math.abs(y - 0.5) < 1e-9);
  assert.ok(mercator(48, 2).y < mercator(45, 2).y);
});

Deno.test('lieux voisins réunis de loin, distincts de près', () => {
  assert.deepEqual(groupes(4).groupes.map((g) => [g.nom, g.sites.length]), [['Lyon', 2], ['Paris', 1]]);
  assert.equal(groupes(11).groupes.length, 3);
});

Deno.test('période : trajets identiques réunis, aller et retour distincts, filtres', () => {
  const g = groupes(4), lire = (a, f = LIBRE) => rassembler(donnees, g, { ...f, a });
  assert.deepEqual(lire(1799).reunis, []);
  assert.deepEqual(lire(1810).reunis.map((t) => [t.de.nom, t.a.nom, t.n, t.annee]), [['Lyon', 'Paris', 2, 1810]]);
  assert.deepEqual([lire(1830), lire(null)].map((r) => r.reunis.length), [2, 2]);
  const deux = { ...donnees, trajets: donnees.trajets.map((t, k) => (k === 1 ? { ...t, personne: { ref: 'b', branche: 2 } } : t)) };
  assert.equal(rassembler(deux, g, { ...LIBRE, a: 1810 }).reunis[0].n, 2);  // même trajet dans deux fichiers : une seule flèche
  assert.equal(lire(1830).passes.length, 4);  // Lyon → Villeurbanne est compté, sans flèche à ce zoom
  assert.equal(lire(1830, { ...LIBRE, branche: 2 }).passes.length, 2);
  assert.equal(lire(1815, { ...LIBRE, de: 1805 }).passes.length, 1);
  assert.deepEqual([lire(1810).effectifs[0].naissance, lire(1810).effectifs[0].deces, lire(1810).effectifs[1].total, lire(1830).effectifs[1].total], [3, 1, 0, 2]);
});

Deno.test('courbe arrêtée au bord du cercle ; cercle sous le doigt ; cadre sans les lieux isolés', () => {
  const b = { x: 100, y: 0 }, c = courbe({ x: 0, y: 0 }, b, 10);
  assert.ok(Math.abs(Math.hypot(c.x - b.x, c.y - b.y) - 12) < 1e-9);
  const cercles = [{ x: 0, y: 0, r: 5 }, { x: 30, y: 0, r: 5 }];
  assert.equal(cercleSous(cercles, 22, 0, 10), cercles[1]);
  assert.equal(cercleSous(cercles, 100, 0, 10), null);
  const points = [...Array(99)].map(() => ({ latitude: 45, longitude: 5 }));
  assert.deepEqual(essentiel([...points, { latitude: -20, longitude: 60 }]), [[5, 45], [5, 45]]);
});
