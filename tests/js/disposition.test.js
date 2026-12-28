// Arbre sablier : lecture de la réponse du serveur (donnees/sablier.ts) et géométrie (donnees/disposition.ts).
import assert from 'node:assert/strict';
import { disposer, ranger } from '../../page/src/donnees/disposition.ts';
import { lireSablier } from '../../page/src/donnees/sablier.ts';

const carte = { l: 100, h: 60, centrale: 130, ecart: 10 };
const options = (plus = {}) => ({ conjoints: true, fratries: true, carte, pas: 110, proches: [3, 2], ...plus });
const de = ({ cartes }, ref) => cartes.find((c) => c.personne?.ref === ref);
const bord = (c, sens) => c.x + sens * c.l / 2;

// Par rangée : rapide même sur des milliers de cartes.
function sansChevauchement({ cartes }) {
  const rangees = Map.groupBy([...cartes].sort((a, b) => a.y - b.y || a.x - b.x), (c) => c.y);
  for (const r of rangees.values()) for (const [k, c] of r.entries()) if (k) assert.ok(bord(c, -1) - bord(r[k - 1], 1) > -1e-6, `${r[k - 1].cle} et ${c.cle} se chevauchent`);
  const ys = [...rangees.keys()];
  for (const [k, y] of ys.entries()) if (k) assert.ok(y - ys[k - 1] >= carte.h);
}

// Ascendance complète sur n générations, enfants et petits-enfants, deux unions, frères de part et d'autre.
function famille(generations, enfants, petits, sexe = 'M') {
  const creer = (ref, plus) => ({ ref, sexe: 'M', naissance: 1900, ...plus });
  const monter = (ref, g, plus) => creer(ref, { parents: g ? [monter(`${ref}p`, g - 1), monter(`${ref}m`, g - 1, { sexe: 'F' })] : undefined, ...plus });
  const couple = (nom, n, conjoint, suite) => ({ conjoint: creer(`x${nom}`, { sexe: conjoint }), enfants: Array.from({ length: n }, (_, k) => {
    const s = k % 2 ? 'F' : 'M';
    return creer(`${nom}.${k}`, { sexe: s, couples: suite ? [couple(`${nom}.${k}`, suite, s === 'F' ? 'M' : 'F')] : undefined });
  }) });
  const autre = sexe === 'F' ? 'M' : 'F';
  return monter('c', generations, { sexe, couples: [couple('u1', enfants, autre, petits), couple('u2', 3, autre)],
    fratrie: [creer('aine', { naissance: 1895 }), creer('cadet', { naissance: 1905 }), creer('benjamin', { naissance: 1910 })] });
}

Deno.test('toutes les générations sont placées, sans chevauchement', () => {
  for (const [g, e, q] of [[0, 0, 0], [11, 0, 0], [5, 4, 2], [2, 60, 40]]) for (const sexe of ['M', 'F']) {
    for (const plus of [{}, { conjoints: false }, { fratries: false }]) {
      const d = disposer(famille(g, e, q, sexe), options(plus));
      sansChevauchement(d);
      assert.equal(d.cartes.filter((c) => c.generation < 0).length, 2 ** (g + 1) - 2);
      assert.equal(d.cartes.filter((c) => c.generation === 2 && !c.accolee).length, e * q);
    }
  }
});

Deno.test('couple : un seul bloc, le père à gauche, la mère à droite, un lien vers leur enfant', () => {
  const d = disposer(famille(6, 4, 2), options());
  for (const c of d.cartes.filter((x) => x.role === 'père')) {
    const mere = d.cartes.find((x) => x.role === 'mère' && x.suite === c.suite);
    assert.ok(Math.abs(bord(c, 1) - bord(mere, -1)) < 1e-6 && c.y === mere.y);
    assert.deepEqual([c.cote, mere.cote], ['gauche', 'droite']);
    const lien = d.liens.filter((l) => l.bas === c.suite && (l.haut === c || l.haut === mere));
    assert.deepEqual(lien.map((l) => [l.haut, l.dx]), [[c, carte.l / 2]]);
  }
  const [fils, bru, fille, gendre] = ['u1.0', 'xu1.0', 'u1.1', 'xu1.1'].map((r) => de(d, r));
  assert.ok(Math.abs(bord(fils, 1) - bord(bru, -1)) < 1e-6 && Math.abs(bord(gendre, 1) - bord(fille, -1)) < 1e-6);
});

Deno.test('deux unions : les conjoints accolés, chaque lien part de la bonne union', () => {
  for (const sexe of ['M', 'F']) {
    const d = disposer(famille(1, 2, 0, sexe), options()), sens = sexe === 'F' ? -1 : 1, [c, x1, x2] = ['c', 'xu1', 'xu2'].map((r) => de(d, r));
    assert.deepEqual([x1.x, x2.x], [sens * 115, sens * 215]);
    assert.equal(x1.cote, 'milieu');
    const depart = (ref) => { const l = d.liens.find((v) => v.bas === de(d, ref)); return [l.haut, l.dx]; };
    assert.deepEqual(depart('u1.0'), [c, sens * 65]);
    assert.deepEqual(depart('u2.0'), [x2, 0]);
  }
});

Deno.test('les liens d’une même rangée ne se croisent pas', () => {
  for (const sexe of ['M', 'F']) {
    const { liens } = disposer(famille(6, 7, 3, sexe), options({ fratries: false }));
    for (const r of Map.groupBy(liens, (l) => `${l.haut.y} ${l.bas.y}`).values()) {
      r.sort((a, b) => a.haut.x + a.dx - b.haut.x - b.dx || a.bas.x - b.bas.x);
      for (let k = 1; k < r.length; k++) assert.ok(r[k].bas.x > r[k - 1].bas.x);
    }
  }
});

Deno.test('centre à l’origine, parents au-dessus, enfants en dessous, aînés à gauche ; générations proches serrées', () => {
  const d = disposer(famille(9, 2, 0), options()), [c, p, m, enfant, aine, cadet, benjamin] = ['c', 'cp', 'cm', 'u1.0', 'aine', 'cadet', 'benjamin'].map((r) => de(d, r));
  assert.deepEqual([c.x, c.y, p.x, m.x], [0, 0, -50, 50]);
  assert.ok(p.y < 0 && enfant.y > 0 && aine.x < 0 && cadet.x > de(d, 'xu2').x && benjamin.x > cadet.x);
  assert.ok(d.proche.x2 - d.proche.x1 < 1200 && d.cadre.x2 - d.cadre.x1 > 50000);
});

Deno.test('un parent inconnu garde sa place ; deux inconnus n’encombrent pas', () => {
  const { cartes } = disposer({ ref: 'c', parents: [{ ref: 'a', parents: [null, null] }, null] }, options());
  assert.deepEqual(cartes.map((c) => [c.cle, c.places]), [['c#0', 1], ['a#0', 1], ['inconnu#c#0', 1]]);
});

Deno.test('implexe : l’ancêtre en double est dessiné à chaque place, avec son repère', () => {
  const z = { ref: 'z' }, d = disposer({ ref: 'c', parents: [{ ref: 'a', parents: [z, null] }, { ref: 'b', parents: [z, null] }] }, options());
  assert.deepEqual(d.cartes.filter((c) => c.personne === z).map((c) => [c.cle, c.places]), [['z#0', 2], ['z#1', 2]]);
});

Deno.test('une boucle dans les données ne bloque pas le dessin', () => {
  const c = { ref: 'c' }, a = { ref: 'a', parents: [c, null], couples: [{ conjoint: null, enfants: [c] }] };
  Object.assign(c, { parents: [a, null], couples: [{ conjoint: null, enfants: [a] }] });
  const d = disposer(c, options());
  sansChevauchement(d);
  assert.equal(d.cartes.length, 7);  // c ; au-dessus : a et c, chacun près d'un inconnu ; en dessous : a et c
});

Deno.test('ranger : à leur place s’ils ne se gênent pas, sinon groupés autour de leur milieu', () => {
  const places = (cibles) => { const blocs = cibles.map((cible) => ({ cible, largeur: 100 })); ranger(blocs, 50); return blocs.map((b) => b.x); };
  assert.deepEqual(places([-200, 0, 300]), [-200, 0, 300]);
  assert.deepEqual(places([0, 0, 500]), [-50, 50, 500]);
  assert.deepEqual(places([0, 10, 10, 10]).map((x) => Math.round(x * 10) / 10), [-142.5, -42.5, 57.5, 157.5]);
});

Deno.test('réponse du serveur : les rangs deviennent des personnes', () => {
  const c = lireSablier({ champs: ['ref'], personnes: [['c'], ['a'], ['x'], ['e'], ['f']], parents: [[0, 1, null], [1, null, null]], couples: [[0, 2, [3]], [0, null, []]], fratrie: [4] });
  assert.deepEqual([c.parents[0].ref, c.parents[1], c.couples[0].conjoint.ref, c.couples[0].enfants[0].ref, c.couples[1], c.fratrie[0].ref], ['a', null, 'x', 'e', { conjoint: null, enfants: [] }, 'f']);
});

Deno.test('fratrie : reliée au centre, sans en prendre l’aspect', () => {
  const d = disposer(famille(1, 0, 0), options());
  assert.deepEqual(d.cartes.filter((c) => c.centrale).map((c) => c.cle), ['c#0']);
});
