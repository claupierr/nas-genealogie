// Graphe de la constellation, sans dessin : les ascendants ou les descendants d'une personne, leur place de départ, les liens à suivre.
import type { PersonneLiee } from '../noyau/modeles.ts';
import { SENS } from './filtres.ts';

export interface PersonneCiel extends Omit<PersonneLiee, 'parents' | 'enfants' | 'couples'> {
  k: number; generation: number; cran: number; vers: number | null; conjoint: boolean; parents: number[]; enfants: number[]; conjoints: number[];
  x: number; y: number; direction: number; n: number; r: number; trait: number; fx?: number; fy?: number;
}
export interface CoupleCiel { parents: number[]; enfants: number[]; sautees: number[] }
export interface Ciel { personnes: PersonneCiel[]; couples: CoupleCiel[]; rang: Map<string, number>; racine: string; sens: string; generations: number; coudes: Map<string, number> }  // coudes : donnees/coudes.ts

const PAS = 62;  // entre deux générations montrées, au départ

// centre : personne lue par donnees/sablier.ts, ou réduite par donnees/restriction.ts. Rend { personnes, couples: [{ parents, enfants, sautees }], rang
// (référence → k), generations (nombre de celles montrées) } ; sautees : pour chaque enfant, générations écartées entre lui et ce couple, 0 pour un lien
// direct. Une personne y est une fois, même ancêtre par plusieurs chemins ; elle porte k, generation, cran (générations montrées jusqu'à elle), `vers`
// (celle qui la relie au centre, null pour lui), parents, enfants, conjoints (des k), et sa place de départ x, y ; donnees/tailles.ts donne les tailles.
// directions : celles de la lignée entière, pour qu'un filtre laisse chaque branche de son côté.
export function lireCiel(centre: PersonneLiee, sens: string, directions: Map<string, number> | null = null): Ciel {
  const personnes: PersonneCiel[] = [], rang = new Map<string, number>(), couples = new Map<string, CoupleCiel>(), relayes = new Set<string>();
  const suite: { source: PersonneLiee; k: number; generation: number; sautees: number }[] = [];
  const placer = (p: PersonneLiee, generation: number, vers: number | null, conjoint = false) => {
    if (!rang.has(p.ref)) {
      const k = personnes.length, cran = vers === null ? 0 : personnes[vers].cran + 1;
      rang.set(p.ref, k);
      personnes.push({ ...p, k, generation, cran, vers, conjoint, parents: [], enfants: [], conjoints: [] } as unknown as PersonneCiel);
      if (!conjoint) suite.push({ source: p, k, generation, sautees: 0 });
    }
    return rang.get(p.ref)!;
  };
  const unir = (parents: number[], enfants: number[], sautees: number) => {
    const cle = [...parents].sort((a, b) => a - b).join(), couple = couples.get(cle) ?? couples.set(cle, { parents, enfants: [], sautees: [] }).get(cle)!;
    for (const e of enfants) if (!couple.enfants.includes(e)) { couple.enfants.push(e); couple.sautees.push(sautees); }
  };
  placer(centre, 0, null);
  // En largeur : la liste s'allonge pendant le parcours. k : la personne elle-même, ou pour un relais la dernière montrée avant lui.
  for (const { source, k, generation, sautees } of suite) {
    const passer = (p: PersonneLiee) => {
      if (!p.relais) return true;
      const cle = `${p.ref} ${k}`;
      if (!relayes.has(cle)) suite.push({ source: p, k, generation: generation + 1, sautees: sautees + 1 });
      relayes.add(cle);
      return false;
    };
    if (sens === 'ascendants') {
      const parents = (source.parents ?? []).filter((p) => !!p).filter(passer).map((p) => placer(p, generation + 1, k)).filter((j) => j !== k);  // soi-même : boucle dans les données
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
  return { personnes, couples: [...couples.values()], rang, racine: centre.ref, sens, generations: new Set(personnes.map((p) => p.generation)).size - 1, coudes: new Map() };
}

// Place de départ : le centre au milieu, chaque génération sur un cercle, chaque famille dans un secteur à la mesure de ses extrémités. Les forces
// n'ont plus qu'à détendre ce dessin sans croisement ; parti du hasard, il resterait emmêlé.
function etoiler(personnes: PersonneCiel[], directions: Map<string, number> | null) {
  const suites = personnes.map((): number[] => []), poids = personnes.map(() => 0);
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
export const orientations = (centre: PersonneLiee, sens: string) => new Map(lireCiel(centre, sens).personnes.map((p) => [p.ref, p.direction]));

// La personne et ses proches présents dans le dessin.
export function famille(ciel: Ciel, k: number) {
  const p = ciel.personnes[k];
  return new Set([k, ...p.parents, ...p.conjoints, ...p.enfants]);
}

export type Pas = [number, number];  // d'une personne à l'un de ses proches

export const enPas = (suite: number[]): Pas[] => suite.slice(1).map((b, i) => [suite[i], b]);

// De la personne au centre, par toutes les branches, pas à pas.
export function fil({ personnes, sens }: Ciel, k: number) {
  const pas: Pas[] = [], vus = new Set([k]);
  // Un conjoint n'est relié au centre que par celui, ou celle, dont il partage la vie.
  const suivants = ({ parents, enfants, vers }: PersonneCiel) => {
    const siens = sens === SENS[0] ? enfants : parents.filter((j) => !j || personnes[j].parents.length);
    return siens.length ? siens : vers === null ? [] : [vers];
  };
  for (const a of vus) {  // l'ensemble s'allonge pendant le parcours
    if (!a) continue;
    for (const b of new Set(suivants(personnes[a]))) { pas.push([a, b]); vus.add(b); }
  }
  return pas;
}

// Par où passe le lien d'un enfant : chacun de ses parents a le sien quand on remonte ; quand on descend, il part du milieu du couple.
export const departs = ({ sens }: Ciel, { parents }: Pick<CoupleCiel, 'parents'>) => (sens === SENS[0] ? parents.map((k) => [k]) : [parents]);

// Liens à suivre, pour chaque pas une seule fois : [départ, parents par où passe le lien, arrivée, générations écartées]. Entre
// conjoints, il est direct. Deux personnes sans lien dans le dessin sont ignorées.
export function lienSuivi(ciel: Ciel, pas: Pas[]) {
  const liens: [number, number[], number, number][] = [], vus = new Set<string>();
  for (const [a, b] of pas) {
    const cle = `${Math.min(a, b)} ${Math.max(a, b)}`;
    if (vus.has(cle)) continue;
    vus.add(cle);
    const couple = ciel.couples.find(({ parents, enfants }) => (enfants.includes(a) && parents.includes(b)) || (enfants.includes(b) && parents.includes(a)));
    if (couple) {
      const [enfant, parent] = couple.enfants.includes(a) && couple.parents.includes(b) ? [a, b] : [b, a];
      liens.push([a, departs(ciel, couple).find((d) => d.includes(parent))!, b, couple.sautees[couple.enfants.indexOf(enfant)]]);
    } else if (ciel.personnes[a].conjoints.includes(b)) liens.push([a, [a, b], b, 0]);
  }
  return liens;
}
