// Graphe de la constellation, sans dessin : les ascendants ou les descendants d'une personne, leur place de départ, la bulle sous le doigt.
import { SENS } from './filtres.js';

const PAS = 62;  // entre deux générations montrées, au départ

// centre : personne lue par donnees/sablier.js, ou réduite par donnees/restriction.js. Rend { personnes, couples: [{ parents, enfants, sautees }], rang
// (référence → k), generations (nombre de celles montrées) } ; sautees : pour chaque enfant, générations écartées entre lui et ce couple, 0 pour un lien
// direct. Une personne y est une fois, même ancêtre par plusieurs chemins ; elle porte k, generation, cran (générations montrées jusqu'à elle), `vers`
// (celle qui la relie au centre, null pour lui), parents, enfants, conjoints (des k), et sa place de départ x, y ; donnees/tailles.js donne les tailles.
// directions : celles de la lignée entière, pour qu'un filtre laisse chaque branche de son côté.
export function lireCiel(centre, sens, directions = null) {
  const personnes = [], rang = new Map(), couples = new Map(), suite = [], relayes = new Set();
  const placer = (p, generation, vers, conjoint = false) => {
    if (!rang.has(p.ref)) {
      const k = personnes.length, cran = vers === null ? 0 : personnes[vers].cran + 1;
      rang.set(p.ref, k);
      personnes.push({ ...p, k, generation, cran, vers, conjoint, parents: [], enfants: [], conjoints: [] });
      if (!conjoint) suite.push({ source: p, k, generation, sautees: 0 });
    }
    return rang.get(p.ref);
  };
  const unir = (parents, enfants, sautees) => {
    const cle = [...parents].sort((a, b) => a - b).join(), couple = couples.get(cle) ?? couples.set(cle, { parents, enfants: [], sautees: [] }).get(cle);
    for (const e of enfants) if (!couple.enfants.includes(e)) { couple.enfants.push(e); couple.sautees.push(sautees); }
  };
  placer(centre, 0, null);
  // En largeur : la liste s'allonge pendant le parcours. k : la personne elle-même, ou pour un relais la dernière montrée avant lui.
  for (const { source, k, generation, sautees } of suite) {
    const passer = (p) => {
      if (!p.relais) return true;
      const cle = `${p.ref} ${k}`;
      if (!relayes.has(cle)) suite.push({ source: p, k, generation: generation + 1, sautees: sautees + 1 });
      relayes.add(cle);
      return false;
    };
    if (sens === 'ascendants') {
      const parents = (source.parents ?? []).filter(Boolean).filter(passer).map((p) => placer(p, generation + 1, k)).filter((j) => j !== k);  // soi-même : boucle dans les données
      if (parents.length) unir(parents, [k], sautees);
    } else {
      for (const { conjoint: c, enfants } of source.couples ?? []) {
        const autre = c ? [placer(c, generation, k, true)] : [];
        unir([k, ...autre], enfants.filter(passer).map((e) => placer(e, generation + 1, k)), sautees);
      }
    }
  }
  for (const { parents, enfants } of couples.values()) {
    for (const a of parents) {
      personnes[a].enfants.push(...enfants);
      personnes[a].conjoints.push(...parents.filter((b) => b !== a));
    }
    for (const e of enfants) personnes[e].parents.push(...parents);
  }
  etoiler(personnes, directions);
  return { personnes, couples: [...couples.values()], rang, racine: centre.ref, sens, generations: new Set(personnes.map((p) => p.generation)).size - 1 };
}

// Place de départ : le centre au milieu, chaque génération sur un cercle, chaque famille dans un secteur à la mesure de ses extrémités. Les forces
// n'ont plus qu'à détendre ce dessin sans croisement ; parti du hasard, il resterait emmêlé.
function etoiler(personnes, directions) {
  const suites = personnes.map(() => []), poids = personnes.map(() => 0);
  for (const { k, vers } of personnes) if (vers !== null) suites[vers].push(k);
  for (const { k } of personnes.toReversed()) poids[k] = suites[k].reduce((s, j) => s + poids[j], 0) || 1;
  const secteurs = [[0, 2 * Math.PI]];
  for (const p of personnes) {
    const [debut, fin] = secteurs[p.k], distance = PAS * (p.cran - (p.conjoint ? 0.5 : 0));
    p.direction = directions?.get(p.ref) ?? (debut + fin) / 2 + Math.PI / 2;
    p.x = distance * Math.cos(p.direction);
    p.y = distance * Math.sin(p.direction);
    let a = debut;
    for (const j of suites[p.k]) secteurs[j] = [a, a += (fin - debut) * poids[j] / poids[p.k]];
  }
}

// Direction de chacun autour du centre, dans la lignée entière.
export const orientations = (centre, sens) => new Map(lireCiel(centre, sens).personnes.map((p) => [p.ref, p.direction]));

// La personne et ses proches présents dans le dessin.
export function famille(ciel, k) {
  const p = ciel.personnes[k];
  return new Set([k, ...p.parents, ...p.conjoints, ...p.enfants]);
}

// De la personne au centre, de proche en proche.
export function fil(ciel, k) {
  const suite = [];
  for (let j = k; j !== null; j = ciel.personnes[j].vers) suite.push(j);
  return suite;
}

// Par où passe le lien d'un enfant : chacun de ses parents a le sien quand on remonte ; quand on descend, il part du milieu du couple.
export const departs = ({ sens }, { parents }) => (sens === SENS[0] ? parents.map((k) => [k]) : [parents]);

// Liens à suivre d'une personne à la suivante dans une suite de proches : [départ, parents par où passe le lien, arrivée, générations écartées]. Entre
// conjoints, il est direct. Deux personnes sans lien dans le dessin sont ignorées.
export function lienSuivi(ciel, suite) {
  const liens = [];
  for (let i = 1; i < suite.length; i++) {
    const a = suite[i - 1], b = suite[i];
    const couple = ciel.couples.find(({ parents, enfants }) => (enfants.includes(a) && parents.includes(b)) || (enfants.includes(b) && parents.includes(a)));
    if (couple) {
      const [enfant, parent] = couple.enfants.includes(a) && couple.parents.includes(b) ? [a, b] : [b, a];
      liens.push([a, departs(ciel, couple).find((d) => d.includes(parent)), b, couple.sautees[couple.enfants.indexOf(enfant)]]);
    } else if (ciel.personnes[a].conjoints.includes(b)) liens.push([a, [a, b], b, 0]);
  }
  return liens;
}

// Bulle la plus proche du point, à `tolerance` près autour d'elle, ou null.
export function bulleSous(ciel, x, y, tolerance) {
  let choisie = null, mieux = Infinity;
  for (const p of ciel.personnes) {
    const ecart = Math.hypot(p.x - x, p.y - y) - p.r;
    if (ecart < tolerance && ecart < mieux) { mieux = ecart; choisie = p.k; }
  }
  return choisie;
}
