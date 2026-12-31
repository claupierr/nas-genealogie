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

Deno.test('cousins : hors période, un cousin disparaît, un oncle devient un pointillé ; leurs parents communs absents, un crochet réunit la fratrie', () => {
  const noeud = (ref, ...enfants) => ({ personne: p(ref), enfants });
  const fratries = [{ ascendant: pere, generation: 1, communs: 0, membres: [noeud('oncle', noeud('k1'), noeud('k2')), noeud('tante', noeud('k3'))] },
    { ascendant: pp, generation: 2, communs: 0, membres: [noeud('go', noeud('po', noeud('k4')))] }];
  const avec = { ...c, cousins: { nombres: [3, 1, 0, 0, 0], fratries } }, tous = 'p m pp pm mp ppp ppm oncle tante go po k1 k2 k3 k4';
  const vers = (d, ...refs) => liens(d).filter((l) => refs.some((ref) => l.includes(`>${ref}#0 `)));
  assert.deepEqual(vers(reduire(avec, tous), 'oncle', 'k1', 'go', 'po', 'k4'), ['go#0>po#0 0', 'oncle#0>k1#0 0', 'po#0>k4#0 0', 'pp#0>oncle#0 0', 'ppp#0>go#0 0']);
  const sansOncle = reduire(avec, tous.replace('oncle ', '').replace('po ', '').replace('k3 ', ''));
  assert.deepEqual(vers(sansOncle, 'k1', 'k2', 'k4'), ['go#0>k4#0 1', 'pp#0>k1#0 1', 'pp#0>k2#0 1']);
  assert.ok(!cartes(sansOncle).includes('tante') && !cartes(sansOncle).includes('k3'));  // elle ne mène plus à personne
  const sansGrandsParents = reduire(avec, 'p m oncle k1 k4');
  assert.deepEqual(vers(sansGrandsParents, 'p', 'oncle', 'k1', 'k4'), ['fratrie#p#0>oncle#0 1', 'fratrie#p#0>p#0 1', 'fratrie#p#0>père>k4#0 3', 'fratrie#p#0>père>p#0 2', 'oncle#0>k1#0 0']);  // k4 : par la fratrie du grand-père, écarté lui aussi
  const seul = reduire(avec, 'k1');  // plus un seul ascendant : relié au centre lui-même
  assert.deepEqual([cartes(seul).includes('k1#0'), liens(seul).map((l) => l.replace(/^.*>/, '>'))], [true, ['>c#0 2', '>k1#0 2']]);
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
  assert.deepEqual(liens(reduire(centre, 'a g')), ['a#0>c#0 0', 'g#0>a#0 0', 'g#0>c#0 1']);
  const tourne = p('t'), u = p('u', { parents: [tourne, null] });
  tourne.parents = [u, null];
  assert.equal(cartes(reduire(tourne, '')), 'inconnu#t#0>père t#0 t#1');  // seulement : le dessin s'arrête
  assert.deepEqual(relies(reduire(tourne, '').monter()), []);
});

Deno.test('familles au hasard, une personne sur trois écartée : chaque montrée a sa carte, et un lien vers le bas', () => {
  let graine = 11;
  const hasard = (n) => { graine = graine * 48271 % 2147483647; return graine % n; };
  for (let essai = 0; essai < 300; essai++) {
    const gens = Array.from({ length: 5 + hasard(40) }, (_, k) => p(`${k}`, { sexe: k % 2 ? 'F' : 'M' })), ecartees = new Set(gens.slice(1).filter(() => !hasard(3)));
    for (const [k, q] of gens.entries()) q.parents = ['M', 'F'].map((sexe) => { const ages = gens.slice(k + 1, k + 9).filter((a) => a.sexe === sexe); return ages[hasard(ages.length + 1)] ?? null; });
    const ascendants = new Set([gens[0]]);
    for (const a of ascendants) for (const q of a.parents) if (q) ascendants.add(q);
    const { cartes: posees, liens: traces } = disposer(restreindre(gens[0], (q) => !ecartees.has(q)), options), places = new Map(posees.filter((c) => c.personne).map((c) => [c.personne.ref, c]));
    assert.deepEqual([...places.keys()].sort(), [...ascendants].filter((q) => !ecartees.has(q)).map((q) => q.ref).sort());
    for (const l of traces) assert.ok(l.haut.y < l.bas.y, l.cle);
    for (const a of ascendants) {
      const directs = a.parents.filter((q) => q && !ecartees.has(q));
      if (!ecartees.has(a) && directs.length) assert.ok(traces.some((l) => l.bas.personne?.ref === a.ref && !l.sautees), `lien de ${a.ref}`);
    }
  }
});
