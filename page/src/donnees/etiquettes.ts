// Textes écrits sur un dessin, sans chevauchement.
import type { Cercle } from '../noyau/repere.ts';

export interface Version { places: number[][]; l: number; h: number }
type Boite = [number, number, number, number];

const COTE = 60;    // d'une case ; on ne compare que ce qui est dans les mêmes
const LARGE = 1e6;  // plus que de cases dans une colonne : une case, un nombre

const caseDe = (x: number, y: number) => Math.floor(x / COTE) * LARGE + Math.floor(y / COTE);

function casesDe([x1, x2, y1, y2]: Boite) {
  const cles: number[] = [];
  for (let i = Math.floor(x1 / COTE); i <= Math.floor(x2 / COTE); i++) for (let j = Math.floor(y1 / COTE); j <= Math.floor(y2 / COTE); j++) cles.push(i * LARGE + j);
  return cles;
}

function ranger<T>(cases: Map<number, T[]>, cle: number, contenu: T) {
  const siens = cases.get(cle);
  if (siens) siens.push(contenu); else cases.set(cle, [contenu]);
}

// Étiquettes { versions: [{ places: [[x, y], …], l, h, … }, …] } (centres possibles, largeur et hauteur, en pixels ; de la plus complète à la plus courte), de
// la plus à la moins importante, et bulles { x, y, r } à ne pas couvrir. Rend la première version de chacune qui trouve une place libre, avec cette
// place en x, y. traits : petits cercles qu'il vaut mieux ne pas couvrir non plus ; à défaut de place ailleurs, la version la plus courte s'écrit dessus.
export function sansCollision<V extends Version>(etiquettes: { versions: V[] }[], bulles: Cercle[], traits: Cercle[] = []) {
  const prises = new Map<number, Boite[]>(), traces = new Map<number, Cercle[]>(), gardees: (V & { x: number; y: number })[] = [];
  const occuper = (boite: Boite) => { for (const c of casesDe(boite)) ranger(prises, c, boite); };
  const libre = (boite: Boite) => !casesDe(boite).some((c) => prises.get(c)?.some((o) => boite[0] < o[1] && o[0] < boite[1] && boite[2] < o[3] && o[2] < boite[3]));
  for (const { x, y, r } of bulles) occuper([x - r, x + r, y - r, y + r]);
  let marge = 0;
  for (const trait of traits) {  // des milliers : chacun dans la case de son centre, la recherche s'élargit d'autant
    ranger(traces, caseDe(trait.x, trait.y), trait);
    marge = Math.max(marge, trait.r);
  }
  const horsTrait = ([x1, x2, y1, y2]: Boite) => !casesDe([x1 - marge, x2 + marge, y1 - marge, y2 + marge])
    .some((c) => traces.get(c)?.some(({ x, y, r }) => x + r > x1 && x - r < x2 && y + r > y1 && y - r < y2));
  const placer = (version: V, surTrait: boolean) => {
    for (const [x, y] of version.places) {
      const boite: Boite = [x - version.l / 2 - 1, x + version.l / 2 + 1, y - version.h / 2, y + version.h / 2];
      if (!libre(boite) || (!surTrait && !horsTrait(boite))) continue;
      occuper(boite);
      gardees.push({ ...version, x, y });
      return true;
    }
    return false;
  };
  for (const { versions } of etiquettes) if (!versions.some((v) => placer(v, false)) && traits.length) placer(versions.at(-1)!, true);
  return gardees;
}
