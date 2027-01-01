// Lien entre deux personnes, suivi dans l'arbre de la première (donnees/itineraire.ts).
import assert from 'node:assert/strict';
import { disposer } from '../../page/src/donnees/disposition.ts';
import { DESCEND, MONTE, UNION, autreCommun, avecBranche, lireLiaison, parcours, placeLaPlusProche, sommetDe, suivies, suivre } from '../../page/src/donnees/itineraire.ts';

const carte = { l: 100, h: 60, centrale: 130, ecart: 10 }, options = { conjoints: true, fratries: true, carte, pas: 110, proches: [3, 2] };
const personne = (ref, plus = {}) => ({ ref, sexe: ref.endsWith('m') ? 'F' : 'M', ...plus });
// Ascendance complète sur n générations : « ap » est le père de « a », « apm » la mère de son père…
const monter = (ref, n) => personne(ref, { parents: n ? [monter(`${ref}p`, n - 1), monter(`${ref}m`, n - 1)] : undefined });
const ligne = (p, voie) => [...voie].reduce((l, v) => [...l, l.at(-1).parents['pm'.indexOf(v)]], [p]);
const refs = (c) => c.personnes.map((p) => p.ref).join(' ');

// Chaque étape a sa carte, à sa hauteur, reliée à la précédente ; rien ne se chevauche.
function controler(d, { personnes, pas }) {
  for (const r of Map.groupBy([...d.cartes].filter((c) => !c.relais).sort((a, b) => a.x - b.x), (c) => c.y).values()) {
    for (const [k, c] of r.entries()) if (k) assert.ok(c.x - c.l / 2 - r[k - 1].x - r[k - 1].l / 2 > -1e-6, `${r[k - 1].cle} et ${c.cle} se chevauchent`);
  }
  const etapes = d.chemin.etapes.map((cle) => d.cartes.find((c) => c.cle === cle));
  assert.deepEqual(etapes.map((c) => c.personne.ref), personnes.map((p) => p.ref));
  for (const [k, sens] of pas.entries()) assert.equal(Math.sign(etapes[k].y - etapes[k + 1].y), sens, `étape ${k + 1}`);
  for (const cle of d.chemin.liens) assert.ok(d.liens.some((l) => l.cle === cle), cle);
  assert.deepEqual([etapes[0].lettre, etapes.at(-1).lettre, d.cartes.filter((c) => c.lettre).length], ['A', 'B', 2]);
  return etapes;
}
const dessiner = (centre, liaison, rang = 0, o = options) => {
  const chemin = parcours(liaison)[rang], d = suivre(disposer(centre, o), chemin, suivies(liaison, chemin).slice(1), o);
  return { d, etapes: controler(d, chemin) };
};
const sang = (personnes, pas, branches = []) => ({ chemin: { personnes, pas }, maries: [], etapes: [], branches, total: branches.length });

Deno.test('ascendant direct : rien à ajouter, toutes ses branches en évidence', () => {
  const a = monter('a', 4), une = ligne(a, 'pmpm'), b = une.at(-1), autre = ligne(a, 'mpp');
  autre.at(-1).parents[1] = b;  // le même ancêtre, par la mère aussi
  const liaison = sang(une, Array(4).fill(MONTE), [[une, [b]], [[...autre, b], [b]]]), { d } = dessiner(a, liaison);
  assert.equal(parcours(liaison).length, 1);  // elles se voient ensemble
  assert.equal(d.cartes.length, disposer(a, options).cartes.length);
  for (const ref of ['am', 'amp', 'ampp', 'ap', 'apm', 'apmp']) assert.ok([...d.chemin.cartes].some((c) => d.cartes.find((x) => x.cle === c).personne.ref === ref), ref);
});

Deno.test('cousins : la branche de B se pose à côté, jointe par le couple commun', () => {
  for (const [va, vb] of [['p', 'p'], ['pp', 'mp'], ['mmm', 'ppp'], ['pmpm', 'mp'], ['m', 'pmpmp'], ['pmppmm', 'mpmmpp']]) {
    const a = monter('a', 6), b = monter('b', vb.length), versA = ligne(a, va), versB = ligne(b, vb);
    versB.at(-2).parents = [...versA.at(-2).parents];
    const commun = versA.at(-1), descente = versB.slice(0, -1).reverse(), { d, etapes } = dessiner(a, sang([...versA, ...descente], [...va].map(() => MONTE).concat([...vb].map(() => DESCEND))));
    const [pere, mere] = versA.at(-2).parents, cles = [...d.chemin.cartes].map((c) => d.cartes.find((x) => x.cle === c).personne.ref);
    assert.ok(cles.includes(pere.ref) && cles.includes(mere.ref));  // les deux ancêtres communs
    assert.ok(d.chemin.liens.size >= va.length + vb.length);
    assert.equal(etapes[va.length].personne, commun);
    for (const p of descente.slice(0, -1)) assert.equal(d.cartes.filter((c) => c.personne === p).length, 1);
  }
});

Deno.test('une branche à la fois ; le chemin le plus court d’abord', () => {
  const a = monter('a', 3), b = personne('b', { parents: [a.parents[0].parents[0], a.parents[0].parents[1]] }), x = a.parents[1].parents[0];
  const courte = [a, a.parents[0], b.parents[0], b], longue = [[a, a.parents[1], x], [b, b.parents[1], x]];
  b.parents[1].parents = [x, null];
  const liaison = sang(courte, [MONTE, MONTE, DESCEND], [[[a, a.parents[0], b.parents[0]], [b, b.parents[0]]], longue]);
  assert.deepEqual(parcours(liaison).map(refs), ['a ap app b', 'a am amp apm b']);
  dessiner(a, liaison);
  dessiner(a, liaison, 1);
});

Deno.test('par mariage : conjoints accolés, y compris quand le chemin remonte puis redescend hors de l’arbre', () => {
  const [pere, mere, x, y, beauPere, frere, epouse, loin] = ['pere', 'mere', 'x', 'y', 'beauPere', 'frere', 'epouse', 'loin'].map((r) => personne(r)), a = personne('a', { parents: [pere, mere] });
  x.parents = [pere, mere]; y.parents = [beauPere, null]; frere.parents = [beauPere, null]; loin.parents = [epouse, null];
  const chemin = [a, pere, x, y, beauPere, frere, epouse, loin], pas = [MONTE, DESCEND, UNION, MONTE, DESCEND, UNION, DESCEND];
  const { d, etapes } = dessiner(a, sang(chemin, pas));
  assert.equal(Math.abs(etapes[3].x - etapes[2].x), 100);
  assert.ok(Math.abs(etapes[5].x - etapes[2].x) >= 100 + carte.ecart);  // le frère ne retombe pas sur le couple d'où l'on vient
  assert.ok(d.couples.some((c) => c.un.personne === x && c.deux.personne === y));
  dessiner(x, sang([x, y], [UNION]));
});

Deno.test('un chemin qui monte au-delà de l’arbre, ou plusieurs fois, garde une rangée par génération', () => {
  const a = personne('a'), conjoint = monter('c', 5), haut = ligne(conjoint, 'pmpm'), descente = ['d1', 'd2', 'd3', 'd4', 'd5', 'd6'].map((r) => personne(r));
  descente.forEach((p, k) => { p.parents = [k ? descente[k - 1] : haut.at(-1), null]; });
  const { etapes } = dessiner(a, sang([a, ...haut, ...descente], [UNION, MONTE, MONTE, MONTE, MONTE, ...descente.map(() => DESCEND)]));
  assert.deepEqual(etapes.slice(2).map((c) => c.y), [-110, -220, -330, -440, -330, -220, -110, 0, 110, 220]);
});

Deno.test('parents d’un même enfant, de deux couples : ni ancêtre commun, ni plantage', () => {
  const [mere, pere, autre, enfant] = ['mere', 'pere', 'autre', 'enfant'].map((r) => personne(r));
  enfant.parents = [pere, autre];
  mere.couples = [{ conjoint: null, enfants: [enfant], nombre: 1 }];
  const chemin = { personnes: [mere, enfant, pere], pas: [DESCEND, MONTE] };
  assert.deepEqual([sommetDe(chemin), autreCommun(chemin), avecBranche(mere, chemin)], [0, null, mere]);
  dessiner(mere, sang(chemin.personnes, chemin.pas));
});

Deno.test('hors période, les étapes restent ; sans conjoints montrés, elles se posent', () => {
  const a = monter('a', 2), b = personne('b'), o = { ...options, conjoints: false, fratries: false };
  a.couples = [{ conjoint: b, enfants: [], nombre: 0 }];
  const { etapes } = dessiner(a, sang([a, b], [UNION]), 0, o);
  assert.equal(etapes[1].y, 0);
});

Deno.test('couleurs : la branche de B prend celles du côté d’où elle descend', () => {
  const a = monter('a', 2), sommet = a.parents[1].parents[0], [oncle, b] = [personne('oncle'), personne('b')];
  const { cousins } = avecBranche(a, { personnes: [a, a.parents[1], sommet, oncle, b], pas: [MONTE, MONTE, DESCEND, DESCEND] });
  assert.deepEqual([cousins.fratries.length, cousins.fratries[0].ascendant.ref, cousins.fratries[0].membres[0].personne.ref, cousins.fratries[0].membres[0].enfants[0].personne.ref], [1, 'am', 'oncle', 'b']);
  assert.equal(avecBranche(a, { personnes: [a, a.parents[0]], pas: [MONTE] }), a);
});

Deno.test('réponse du serveur', () => {
  const l = lireLiaison({ champs: ['ref'], personnes: [['a'], ['p'], ['b']], chemin: [0, 1, 2], pas: [1, -1], maries: [false, false], parents: [[0, 1, null], [2, 1, null]], etapes: [['frère', 0]], branches: [[[0, 1], [2, 1]]], total: 1 });
  assert.deepEqual([refs(l.chemin), l.chemin.personnes[0].parents[0].ref, l.chemin.personnes[0].parents[1], l.etapes[0].personne.ref], ['a p b', 'p', null, 'a']);
  assert.deepEqual(l.branches[0].map((g) => g.map((p) => p.ref)), [['a', 'p'], ['b', 'p']]);
  assert.equal(parcours(l).length, 1);  // la branche est le chemin lui-même
});

Deno.test('la nouvelle personne prend la place de la plus proche, la seconde à égalité ou sans lien', () => {
  assert.deepEqual([[2, 5], [5, 2], [3, 3], [4, 0], [0, 4], [0, 0]].map((l) => placeLaPlusProche(...l)).map(({ place, proche }) => `${'AB'[place]}${proche ? '+' : ''}`), ['A+', 'B+', 'B', 'A+', 'B+', 'B']);
});
