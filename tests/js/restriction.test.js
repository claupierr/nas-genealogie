// Lignée réduite à une période (donnees/restriction.ts), et ce qu'en font l'arbre et la constellation : générations écartées en pointillé.
import assert from 'node:assert/strict';
import { lireCiel } from '../../page/src/donnees/ciel.ts';
import { disposer } from '../../page/src/donnees/disposition.ts';
import { restreindre } from '../../page/src/donnees/restriction.ts';

const options = { conjoints: true, fratries: true, carte: { l: 100, h: 60, centrale: 130, ecart: 10 }, pas: 110, proches: [3, 2] };
const garde = (refs) => { const montrees = new Set(refs.split(' ')); return (p) => montrees.has(p.ref); };
const p = (ref, plus = {}) => ({ ref, sexe: 'M', naissance: 1900, ...plus });
const reduire = (centre, refs) => { const r = restreindre(centre, garde(refs)); return { r, arbre: disposer(r, options), monter: () => lireCiel(r, 'ascendants'), descendre: () => lireCiel(r, 'descendants') }; };
const cartes = ({ arbre }) => arbre.cartes.map((c) => c.cle).sort().join(' ');
const liens = ({ arbre }) => arbre.liens.map((l) => `${l.haut.cle}>${l.bas.cle} ${l.sautees}`).sort();
const relies = ({ personnes, couples }) => couples.flatMap(({ parents, enfants, sautees }) => enfants.map((e, i) => `${parents.map((k) => personnes[k].ref).join('+')}>${personnes[e].ref} ${sautees[i]}`)).sort();

// c, ses parents, ses grands-parents (la mère de m est inconnue), les parents de pp
const ppp = p('ppp'), ppm = p('ppm'), pp = p('pp', { parents: [ppp, ppm] }), pm = p('pm'), mp = p('mp');
const pere = p('p', { parents: [pp, pm] }), mere = p('m', { parents: [mp, null] }), c = p('c', { parents: [pere, mere], fratrie: [p('soeur')] });

Deno.test('tout montré : rien ne change', () => {
  const tout = reduire(c, 'p m pp pm mp ppp ppm soeur');
  assert.deepEqual(tout.arbre, disposer(c, options));
  assert.deepEqual(relies(tout.monter()), relies(lireCiel(c, 'ascendants')));
});

Deno.test('coupure en haut : la lignée s’arrête, sans « Inconnu » ; le centre reste, même hors période', () => {
  const haut = reduire(c, 'p m');
  assert.equal(cartes(haut), 'c#0 m#0 p#0');
  assert.deepEqual(relies(haut.monter()), ['p+m>c 0']);
  assert.equal(cartes(reduire(c, '')), 'c#0');
  const seul = reduire(c, 'm mp soeur');  // le père écarté laisse la mère seule, au-dessus du milieu ; un inconnu ne se montre qu'à côté de quelqu'un
  assert.equal(cartes(seul), 'c#0 inconnu#m#0 m#0 mp#0 soeur#0');
  const mere1 = seul.arbre.cartes.find((x) => x.cle === 'm#0');
  assert.deepEqual([mere1.x, mere1.cote, seul.arbre.liens.find((l) => l.bas.cle === 'soeur#0').dx], [0, '', 0]);
});

Deno.test('coupure au milieu : pointillé vers le plus proche montré, sans hauteur pour les générations vides', () => {
  const milieu = reduire(c, 'ppp ppm mp');
  assert.deepEqual(liens(milieu), ['mp#0>c#0 1', 'ppp#0>c#0 2']);
  assert.deepEqual(relies(milieu.monter()), ['mp>c 1', 'ppp+ppm>c 2']);
  const y = (ref) => milieu.arbre.cartes.find((x) => x.cle === `${ref}#0`).y;
  assert.deepEqual([y('mp'), y('ppp') - y('mp')], [-110, -110]);
  assert.equal(milieu.monter().generations, 2);
  assert.deepEqual(milieu.monter().personnes.map((x) => [x.ref, x.generation, x.cran]), [['c', 0, 0], ['mp', 2, 1], ['ppp', 3, 1], ['ppm', 3, 1]]);
});

Deno.test('descendants : relais par un enfant écarté, conjoint écarté, deux unions', () => {
  const [e1, e2, e3, x, y] = ['e1', 'e2', 'e3', 'x', 'y'].map((ref) => p(ref)), petit = p('petit', { couples: [{ conjoint: p('z'), enfants: [p('arriere')] }] });
  e1.couples = [{ conjoint: y, enfants: [petit] }];
  const centre = p('c', { couples: [{ conjoint: x, enfants: [e1, e2] }, { conjoint: null, enfants: [e3] }] });
  const bas = reduire(centre, 'x y petit e3 arriere');
  assert.equal(cartes(bas), 'arriere#0 c#0 e3#0 petit#0 x#0');  // y n'est montrée qu'avec e1
  assert.deepEqual(liens(bas), ['c#0>e3#0 0', 'c#0>petit#0 1', 'petit#0>arriere#0 0']);
  assert.deepEqual(bas.arbre.liens.find((l) => l.bas.cle === 'petit#0').dx, 65);  // entre c et x
  assert.deepEqual(relies(bas.descendre()), ['c>e3 0', 'c>petit 1', 'petit>arriere 0']);
});

Deno.test('implexe : un ancêtre atteint par deux lignées, une seule écartée ; boucle dans les données', () => {
  const g = p('g'), a = p('a', { parents: [g, null] }), b = p('b', { parents: [g, null] }), centre = p('c', { parents: [a, b] });
  assert.deepEqual(relies(reduire(centre, 'a g').monter()), ['a>c 0', 'g>a 0', 'g>c 1']);
  assert.deepEqual(liens(reduire(centre, 'a g')), ['a#0>c#0 0', 'g#0>a#0 0', 'g#1>c#0 1']);
  const tourne = p('t'), u = p('u', { parents: [tourne, null] });
  tourne.parents = [u, null];
  assert.equal(cartes(reduire(tourne, '')), 'inconnu#t#0>père t#0 t#1');  // seulement : le dessin s'arrête
  assert.deepEqual(relies(reduire(tourne, '').monter()), []);
});
