// Arbre sablier : lecture de la réponse du serveur (donnees/sablier.ts) et géométrie (donnees/disposition.ts).
import assert from 'node:assert/strict';
import { disposer, lignesDeMetier, ranger } from '../../page/src/donnees/disposition.ts';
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

// Chaque ascendant, jusqu'à la génération donnée, a deux frères ; `petits` enfants à chacun, jusqu'aux cousins.
function avecCousins(centre, degre, petits = 2) {
  const noeud = (ref, g) => ({ personne: { ref, sexe: 'M' }, enfants: g ? Array.from({ length: petits }, (_, k) => noeud(`${ref}.${k}`, g - 1)) : [] }), fratries = [];
  let ascendants = [centre];
  for (let generation = 1; generation <= degre; generation++) {
    ascendants = ascendants.flatMap((p) => p.parents ?? []);
    for (const ascendant of ascendants) fratries.push({ ascendant, generation, communs: 0, membres: ['x', 'y'].map((k) => noeud(`${ascendant.ref}-${k}`, generation)) });
  }
  return { ...centre, cousins: { nombres: [], fratries } };
}

Deno.test('cousins : sur la rangée du centre, sans chevauchement à aucun degré ; les couples restent accolés, le reste de l’arbre est le même', () => {
  const seul = disposer(famille(6, 2, 1), options());
  for (const fratries of [true, false]) for (let degre = 1; degre <= 5; degre++) {
    const d = disposer(avecCousins(famille(6, 2, 1), degre), options({ fratries }));
    sansChevauchement(d);
    const attendus = Array.from({ length: degre }, (_, k) => 2 ** (k + 1) * 2 * 2 ** (k + 1)).reduce((a, b) => a + b), cousins = d.cartes.filter((c) => c.collateral && c.generation === 0);
    assert.equal(cousins.length, attendus);
    assert.ok(cousins.every((c) => c.y === 0 && (c.x < 0) === c.personne.ref.startsWith('cp')), 'côté du père à gauche, de la mère à droite');
    for (const c of d.cartes.filter((x) => x.role === 'père')) assert.ok(Math.abs(bord(c, 1) - bord(d.cartes.find((x) => x.role === 'mère' && x.suite === c.suite), -1)) < 1e-6);
    // un lien pour chacun, d'un oncle ou du couple des parents communs
    for (const c of d.cartes.filter((x) => x.collateral)) {
      const [lien, ...autres] = d.liens.filter((l) => l.bas === c);
      assert.equal(autres.length, 0);
      const parent = c.personne.ref.split('.').slice(0, -1).join('.');
      if (parent) assert.deepEqual([lien.haut.personne.ref, lien.dx, lien.sautees], [parent, 0, 0]);
      else assert.deepEqual([lien.haut.personne.ref, lien.dx, lien.sautees], [`${c.personne.ref.split('-')[0]}p`, carte.l / 2, 0]);
    }
    if (fratries) assert.deepEqual(d.cartes.filter((c) => !c.collateral).map((c) => c.cle).sort(), seul.cartes.map((c) => c.cle).sort());
    assert.deepEqual(d.cartes.filter((c) => c.generation > 0).map((c) => [c.cle, c.x, c.y]), seul.cartes.filter((c) => c.generation > 0).map((c) => [c.cle, c.x, c.y]));
    const rangees = new Set(d.cartes.map((c) => c.y));
    assert.equal(rangees.size, 9);  // aucune rangée de plus
  }
});

Deno.test('cousins : l’ouverture reste sur les proches ; aucun, rien ne change', () => {
  const centre = famille(4, 2, 1), vide = { ...centre, cousins: { nombres: [3], fratries: [] } };
  assert.deepEqual(disposer(vide, options()).liens.map((l) => l.cle), disposer(centre, options()).liens.map((l) => l.cle));
  const d = disposer(avecCousins(centre, 1, 40), options()), loin = Math.max(...d.cartes.filter((c) => c.collateral).map((c) => c.x));
  assert.ok(d.proche.x2 < loin && d.cadre.x2 > loin);
});

Deno.test('demi-oncles : le lien part du seul parent partagé ; un ascendant commun n’a sa carte et sa fratrie qu’une fois', () => {
  const [gp, gm, x] = ['gp', 'gm', 'x'].map((ref) => ({ ref })), a = { ref: 'a', parents: [gp, gm] }, noeud = (ref, ...enfants) => ({ personne: { ref }, enfants });
  const centre = { ref: 'c', parents: [a, { ref: 'b', parents: [null, x] }] };
  const fratries = [[1, noeud('demi', noeud('d'))], [2, noeud('autre', noeud('e'))]].map(([communs, membre]) => ({ ascendant: a, generation: 1, communs, membres: [membre] }));
  const d = disposer({ ...centre, cousins: { nombres: [], fratries } }, options());
  sansChevauchement(d);
  assert.deepEqual(['demi', 'autre'].map((r) => { const l = d.liens.find((v) => v.bas === de(d, r)); return [l.haut.personne.ref, l.dx]; }), [['gp', 0], ['gm', 0]]);
  const z = { ref: 'z', parents: [{ ref: 'zp' }, null] }, double = { ref: 'c', parents: [{ ref: 'a', parents: [z, null] }, { ref: 'b', parents: [z, null] }] };
  const deux = disposer({ ...double, cousins: { nombres: [], fratries: [{ ascendant: z, generation: 2, communs: 0, membres: [noeud('o', noeud('p', noeud('q')))] }] } }, options());
  sansChevauchement(deux);
  assert.deepEqual(['z', 'o', 'p', 'q'].map((r) => deux.cartes.filter((c) => c.personne?.ref === r).length), [1, 1, 1, 1]);
});

Deno.test('un parent inconnu garde sa place ; deux inconnus n’encombrent pas', () => {
  const { cartes } = disposer({ ref: 'c', parents: [{ ref: 'a', parents: [null, null] }, null] }, options());
  assert.deepEqual(cartes.map((c) => [c.cle, c.places]), [['c#0', 1], ['a#0', 1], ['inconnu#c#0', 1]]);
});

const vers = (d, ref) => d.liens.filter((l) => l.de?.ref === ref);

Deno.test('ancêtre commun : une seule carte, un lien vers chacun de ses enfants', () => {
  const z = { ref: 'z' }, d = disposer({ ref: 'c', parents: [{ ref: 'a', parents: [z, null] }, { ref: 'b', parents: [z, null] }] }, options());
  assert.deepEqual(d.cartes.map((c) => [c.cle, c.places]), [['c#0', 1], ['a#0', 1], ['b#0', 1], ['z#0', 1], ['inconnu#a#0', 1]]);
  assert.deepEqual(['a', 'b'].map((r) => vers(d, r).map((l) => l.haut.personne.ref)), [['z'], ['z']]);
});

Deno.test('ancêtres communs à deux générations d’écart : au-dessus du plus lointain ; l’autre lien passe entre les cartes', () => {
  const [z, y, x, v] = ['z', 'y', 'x', 'v'].map((ref) => ({ ref })), a = { ref: 'a', parents: [z, y] }, e = { ref: 'e', parents: [z, y] };
  const d = disposer({ ref: 'c', parents: [a, { ref: 'b', parents: [e, { ref: 'f', parents: [x, v] }] }] }, options());
  sansChevauchement(d);
  assert.deepEqual(['z', 'y', 'x'].map((r) => [de(d, r).generation, d.cartes.filter((c) => c.personne?.ref === r).length]), [[-3, 1], [-3, 1], [-3, 1]]);
  const [passage, ...autres] = d.cartes.filter((c) => c.passage), [bas, haut] = vers(d, 'a');
  assert.deepEqual([autres.length, passage.y, passage.relais, haut.haut.personne.ref, haut.bas, bas.haut, bas.bas], [0, de(d, 'e').y, true, 'z', passage, passage, de(d, 'a')]);
});

Deno.test('ancêtre remarié : une carte entre ses deux unions, chaque lien part de la bonne', () => {
  const [m, f1, f2] = ['m', 'f1', 'f2'].map((ref) => ({ ref })), d = disposer({ ref: 'c', parents: [{ ref: 'a', parents: [m, f1] }, { ref: 'b', parents: [m, f2] }] }, options());
  sansChevauchement(d);
  assert.deepEqual([de(d, 'f1').x, de(d, 'f2').x].map((x) => x - de(d, 'm').x), [-carte.l, carte.l]);
  assert.deepEqual([de(d, 'f1').cote, de(d, 'm').cote, de(d, 'f2').cote], ['gauche', 'milieu', 'droite']);
  assert.deepEqual(['a', 'b'].map((r) => vers(d, r).map((l) => l.haut.x + l.dx - de(d, 'm').x)), [[-carte.l / 2], [carte.l / 2]]);
});

Deno.test('enfant d’un père et de sa fille : le père ne peut pas être au-dessus de lui-même, il garde deux places', () => {
  const pere = { ref: 'p', parents: [{ ref: 'gp' }, null] }, d = disposer({ ref: 'c', parents: [pere, { ref: 'f', parents: [pere, { ref: 'm' }] }] }, options());
  sansChevauchement(d);
  assert.deepEqual(['p', 'f', 'm', 'gp'].map((r) => d.cartes.filter((c) => c.personne?.ref === r).map((c) => c.places)), [[2, 2], [1], [1], [1]]);
});

Deno.test('familles au hasard, pleines de cousins et de remariages : chacun une fois, au-dessus de tous ses enfants, relié à chacun, sans chevauchement', () => {
  let graine = 7;
  const hasard = (n) => { graine = graine * 48271 % 2147483647; return graine % n; };
  for (let essai = 0; essai < 300; essai++) {
    // parents pris une fois sur deux dans la génération au-dessus, sinon parmi les plus âgés : un conjoint peut alors être l'ancêtre de l'autre, et garder deux places
    const parGeneration = essai % 2 === 0, n = 5 + hasard(40), gens = Array.from({ length: n }, (_, k) => ({ ref: `${k}`, sexe: k % 2 ? 'F' : 'M' }));
    for (const [k, p] of gens.entries()) {
      const pris = (sexe) => { const debut = parGeneration ? 6 * Math.floor(k / 6 + 1) : k + 1, ages = gens.slice(debut, debut + (parGeneration ? 6 : 8)).filter((q) => q.sexe === sexe); return ages.length && hasard(8) ? ages[hasard(ages.length)] : null; };
      p.parents = [pris('M'), pris('F')];
    }
    const d = disposer(gens[0], options()), ascendants = new Set([gens[0]]);
    for (const p of ascendants) for (const q of p.parents) if (q) ascendants.add(q);
    sansChevauchement(d);
    assert.equal(new Set(d.cartes.map((c) => c.cle)).size, d.cartes.length);
    assert.equal(new Set(d.liens.map((l) => l.cle)).size, d.liens.length);
    for (const p of ascendants) {
      const siennes = d.cartes.filter((c) => c.personne === p);
      assert.ok(siennes.length, `${p.ref} manque`);
      if (!p.parents.some(Boolean)) continue;
      let lien = d.liens.find((l) => l.bas.personne === p);  // de passage en passage, jusqu'à l'un de ses parents
      while (lien.haut.passage) { assert.ok(lien.haut.y < lien.bas.y); lien = d.liens.find((l) => l.bas === lien.haut); }
      assert.ok(p.parents.includes(lien.haut.personne) && lien.haut.y < siennes[0].y, `lien de ${p.ref}`);
    }
    if (parGeneration) assert.ok(d.cartes.every((c) => c.places === 1));
  }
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
  const c = lireSablier({ champs: ['ref'], personnes: [['c'], ['a'], ['x'], ['e'], ['f']], parents: [[0, 1, null], [1, null, null]], portees: [2, 3], couples: [[0, 2, [3]], [0, null, []]], fratrie: [4] });
  assert.deepEqual([c.parents[0].ref, c.parents[1], c.couples[0].conjoint.ref, c.couples[0].enfants[0].ref, c.couples[1], c.fratrie[0].ref], ['a', null, 'x', 'e', { conjoint: null, enfants: [], nombre: 0 }, 'f']);
  assert.deepEqual([c.portee, c.parents[0].portee, c.couples[0].nombre], [2, 3, 1]);  // enfants de ses parents ensemble ; les siens avec ce conjoint
});

Deno.test('réponse du serveur : les cousins, avec ceux qui y mènent', () => {
  const recu = { champs: ['ref'], personnes: [['c'], ['a'], ['o'], ['k']], parents: [[0, 1, null]], portees: [1], couples: [], fratrie: [], cousins: { nombres: [1, 0, 0, 0, 0], fratries: [[1, 1, 0, [[2, [[3, []]]]]]] } };
  const { nombres, fratries: [f] } = lireSablier(recu).cousins;
  assert.deepEqual([nombres[0], f.ascendant.ref, f.generation, f.communs, f.membres[0].personne.ref, f.membres[0].enfants[0].personne.ref], [1, 'a', 1, 0, 'o', 'k']);
});

Deno.test('fratrie : reliée au centre, sans en prendre l’aspect', () => {
  const d = disposer(famille(1, 0, 0), options());
  assert.deepEqual(d.cartes.filter((c) => c.centrale).map((c) => c.cle), ['c#0']);
});

Deno.test('métier : la carte s’allonge d’autant de lignes qu’il en prend, et celles de son couple avec elle ; pas les voisines', () => {
  const centre = famille(2, 2, 0), [pere, mere] = centre.parents;
  mere.metier = 'fileuse';
  pere.parents[0].metier = 'laboureur';
  const { cartes } = disposer(centre, options()), lignes = lignesDeMetier(cartes, ({ personne: p }) => (!p?.metier ? 0 : p.metier === 'fileuse' ? 2 : 1));
  assert.deepEqual(Object.fromEntries([...lignes].sort()), { 'cm#0': 2, 'cp#0': 2, 'cpm#0': 1, 'cpp#0': 1 });
});
