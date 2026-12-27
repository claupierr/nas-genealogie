// Graphe de la constellation, sans dessin : les ascendants ou les descendants d'une personne, leur place de départ, la bulle sous le doigt.
const RAYONS = { centre: 22, proche: 14, lointain: 7, conjoint: 6 };  // un ascendant ou descendant perd une unité par génération
const PAS = 46;  // entre deux générations, au départ

export const SENS = ['ascendants', 'descendants'];

// centre : personne lue par donnees/sablier.js. Rend { personnes, couples: [{ parents, enfants }], rang (référence → k), generations }. Une personne y est
// une fois, même ancêtre par plusieurs chemins ; elle porte k, generation, r, `vers` (celle qui la relie au centre, null pour lui), parents, enfants,
// conjoints (des k), et sa place de départ x, y.
export function lireCiel(centre, sens) {
  const personnes = [], rang = new Map(), couples = new Map();
  const placer = (p, generation, vers, conjoint = false) => {
    if (!rang.has(p.ref)) {
      const r = conjoint ? RAYONS.conjoint : vers === null ? RAYONS.centre : Math.max(RAYONS.lointain, RAYONS.proche + 1 - generation);
      rang.set(p.ref, personnes.length);
      personnes.push({ ...p, k: personnes.length, generation, vers, conjoint, r, parents: [], enfants: [], conjoints: [], source: p });
    }
    return rang.get(p.ref);
  };
  const unir = (parents, enfants) => {
    const cle = [...parents].sort((a, b) => a - b).join(), couple = couples.get(cle) ?? couples.set(cle, { parents, enfants: [] }).get(cle);
    for (const e of enfants) if (!couple.enfants.includes(e)) couple.enfants.push(e);
  };
  placer(centre, 0, null);
  for (const { k, generation, source, conjoint } of personnes) {  // en largeur : la liste s'allonge pendant le parcours
    if (conjoint) continue;
    if (sens === 'ascendants') {
      const parents = (source.parents ?? []).filter(Boolean).map((p) => placer(p, generation + 1, k));
      if (parents.length) unir(parents, [k]);
    } else {
      for (const { conjoint: c, enfants } of source.couples ?? []) {
        const autre = c ? [placer(c, generation, k, true)] : [];
        unir([k, ...autre], enfants.map((e) => placer(e, generation + 1, k)));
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
  etoiler(personnes);
  return { personnes, couples: [...couples.values()], rang, racine: centre.ref, sens, generations: Math.max(...personnes.map((p) => p.generation)) };
}

// Place de départ : le centre au milieu, chaque génération sur un cercle, chaque famille dans un secteur à la mesure de ses extrémités. Les forces
// n'ont plus qu'à détendre ce dessin sans croisement ; parti du hasard, il resterait emmêlé.
function etoiler(personnes) {
  const suites = personnes.map(() => []), poids = personnes.map(() => 0);
  for (const { k, vers } of personnes) if (vers !== null) suites[vers].push(k);
  for (const { k } of personnes.toReversed()) poids[k] = suites[k].reduce((s, j) => s + poids[j], 0) || 1;
  const secteurs = [[0, 2 * Math.PI]];
  for (const p of personnes) {
    const [debut, fin] = secteurs[p.k], angle = (debut + fin) / 2 + Math.PI / 2, distance = PAS * (p.generation + (p.conjoint ? 0.5 : 0));
    p.x = distance * Math.cos(angle);
    p.y = distance * Math.sin(angle);
    let a = debut;
    for (const j of suites[p.k]) secteurs[j] = [a, a += (fin - debut) * poids[j] / poids[p.k]];
  }
}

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

// Liens à suivre d'une personne à la suivante dans une suite de proches : [départ, parents par où passe le lien, arrivée]. Un lien entre parent et
// enfant passe par le milieu du couple ; entre conjoints, il est direct. Deux personnes sans lien dans le dessin sont ignorées.
export function lienSuivi(ciel, suite) {
  const liens = [];
  for (let i = 1; i < suite.length; i++) {
    const a = suite[i - 1], b = suite[i];
    const couple = ciel.couples.find(({ parents, enfants }) => (enfants.includes(a) && parents.includes(b)) || (enfants.includes(b) && parents.includes(a)));
    if (couple) liens.push([a, couple.parents, b]);
    else if (ciel.personnes[a].conjoints.includes(b)) liens.push([a, [a, b], b]);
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
