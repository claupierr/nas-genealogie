// Couleurs d'une lignée (donnees/coloration.ts, donnees/palettes.ts), tailles (donnees/tailles.ts) et repère tourné (noyau/repere.ts).
import assert from 'node:assert/strict';
import { Attraction } from '../../page/src/donnees/attraction.ts';
import { lireCiel } from '../../page/src/donnees/ciel.ts';
import { RANGS, VARIABLES, colorer } from '../../page/src/donnees/coloration.ts';
import { CATEGORIES, DEGRADES, categorie, contraste, degrade } from '../../page/src/donnees/palettes.ts';
import { dimensionner } from '../../page/src/donnees/tailles.ts';
import { auPlusCourt, versEcran, versSurface, vueSur } from '../../page/src/noyau/repere.ts';

const personne = (ref, plus = {}) => ({ ref, nom: '', prenoms: ref, ...plus });
const lignee = (ref, n) => personne(ref, n ? { parents: [lignee(`${ref}p`, n - 1), lignee(`${ref}m`, n - 1)] } : {});
const proche = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ${b}`);

Deno.test('branche familiale : un grand-parent et toute son ascendance ; le père comme son père, la mère comme le sien, centre à part', () => {
  const { de, legende } = colorer('branche', { centre: lignee('', 4) }, 'ascendants');
  assert.deepEqual(['', 'p', 'm', 'pp', 'pm', 'mp', 'mm', 'ppmm', 'mpmm', 'mmpp'].map((ref) => de({ ref })), ['gris', 'pere', 'mere', 'pere', 'branche-1', 'mere', 'branche-2', 'pere', 'mere', 'branche-2']);
  assert.deepEqual(legende.classes.map(([c]) => c), ['pere', 'mere', 'branche-1', 'branche-2']);
  const sansMere = { centre: personne('', { parents: [lignee('p', 2), null] }) };
  assert.deepEqual(colorer('branche', sansMere).legende.classes.map(([c]) => c), ['pere', 'branche-1']);  // et seulement les couleurs présentes
});

Deno.test('branche familiale : ancêtre par deux chemins, le plus court ; boucle dans les données', () => {
  const g = personne('g'), pp = personne('pp', { parents: [personne('x', { parents: [g, null] }), null] }), mm = personne('mm', { parents: [g, null] });
  g.parents = [pp, null];
  const { de } = colorer('branche', { centre: personne('', { parents: [personne('p', { parents: [pp, null] }), personne('m', { parents: [null, mm] })] }) });
  assert.equal(de({ ref: 'g' }), 'branche-2');
});

Deno.test('descendants : une couleur par enfant ; conjoints avec leur famille', () => {
  const petit = personne('petit'), bru = personne('bru'), a = personne('a', { couples: [{ conjoint: bru, enfants: [petit] }] }), b = personne('b');
  const centre = personne('c', { couples: [{ conjoint: personne('e'), enfants: [a] }, { conjoint: null, enfants: [b] }] });
  const familles = ['enfant-1-2', 'enfant-1-2', 'enfant-1-2', 'enfant-2-2', 'gris', 'gris'], refs = ['a', 'petit', 'bru', 'b', 'c', 'e'];
  for (const sens of ['descendants', null]) {
    const { de, legende } = colorer('branche', { centre }, sens);
    assert.deepEqual(refs.map((ref) => de({ ref })), familles);
    assert.deepEqual(legende.classes.map(([, nom]) => nom), ['a', 'b', 'Proches']);
  }
  centre.parents = [lignee('p', 1), null];  // dans l'arbre, les ancêtres et les descendants ont chacun leurs couleurs
  const { de, legende } = colorer('branche', { centre });
  assert.deepEqual([...refs, 'p', 'pm'].map((ref) => de({ ref })), [...familles, 'pere', 'branche-1']);
  assert.deepEqual(legende.classes.map(([, nom]) => nom), ['Père', 'Mère du père', 'a', 'b', 'Proches']);
  assert.equal(colorer('branche', { centre }, 'ascendants').de({ ref: 'a' }), 'gris');
  const nombreux = colorer('branche', { centre: personne('c', { couples: [{ conjoint: null, enfants: Array.from({ length: 14 }, (_, k) => personne(`e${k}`)) }] }) });
  assert.deepEqual([nombreux.de({ ref: 'e11' }), nombreux.de({ ref: 'e12' }), nombreux.legende.classes.at(-1)[1]], ['enfant-12-12', 'gris', 'Autres enfants et proches']);
});

Deno.test('légende des branches : le nom de famille ; ce qu’il est au centre si le nom est inconnu, ou partagé par deux branches', () => {
  const noms = (pere, mere, pp, pm, mp, mm) => {
    const [a, b, c, d, e, f] = [pere, mere, pp, pm, mp, mm].map((nom, k) => personne(`${k}`, { nom }));
    a.parents = [c, d]; b.parents = [e, f];
    return colorer('branche', { centre: personne('', { parents: [a, b] }) }).legende.classes.map(([, nom]) => nom);
  };
  assert.deepEqual(noms('MOREL', 'PETIT', 'MOREL', 'ROUX', 'PETIT', 'FABRE'), ['Morel', 'Petit', 'Roux', 'Fabre']);
  assert.deepEqual(noms('', 'PETIT', 'MOREL', '', 'PETIT', '...'), ['Morel', 'Petit', 'Mère du père', 'Mère de la mère']);
  assert.deepEqual(noms('MOREL', 'PETIT', 'MOREL', 'PETIT', 'PETIT', 'FABRE'), ['Morel', 'Petit, mère', 'Petit, mère du père', 'Fabre']);
});

Deno.test('générations : l’échelle se resserre sur celles qui sont montrées, cinq au moins', () => {
  const centre = lignee('', 9), enfant = personne('e'), echelle = (min, max, sens = 'ascendants') => {
    const { de, legende } = colorer('generation', { centre }, sens, (p) => p.ref.length >= min && p.ref.length <= max);
    return [legende.graduations[0][1], legende.graduations.at(-1)[1], de(centre), de({ ref: 'p'.repeat(9) })];
  };
  centre.couples = [{ conjoint: null, enfants: [enfant] }];
  assert.deepEqual(echelle(0, 9).slice(2), ['rang-0', `rang-${RANGS}`]);
  assert.deepEqual(echelle(2, 8).slice(2), ['rang-0', `rang-${RANGS}`]);               // au-delà : la couleur du bout
  assert.deepEqual(echelle(3, 4), ['3', '8', 'rang-0', `rang-${RANGS}`]);              // trop étroit : élargi vers le haut
  assert.deepEqual(echelle(8, 9), ['4', '9', 'rang-0', `rang-${RANGS}`]);              // puis vers le bas, à la dernière génération
  assert.deepEqual(echelle(20, 30).slice(0, 2), ['0', '5']);                           // personne de montré
  assert.deepEqual(echelle(0, 9, 'descendants').slice(0, 2), ['0', '5']);              // seulement ceux du sens dessiné
});

Deno.test('valeur dite : un nombre sans son unité, rien s’il est inconnu ; jamais un texte', () => {
  const dire = (variable, p, centre = lignee('', 3)) => colorer(variable, { centre }, 'ascendants').dire(p);
  assert.deepEqual([72, 1, 0, null].map((duree) => dire('duree', { duree })), ['72', '1', '0', null]);
  assert.deepEqual([dire('enfants', { enfants: 3 }), dire('freres', { freres: 0 }), dire('survivants', { survivants: null }), dire('generation', { ref: 'pm' }), dire('generation', { ref: '' })], ['3', '0', null, '2', null]);
  const apparente = personne('', { parents: [personne('p', { consanguinite: 1 / 64 }), personne('m', { consanguinite: 1 / 16 })] });
  assert.deepEqual([1 / 64, 1 / 2048, null].map((consanguinite) => dire('consanguinite', { consanguinite }, apparente)?.replace(/\s/g, ' ') ?? null), ['1,56', '0,05', null]);
  for (const variable of ['branche', 'domaine', 'consanguinite']) assert.equal(colorer(variable, { centre: lignee('', 3) }, 'ascendants').dire, undefined);  // la dernière : personne de concerné
});

Deno.test('nombres : gradient continu sur toute la lignée, valeur folle ramenée au bout, inconnu à part', () => {
  const parents = Array.from({ length: 100 }, (_, k) => personne(`${k}`, { duree: 20 + (k % 61) }));
  parents.push(personne('fou', { duree: 400 }));
  const centre = parents.reduceRight((suite, p) => Object.assign(p, { parents: [suite, null] }), null);  // l'un au-dessus de l'autre
  const { de, legende } = colorer('duree', { centre });
  assert.deepEqual([de({ duree: null }), de({}), de({ duree: 400 }), de({ duree: 0 })], [null, null, `rang-${RANGS}`, 'rang-0']);
  assert.equal(legende.graduations.at(-1)[1].split(' ')[1], 'ans');
  assert.ok(legende.graduations.every(([part], k, t) => part >= 0 && part <= 1 && (!k || part > t[k - 1][0])) && legende.graduations.length <= 7);
  const { de: cran, legende: crans } = colorer('generation', { centre: lignee('', 5) });
  assert.deepEqual([cran({ ref: '' }), cran({ ref: 'ppppp' }), crans.graduations.length], ['rang-0', `rang-${RANGS}`, 6]);
  for (const [cle] of VARIABLES) colorer(cle, { centre: personne('seul') });  // personne d'autre : aucune erreur
  assert.deepEqual([{ domaine: 'Commerce, transport' }, { domaine: 'Autre' }, { domaine: null }].map(colorer('domaine', { centre }).de), ['domaine-3', 'gris', null]);
});

Deno.test('cousins : la couleur du côté par lequel ils sont liés, la génération de chacun', () => {
  const [pp, pm, mp, mm] = ['pp', 'pm', 'mp', 'mm'].map((r) => personne(r)), [pere, mere] = [personne('p', { parents: [pp, pm] }), personne('m', { parents: [mp, mm] })], noeud = (ref, ...enfants) => ({ personne: personne(ref), enfants });
  const fratries = [[pere, 1, noeud('oncle', noeud('k1'))], [pm, 2, noeud('go', noeud('po', noeud('k2')))], [mm, 2, noeud('gt', noeud('pt', noeud('k3')))]].map(([ascendant, generation, n]) => ({ ascendant, generation, communs: 0, membres: [n] }));
  const centre = personne('c', { parents: [pere, mere], cousins: { nombres: [], fratries } }), { de } = colorer('branche', { centre }), par = colorer('generation', { centre }).de;
  assert.deepEqual(['oncle', 'k1', 'go', 'po', 'k2', 'k3'].map((ref) => de({ ref })), ['pere', 'pere', 'branche-1', 'branche-1', 'branche-1', 'branche-2']);
  assert.deepEqual([par({ ref: 'k1' }), par({ ref: 'oncle' }), par({ ref: 'go' })], [par(centre), par(pere), par(pp)]);
});

Deno.test('consanguinité : une échelle qui double, écrite en pour cent, à deux décimales ; rien à graduer si personne n’est concerné', () => {
  const parents = [1 / 4, 1 / 64, 1 / 1024, 1 / 524288, null].map((consanguinite, k) => personne(`${k}`, { consanguinite }));
  const centre = parents.reduceRight((suite, p) => Object.assign(p, { parents: [suite, null] }), null), { de, legende } = colorer('consanguinite', { centre });
  const rangs = parents.slice(0, 4).map((p) => Number(de(p).slice(5)));
  assert.ok(rangs[0] === RANGS && rangs[3] === 0 && rangs[1] > 60 && rangs[2] > 40, rangs.join());  // à échelle égale, tous seraient à 0 sauf un ou deux
  assert.equal(de(parents[4]), null);
  const textes = legende.graduations.map(([, texte]) => texte);
  assert.equal(new Set(textes).size, textes.length);
  assert.ok(legende.graduations.length <= 4 && legende.graduations.every(([, texte]) => /^(< 0,01|\d+,\d\d)( %)?$/.test(texte)) && legende.graduations.at(-1)[1].endsWith(' %'), JSON.stringify(legende.graduations));
  const transmises = colorer('transmise', { centre: personne('enfant', { transmise: 1 / 128, parents: [personne('pere', { transmise: 1 / 64 }), personne('mere', { transmise: null })] }) }).de;
  assert.deepEqual([1 / 64, 1 / 128, null].map((transmise) => transmises({ transmise })), [`rang-${RANGS}`, 'rang-0', null]);
  const aucune = colorer('consanguinite', { centre: personne('seul') });
  assert.deepEqual([aucune.legende, aucune.de({ consanguinite: null })], [{ classes: [] }, null]);
});

const ecart = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));

Deno.test('dégradés : toujours détachés du fond, sans saut ni couleur répétée ; du pâle au foncé, sauf jet', () => {
  for (const [nom] of DEGRADES) for (const sombre of [false, true]) {
    const suite = Array.from({ length: RANGS + 1 }, (_, k) => degrade(nom, k / RANGS, sombre));
    assert.ok(suite.every((c) => c.every((v) => v >= 0 && v <= 1) && contraste(c, sombre) >= (nom === 'jet' ? 1.99 : 1.39)), `${nom} ${sombre}`);
    assert.ok(suite.every((c, k) => !k || ecart(c, suite[k - 1]) < 0.12), `${nom} ${sombre}`);
    if (nom !== 'jet') assert.ok(suite.every((c, k) => !k || contraste(c, false) > contraste(suite[k - 1], false)), `${nom} ${sombre}`);
  }
  const [debut, fin] = [degrade('jet', 0.1), degrade('jet', 0.95)];
  assert.ok(debut[2] > debut[0] && fin[0] > fin[2]);
});

Deno.test('catégories : une couleur à chacune, froide du côté du père, chaude du côté de la mère', () => {
  const branches = ['pere', 'mere', 'branche-1', 'branche-2'], domaines = [1, 2, 3, 4, 5, 6, 7].map((k) => `domaine-${k}`);
  for (const [palette] of CATEGORIES.slice(1)) for (const sombre of [false, true]) {
    for (const noms of [branches, domaines]) {
      const teintes = noms.map((nom) => categorie(palette, nom, sombre));
      teintes.forEach((c, k) => { assert.ok(contraste(c, sombre) >= 1.39); for (const d of teintes.slice(0, k)) assert.ok(ecart(c, d) > 0.15, `${palette} ${noms[k]} ${sombre}`); });
    }
    const [pere, mere] = branches.map((nom) => categorie(palette, nom, sombre));
    assert.ok(pere[2] > pere[0] && mere[0] > mere[2]);
    assert.equal(categorie(palette, 'gris', sombre), null);
  }
  for (const sombre of [false, true]) for (const [palette, n] of [['origine', 12], ['paired', 12], ['jet', 7], ['set1', 8]]) {
    const teintes = Array.from({ length: n }, (_, k) => categorie(palette, `enfant-${k + 1}-${n}`, sombre));
    teintes.forEach((c, k) => { assert.ok(contraste(c, sombre) >= 1.39); for (const d of teintes.slice(0, k)) assert.ok(ecart(c, d) > 0.15, `${palette} enfant ${k + 1} ${sombre}`); });
  }
  assert.deepEqual(categorie('origine', 'enfant-1-3'), categorie('paired', 'enfant-1-3'));  // Paired d'office
  assert.equal(categorie('set1', 'enfant-9-9'), null);
  assert.equal(categorie('origine', 'pere', false), null);  // celles de css/app.css
});

Deno.test('tailles : selon ceux qui sont au-delà, chacun compté une fois ; bulles jamais superposées, même grandes', () => {
  const g = personne('g'), ciel = lireCiel(personne('', { parents: [personne('p', { parents: [g, null] }), personne('m', { parents: [g, null] })] }), 'ascendants');
  dimensionner(ciel, { bulle: [8, 80], trait: [1, 12] });
  assert.deepEqual(ciel.personnes.map((p) => p.n), [3, 1, 1, 0]);
  assert.deepEqual([ciel.personnes[0].r, ciel.personnes[3].r, ciel.personnes[0].trait, ciel.personnes[3].trait], [80, 8, 12, 1]);
  for (const bulle of [[8, 80], [30, 240]]) {
    const grand = lireCiel(lignee('r', 8), 'ascendants');
    dimensionner(grand, { bulle, trait: [1, 12] });
    const forces = new Attraction(grand);
    while (forces.avancer(Infinity));
    const ps = grand.personnes;
    for (let i = 0; i < ps.length; i++) for (let j = 0; j < i; j++) assert.ok(Math.hypot(ps[i].x - ps[j].x, ps[i].y - ps[j].y) >= ps[i].r + ps[j].r - 0.5, `${bulle} : ${i} et ${j}`);
  }
});

Deno.test('repère tourné : aller et retour, point visé sous le doigt', () => {
  const vue = vueSur([30, -12], [200, 100], 1.7, 2.1);
  versEcran(vue, 30, -12).forEach((v, i) => proche(v, [200, 100][i]));
  versSurface(vue, ...versEcran(vue, 5, 9)).forEach((v, i) => proche(v, [5, 9][i]));
  proche(auPlusCourt(3 * Math.PI / 2), -Math.PI / 2);
});

Deno.test('un couple : une seule valeur si les deux ont la même ; les enfants, ceux qu’ils ont eus ensemble', () => {
  const [un, deux] = [personne('un', { enfants: 5, duree: 70 }), personne('deux', { enfants: 3, duree: 70 })], centre = personne('c', { enfants: 2, duree: 60, parents: [un, deux] });
  const enfants = colorer('enfants', { centre });
  assert.deepEqual([enfants.couple(un, deux, 3).texte, enfants.dire(un), enfants.couple(un, deux, 3).couleur], ['3', '5', enfants.de(deux)]);
  assert.equal(colorer('duree', { centre }).couple?.(un, deux, 3) ?? null, null);  // l'âge au décès est à chacun, même égal
  assert.equal(colorer('generation', { centre }).couple(un, deux, 3).texte, '1');
  assert.equal(colorer('branche', { centre }).couple?.(un, deux, 3) ?? null, null);
});
