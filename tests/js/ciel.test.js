// Constellation (donnees/ciel.ts), filtres (donnees/filtres.ts) et phrase du lien (donnees/parente.ts).
import assert from 'node:assert/strict';
import { Attraction } from '../../page/src/donnees/attraction.ts';
import { colorer } from '../../page/src/donnees/coloration.ts';
import { cercleSous } from '../../page/src/noyau/repere.ts';
import { enPas, fil, lienSuivi, lireCiel, orientations } from '../../page/src/donnees/ciel.ts';
import { sansCollision } from '../../page/src/donnees/etiquettes.ts';
import { lireFiltres, retenue } from '../../page/src/donnees/filtres.ts';
import { dimensionner } from '../../page/src/donnees/tailles.ts';
import { de, direBranches, generations, phraseDuLien, reunirAncetres } from '../../page/src/donnees/parente.ts';

const personne = (ref, plus = {}) => ({ ref, branche: 1, ...plus });

// Ascendance dont deux lignes se rejoignent : f et m ont le même père, g.
const g = personne('g'), f = personne('f', { parents: [g, null] }), m = personne('m', { parents: [g, personne('h')] }), moi = personne('moi', { parents: [f, m] });

Deno.test('ascendants : une bulle par personne, même ancêtre par deux chemins ; fil jusqu’au centre, par toutes les branches', () => {
  const ciel = lireCiel(moi, 'ascendants'), k = (ref) => ciel.rang.get(ref);
  assert.deepEqual(ciel.personnes.map((p) => [p.ref, p.generation]), [['moi', 0], ['f', 1], ['m', 1], ['g', 2], ['h', 2]]);
  assert.equal(ciel.generations, 2);
  assert.deepEqual(ciel.couples, [{ parents: [1, 2], enfants: [0], sautees: [0] }, { parents: [3], enfants: [1], sautees: [0] }, { parents: [3, 4], enfants: [2], sautees: [0] }]);
  const pas = (ref) => fil(ciel, k(ref)).map((ab) => ab.map((j) => ciel.personnes[j].ref).join('-'));
  assert.deepEqual([pas('h'), pas('g'), pas('moi')], [['h-m', 'm-moi'], ['g-f', 'g-m', 'f-moi', 'm-moi'], []]);
  assert.deepEqual(lienSuivi(ciel, fil(ciel, k('g'))).length, 4);
  assert.deepEqual(lienSuivi(ciel, [...enPas([3, 1, 0]), ...enPas([0, 1])]).map(([a, , b]) => [a, b]), [[3, 1], [1, 0]]);  // un pas commun à deux branches : un trait
  assert.deepEqual(lienSuivi(ciel, fil(ciel, k('h'))), [[k('h'), [4], k('m'), 0], [k('m'), [2], k('moi'), 0]]);  // en remontant, chaque parent a son trait
  assert.deepEqual(lienSuivi(ciel, enPas([1, 2, 4, 1])), [[1, [1, 2], 2, 0], [2, [4], 4, 0]]);  // conjoints : direct ; sans lien : ignorés
  assert.deepEqual(lireCiel(moi, 'descendants').personnes.length, 1);
});

Deno.test('couleur d’une bulle : ce que le serveur dit de la personne, pas sa place dans le dessin', () => {
  const grand = personne('grand', { enfants: 4 }), pere = personne('pere', { enfants: 2, parents: [grand, null] }), centre = personne('centre', { enfants: null, parents: [pere, null] });
  for (const sens of ['ascendants', 'descendants']) {
    const { personnes } = lireCiel(centre, sens), { dire } = colorer('enfants', { centre }, sens);
    assert.deepEqual(personnes.map((p) => dire(p.source)), sens === 'ascendants' ? [null, '2', '4'] : [null]);
  }
});

Deno.test('descendants : conjoints compris, enfants de chaque union, cousins mariés une seule fois', () => {
  const x = personne('x'), a = personne('a'), b = personne('b'), petit = personne('petit');
  a.couples = [{ conjoint: b, enfants: [petit] }];
  b.couples = [{ conjoint: a, enfants: [petit] }];
  const ciel = lireCiel(personne('c', { couples: [{ conjoint: x, enfants: [a] }, { conjoint: null, enfants: [b] }] }), 'descendants');
  assert.deepEqual(ciel.personnes.map((p) => [p.ref, p.generation, p.conjoint]), [['c', 0, false], ['x', 0, true], ['a', 1, false], ['b', 1, false], ['petit', 2, false]]);
  assert.deepEqual(ciel.couples.map((c) => [c.parents, c.enfants]), [[[0, 1], [2]], [[0], [3]], [[2, 3], [4]]]);
  const pas = (ref) => fil(ciel, ciel.rang.get(ref)).map((ab) => ab.map((j) => ciel.personnes[j].ref).join('-'));
  assert.deepEqual([pas('petit'), pas('x')], [['petit-a', 'petit-b', 'a-c', 'b-c'], ['x-c']]);  // un conjoint : par celui dont il partage la vie
  assert.deepEqual(lienSuivi(ciel, enPas([4, 2])), [[4, [2, 3], 2, 0]]);  // en descendant, par le milieu du couple
});

// Huit générations complètes : 511 personnes.
const lignee = (ref, n) => personne(ref, n ? { parents: [lignee(`${ref}0`, n - 1), lignee(`${ref}1`, n - 1)] } : {});

Deno.test('forces : aucune bulle superposée, centre immobile, même dessin quel que soit le découpage du calcul', () => {
  const former = (ms) => { const ciel = lireCiel(lignee('r', 8), 'ascendants');
    dimensionner(ciel, { bulle: [8, 80], trait: [1, 12] });
    const forces = new Attraction(ciel);
    while (forces.avancer(ms));
    return ciel;
  };
  const ciel = former(Infinity), { personnes: ps } = ciel, places = (c) => c.personnes.map((p) => [p.x, p.y]);
  assert.equal(ps.length, 511);
  assert.deepEqual([ps[0].x, ps[0].y], [0, 0]);
  for (const a of ps) for (const b of ps) if (a.k < b.k) assert.ok(Math.hypot(a.x - b.x, a.y - b.y) > a.r + b.r - 1, `${a.ref} et ${b.ref}`);
  assert.deepEqual(places(former(0)), places(ciel));
  assert.equal(cercleSous(ps, ps[5].x + ps[5].r - 1, ps[5].y, 0), ps[5]);
  assert.equal(cercleSous(ps, 1e6, 0, 10), null);
});

Deno.test('filtre : chaque branche reste de son côté, même si une autre se vide', () => {
  const lignee = (ref, n) => personne(ref, n > 0 ? { parents: [lignee(`${ref}p`, n - 1), lignee(`${ref}m`, n - 1)] } : {});
  const entier = personne('', { parents: [lignee('p', 6), lignee('m', 3)] }), reduit = personne('', { parents: [lignee('p', 1), lignee('m', 3)] }), directions = orientations(entier, 'ascendants');
  const former = (centre, ...reste) => {
    const ciel = lireCiel(centre, 'ascendants', ...reste);
    dimensionner(ciel, { bulle: [8, 80], trait: [1, 12] });
    new Attraction(ciel).avancer(Infinity);
    return new Map(ciel.personnes.map((p) => [p.ref, p]));
  };
  const [avant, apres, neuf] = [former(entier, directions), former(reduit, directions), former(reduit)];
  // De combien une bulle a tourné autour du centre, en degrés : la médiane, car une branche presque seule finit toujours par s'étaler.
  const tour = (dessin) => {
    const ecarts = [...dessin.values()].slice(1).map((b) => { const a = avant.get(b.ref); return Math.acos(Math.min(1, (a.x * b.x + a.y * b.y) / Math.hypot(a.x, a.y) / Math.hypot(b.x, b.y))) * 180 / Math.PI; });
    return ecarts.sort((x, y) => x - y)[Math.floor(ecarts.length / 2)];
  };
  assert.ok(tour(apres) < 20 && tour(neuf) > 90, `${tour(apres)}° ; sans les directions : ${tour(neuf)}°`);
  assert.deepEqual([...former(entier, directions).values()].map((p) => p.x), [...former(entier).values()].map((p) => p.x));  // sans filtre, le même dessin
});

Deno.test('prénoms : aucun chevauchement, une autre place est essayée', () => {
  const e = (x, y, rang) => ({ versions: [{ places: [[x, y], [x, y - 40]], l: 40, h: 14, rang }] });
  const gardees = sansCollision([e(0, 0, 0), e(10, 5, 1), e(12, 3, 2)], []);
  assert.deepEqual(gardees.map((g) => [g.rang, g.y]), [[0, 0], [1, -35]]);
  assert.deepEqual(sansCollision([e(0, 0, 0)], [{ x: 0, y: 0, r: 5 }]).map((g) => g.y), [-40]);
  const longue = { versions: [{ places: [[0, 0]], l: 40, h: 60, textes: 4 }, { places: [[0, 0]], l: 40, h: 14, textes: 2 }] }, bulle = { x: 0, y: 20, r: 5 };
  assert.deepEqual([sansCollision([longue], []), sansCollision([longue], [bulle])].map(([g]) => g.textes), [4, 2]);  // la version courte à défaut de place
});

Deno.test('filtres : branche et période de vie', () => {
  const f = (texte) => lireFiltres(Object.fromEntries(new URLSearchParams(texte))), p = { branche: 0, naissance: 1800, fin: 1850 };
  assert.deepEqual(f('de=tout&branche='), { branche: null, de: null, a: null });
  assert.ok(retenue(p, f('branche=0')) && !retenue(p, f('branche=1')));
  assert.ok(retenue(p, f('de=1850')) && !retenue(p, f('de=1851')) && retenue(p, f('a=1800')) && !retenue(p, f('a=1799')));
  assert.ok(!retenue({ branche: 1, naissance: null }, f('de=1700')) && retenue({ branche: 1, naissance: null }, f('branche=1')));
});

Deno.test('lien en toutes lettres', () => {
  const nom = (prenoms, n) => ({ prenoms, nom: n }), rose = { sexe: 'F' };
  assert.deepEqual([de('Henri'), de('Émile'), de('Paul')], ['d’Henri', 'd’Émile', 'de Paul']);
  assert.equal(phraseDuLien(rose, { etapes: [{ lien: 'conjointe', personne: nom('Paul', 'BLANC') }, { lien: "sœur d'un ancêtre", personne: nom('Rose', 'BLANC') }], sang: null }),
    'Conjointe de Paul Blanc, sœur d’un ancêtre de Rose Blanc.');
  assert.match(phraseDuLien(rose, { etapes: [{ lien: 'conjointe', personne: nom('Paul', 'BLANC') }], sang: 'cousine germaine' }), /Aussi parente par le sang : cousine germaine\.$/);
  assert.equal(phraseDuLien(rose, { etapes: [], sang: null }), 'Aucun lien connu dans les fichiers.');
});

Deno.test('plusieurs branches : dites dans la phrase, réunies par ancêtre commun', () => {
  const paul = { ref: 'p', prenoms: 'Paul', nom: 'BLANC' }, homme = { sexe: 'M' }, branche = (lien, montees, descentes, ...ancetres) => ({ lien, montees, descentes, ancetres: ancetres.map((ref) => ({ ref })), chemin: [] });
  const germains = [branche('cousin germain', 2, 2, 'x', 'y'), branche('cousin germain', 2, 2, 'z')], loin = branche("cousin au 3e degré à 1 génération d'écart", 4, 5, 'y', 'x');
  const dire = (branches, total = branches.length) => phraseDuLien(homme, { etapes: [{ lien: 'cousin germain', personne: paul }], sang: null, branches, total });
  assert.equal(dire(germains.slice(0, 1)), 'Cousin germain de Paul Blanc.');
  assert.equal(dire(germains), 'Cousin germain de Paul Blanc, par 2 branches.');
  assert.equal(dire([germains[0], loin]), 'Cousin germain de Paul Blanc. Aussi cousin au 3e degré à 1 génération d’écart.');
  assert.equal(dire([...germains, loin], 9), 'Cousin germain de Paul Blanc, par 2 branches. Aussi cousin au 3e degré à 1 génération d’écart et 6 autres liens.');
  assert.equal(phraseDuLien(homme, { etapes: [{ lien: 'conjoint', personne: paul }], sang: 'cousin germain', branches: germains, total: 2 }), 'Conjoint de Paul Blanc. Aussi parent par le sang : cousin germain (2 branches).');
  assert.equal(direBranches([...germains, loin]), 'cousin germain (2 branches) et cousin au 3e degré à 1 génération d’écart');
  const reunis = reunirAncetres([...germains, loin]);
  assert.deepEqual(reunis.map((a) => [a.ancetres.map((p) => p.ref).join(''), a.montees, a.descentes, a.n]), [['xy', [2, 4], [2, 5], 2], ['z', [2, 2], [2, 2], 1]]);
  assert.deepEqual([generations([1, 1], 'du père'), generations([2, 5], 'de la mère'), generations([0, 0], 'du père')], ['1 génération au-dessus du père', '2 à 5 générations au-dessus de la mère', 'le père lui-même']);
});
