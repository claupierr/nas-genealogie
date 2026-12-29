// Dessin du lien entre deux personnes (donnees/liaison.ts).
import assert from 'node:assert/strict';
import { disposerLiaison, lireLiaison, placeLaPlusProche } from '../../page/src/donnees/liaison.ts';

const carte = { l: 100, h: 60, ecart: 10 }, options = { carte, pas: 110 };
const de = (d, ref) => d.cartes.find((c) => c.personne?.ref === ref);
const bord = (c, sens) => c.x + sens * c.l / 2;
const evidentes = (d) => [...d.chemin.cartes].map((c) => c.split('#')[0]).sort().join(' ');

function sansChevauchement({ cartes }) {
  for (const r of Map.groupBy([...cartes].sort((a, b) => a.x - b.x), (c) => c.y).values()) {
    for (const [k, c] of r.entries()) if (k) assert.ok(bord(c, -1) - bord(r[k - 1], 1) > -1e-6, `${r[k - 1].cle} et ${c.cle} se chevauchent`);
  }
}

// Ascendance complète d'une personne sur n générations : « ap » est le père de « a », « apm » la mère de son père…
const monter = (ref, n) => ({ ref, sexe: ref.endsWith('m') ? 'F' : 'M', parents: n ? [monter(`${ref}p`, n - 1), monter(`${ref}m`, n - 1)] : undefined });
const suivre = (p, voie) => [...voie].reduce((ligne, v) => [...ligne, ligne.at(-1).parents['pm'.indexOf(v)]], [p]);

// Deux cousins : le couple au bout de `voieA` est aussi celui au bout de `voieB`.
function cousins(voieA, voieB, demi = false) {
  const a = monter('a', voieA.length), b = monter('b', voieB.length), ligneA = suivre(a, voieA), ligneB = suivre(b, voieB), ka = 'pm'.indexOf(voieA.at(-1));
  const parentsB = ligneB.at(-2).parents = [...ligneA.at(-2).parents];
  if (demi) parentsB[1 - ka] = { ref: 'autre' };
  return { chemin: [...ligneA, ...ligneB.slice(0, -1).reverse()], pas: [...voieA].map(() => 1).concat([...voieB].map(() => -1)), sang: true };
}

Deno.test('cousins : les deux ascendances, jointes par le couple commun, sans chevauchement', () => {
  for (const [va, vb] of [['p', 'p'], ['pp', 'mp'], ['mmm', 'ppp'], ['pmpm', 'mp'], ['m', 'pmpmp'], ['pmppmmpm', 'mpmmppmp']]) {
    const d = disposerLiaison(cousins(va, vb), options), a = de(d, 'a'), b = de(d, 'b');
    sansChevauchement(d);
    assert.deepEqual([a.x, a.y, a.numero, b.numero, a.centrale && b.centrale], [0, 0, 1, 2, true]);
    assert.equal(b.y, (vb.length - va.length) * options.pas);          // rangées comptées depuis les ancêtres communs
    assert.ok(b.x > a.x);
    assert.equal(d.cartes.length, 2 ** (va.length + 1) + 2 ** (vb.length + 1) - 4);  // tout, le couple commun une seule fois
    assert.equal(d.chemin.cartes.size, va.length + vb.length + 2);      // les deux membres du couple commun
    assert.equal(d.chemin.liens.size, va.length + vb.length);
    const sommet = `a${va.slice(0, -1)}`, [pere, mere] = [de(d, `${sommet}p`), de(d, `${sommet}m`)];
    assert.ok(Math.abs(bord(pere, 1) - bord(mere, -1)) < 1e-6 && pere.y === -va.length * options.pas);
    assert.equal(d.liens.filter((l) => l.haut === pere).length, 2);    // vers son enfant de chaque côté
  }
});

Deno.test('ligne presque droite : chaque ancêtre au-dessus du précédent', () => {
  const d = disposerLiaison(cousins('pmpm', 'mpmp'), options);
  assert.deepEqual(['a', 'ap', 'apm', 'apmp'].map((r) => de(d, r).x), [0, 0, 0, 0]);
  assert.ok(d.proche.x2 - d.proche.x1 < 900);
});

Deno.test('demi-lien : l’ancêtre commun entre ses deux unions, chaque enfant sous la sienne', () => {
  const d = disposerLiaison(cousins('pp', 'pp', true), options), commun = de(d, 'app');
  sansChevauchement(d);
  assert.deepEqual([de(d, 'apm').x, de(d, 'autre').x], [commun.x - 100, commun.x + 100]);
  assert.equal(d.chemin.cartes.size, 5);  // un seul ancêtre commun
  assert.deepEqual([de(d, 'apm').cote, commun.cote, de(d, 'autre').cote], ['gauche', 'milieu', 'droite']);
  const depart = (ref) => { const l = d.liens.find((x) => x.bas === de(d, ref)); return l.haut.x + l.dx - commun.x; };
  assert.deepEqual([depart('ap'), depart('bp')], [-50, 50]);
});

Deno.test('ascendant direct, dans les deux sens : une seule ascendance, sans croisement', () => {
  const a = monter('a', 4), ligne = suivre(a, 'pmpm');
  for (const [chemin, sens] of [[ligne, 1], [[...ligne].reverse(), -1]]) {
    const d = disposerLiaison({ chemin, pas: Array(4).fill(sens), sang: true }, options);
    sansChevauchement(d);
    assert.equal(d.cartes.length, 31);
    assert.equal(evidentes(d), 'a ap apm apmp apmpm');
    for (const r of Map.groupBy(d.liens, (l) => l.bas.y).values()) {
      r.sort((x, y) => x.haut.x + x.dx - y.haut.x - y.dx);
      for (let k = 1; k < r.length; k++) assert.ok(r[k].bas.x > r[k - 1].bas.x);
    }
  }
});

// Références des cartes en évidence, une fois par place.
const places = (d, ref) => [...d.chemin.cartes].filter((c) => c.split('#')[0] === ref).length;
const relies = (d) => { for (const cle of d.chemin.liens) assert.ok(d.liens.some((l) => l.cle === cle), cle); };

Deno.test('ascendant par deux branches égales : les deux ressortent, l’ancêtre à chacune de ses places', () => {
  const a = monter('a', 4), une = suivre(a, 'pmpm'), autre = suivre(a, 'mpp');
  autre.at(-1).parents[1] = une.at(-1);  // « appp… » : la mère du dernier est aussi l'ancêtre
  const deux = [...autre, une.at(-1)], b = une.at(-1);
  for (const [chemin, sens, lignes] of [[une, 1, [[une, [b]], [deux, [b]]]], [[...une].reverse(), -1, [[[b], une], [[b], deux]]]]) {
    const d = disposerLiaison({ chemin, pas: Array(4).fill(sens), sang: true, branches: lignes }, options);
    sansChevauchement(d);
    relies(d);
    assert.equal(places(d, b.ref), 2);
    assert.equal(evidentes(d), 'a am amp ampp ap apm apmp apmpm apmpm');
    assert.equal(d.chemin.liens.size, 7);  // le trait vers le couple des parents est commun aux deux
  }
});

Deno.test('branche plus longue que la ligne : elle seule monte au-delà, même hors période', () => {
  const a = monter('a', 2), b = a.parents[0].parents[0], [bas, milieu] = [{ ref: 'bas' }, { ref: 'milieu' }];
  a.parents[1].parents[0].parents = [bas, { ref: 'autre' }];
  bas.parents = [milieu, null];
  milieu.parents = [b, { ref: 'epouse' }];
  const ligne = [a, a.parents[0], b], longue = [a, a.parents[1], a.parents[1].parents[0], bas, milieu, b];
  const liaison = { chemin: ligne, pas: [1, 1], sang: true, branches: [[ligne, [b]], [longue, [b]]] };
  const d = disposerLiaison(liaison, options);
  sansChevauchement(d);
  relies(d);
  assert.equal(places(d, b.ref), 2);
  assert.equal(evidentes(d), 'a am amp ap app app bas milieu');
  assert.deepEqual([de(d, 'bas').y, de(d, 'milieu').y, Math.min(...d.cartes.map((c) => c.y))], [-3 * options.pas, -4 * options.pas, -5 * options.pas]);
  assert.equal(evidentes(disposerLiaison(liaison, { ...options, garde: () => false })), 'a am amp ap app app bas milieu');
});

Deno.test('cousins par deux couples : une seconde paire de lignes, chacune de son côté', () => {
  const l = cousins('pp', 'pp'), [a, b] = [l.chemin[0], l.chemin.at(-1)], sommet = (p) => p.parents[1].parents[1];
  const [x, y] = [{ ref: 'x' }, { ref: 'y' }];
  sommet(a).parents = [x, y]; sommet(b).parents = [x, y];
  const [ligneA, ligneB] = [[a, a.parents[0], a.parents[0].parents[0]], [b, b.parents[0], a.parents[0].parents[0]]], [hautA, hautB] = [a, b].map((p) => [p, p.parents[1], sommet(p), x]);
  const d = disposerLiaison({ ...l, branches: [[ligneA, ligneB], [hautA, hautB]] }, options);
  sansChevauchement(d);
  relies(d);
  assert.deepEqual(['x', 'y', 'app', 'apm'].map((ref) => places(d, ref)), [2, 2, 1, 1]);  // le couple lointain, une fois de chaque côté
  const cotes = d.cartes.filter((c) => c.personne?.ref === 'x').map((c) => Math.sign(c.x - de(d, 'app').x)).sort();
  assert.deepEqual(cotes, [-1, 1]);
});

Deno.test('lien par mariage : conjoints accolés sur la ligne, plusieurs détours possibles', () => {
  const [a, pere, mere, x, y, beauPere, frere] = ['a', 'pere', 'mere', 'x', 'y', 'beauPere', 'frere'].map((ref) => ({ ref }));
  a.parents = [pere, mere]; x.parents = [pere, mere]; y.parents = [beauPere, null]; frere.parents = [beauPere, null];
  // a → père → x (sœur) = y → beau-père → frère
  const d = disposerLiaison({ chemin: [a, pere, x, y, beauPere, frere], pas: [1, -1, 0, 1, -1], sang: false }, options);
  sansChevauchement(d);
  assert.equal(evidentes(d), 'a beauPere frere mere pere x y');
  assert.deepEqual([de(d, 'y').x - de(d, 'x').x, de(d, 'y').y], [100, 0]);
  assert.equal(d.chemin.liens.size, 4);
  sansChevauchement(disposerLiaison({ chemin: [x, y], pas: [0], sang: false }, options));
});

Deno.test('réponse du serveur', () => {
  const l = lireLiaison({ champs: ['ref'], personnes: [['a'], ['p'], ['b']], chemin: [0, 1, 2], pas: [1, -1], parents: [[0, 1, null], [2, 1, null]], sang: true, branches: [[[0, 1], [2, 1]]] });
  assert.deepEqual([l.chemin.map((p) => p.ref), l.chemin[0].parents[0].ref, l.chemin[0].parents[1]], [['a', 'p', 'b'], 'p', null]);
  assert.deepEqual(l.branches[0].map((ligne) => ligne.map((p) => p.ref)), [['a', 'p'], ['b', 'p']]);
  assert.equal(disposerLiaison(l, options).cartes.length, 4);  // le parent inconnu garde sa place
});

Deno.test('la nouvelle personne prend la place de la plus proche, la seconde à égalité ou sans lien', () => {
  assert.deepEqual([[2, 5], [5, 2], [3, 3], [4, 0], [0, 4], [0, 0]].map((l) => placeLaPlusProche(...l)).map(({ place, proche }) => `${place}${proche ? '+' : ''}`), ['1+', '2+', '2', '1+', '2+', '2']);
});
