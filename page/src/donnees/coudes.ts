// Traits de la constellation, comme sur un plan de métro : horizontaux, verticaux ou à 45°, jamais autrement. Les personnes ne bougent pas : chaque
// lien choisit de quel côté tourner, pour passer sur le moins de bulles possible.
import type { Point } from '../noyau/repere.ts';
import { longueur, tourner } from '../noyau/repere.ts';
import type { Ciel, PersonneCiel } from './ciel.ts';
import { departs } from './ciel.ts';
import { SENS } from './filtres.ts';

const VISIBLE = 9;                // entre un coude et le bord d'une bulle, à l'échelle 1 ; en deçà, il serait caché
const FRANC = 14, LIBRE = 20;     // écart à rattraper et longueur visible à partir desquels un trait tourne deux fois ; en deçà, il ondulerait
const ECART = 3;                  // entre un trait et la bulle d'un autre
const CASE = 120;

// Formes d'un trait : un coude, oblique d'abord ou droit d'abord ; ou deux, l'oblique au milieu, à cette part de la longueur visible.
const OBLIQUE = 0, DROIT = 1, DOUBLES = [0.5, 0.35, 0.65];
export const DOUBLE = 2;

// De a à b, la part à 45° et la part horizontale ou verticale.
function parts(a: Point, b: Point) {
  const dx = b[0] - a[0], dy = b[1] - a[1], biais = Math.min(Math.abs(dx), Math.abs(dy)), oblique: Point = [Math.sign(dx) * biais, Math.sign(dy) * biais];
  const droite: Point = [dx - oblique[0], dy - oblique[1]];
  return { oblique, droite, l: biais * Math.SQRT2, reste: Math.abs(droite[0] + droite[1]) };  // et leurs longueurs
}

// Points du trait de a à b ; ra, rb : rayons des bulles aux deux bouts, 0 sans bulle. Un double coude au milieu passe exactement par le milieu de [a, b].
export function trajet(a: Point, b: Point, forme: number, ra = 0, rb = 0): Point[] {
  const { oblique, droite, l: biais, reste } = parts(a, b), apres = (p: Point, d: Point, k = 1): Point => [p[0] + d[0] * k, p[1] + d[1] * k];
  if (forme < DOUBLE) return [a, apres(a, forme === OBLIQUE ? oblique : droite), b];
  const court = biais < reste ? oblique : droite, long = biais < reste ? droite : oblique, l = Math.max(biais, reste) || 1;
  const premier = apres(a, long, Math.max(0.05, Math.min(0.95, (ra + Math.max(0, l - ra - rb) * DOUBLES[forme - DOUBLE]) / l)));
  return [a, premier, apres(premier, court), b];
}

// Formes possibles, de la meilleure à la moins bonne : un coude bien visible, sinon deux si l'écart est franc, sinon un seul, le mieux caché.
function formes(a: Point, b: Point, ra: number, rb: number) {
  const depasse = (forme: number) => { const [, coude] = trajet(a, b, forme); return Math.min(longueur(a, coude) - ra, longueur(coude, b) - rb); };
  const simples = [OBLIQUE, DROIT], { l: ecart, reste } = parts(a, b);
  return [...simples.filter((f) => depasse(f) >= VISIBLE), ...(ecart < reste && ecart >= FRANC && reste - ra - rb >= LIBRE ? DOUBLES.map((_, i) => DOUBLE + i) : []),
    ...simples.toSorted((f, g) => depasse(f) - depasse(g))];
}

function distance([x, y]: Point, [x1, y1]: Point, [x2, y2]: Point) {
  const dx = x2 - x1, dy = y2 - y1, k = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(x1 + k * dx - x, y1 + k * dy - y);
}

export const cleLien = (enfant: number, depart: number[]) => `${enfant} ${depart[0]}`;

// Un lien se trace toujours du centre vers le bord : le lien suivi recouvre ainsi le trait qu'il souligne, dans quelque sens qu'on le parcoure.
export const duCentre = <T>({ sens }: Pick<Ciel, 'sens'>, enfant: T, depart: T): [T, T] => (sens === SENS[0] ? [enfant, depart] : [depart, enfant]);

// Donne à ciel.coudes la forme de chaque lien, pour le dessin vu sous cet angle (radians). Un lien absent est oblique d'abord.
export function choisirCoudes(ciel: Ciel, angle: number) {
  const places = ciel.personnes.map((p) => tourner(p.x, p.y, angle)), cases = new Map<string, PersonneCiel[]>();
  const traversees = (x1: number, y1: number, x2: number, y2: number) => {
    const cles: string[] = [], [i1, i2, j1, j2] = [Math.min(x1, x2), Math.max(x1, x2), Math.min(y1, y2), Math.max(y1, y2)].map((v) => Math.floor(v / CASE));
    for (let i = i1; i <= i2; i++) for (let j = j1; j <= j2; j++) cles.push(`${i},${j}`);
    return cles;
  };
  for (const p of ciel.personnes) {
    const [x, y] = places[p.k], r = p.r + ECART;
    for (const c of traversees(x - r, y - r, x + r, y + r)) (cases.get(c) ?? cases.set(c, []).get(c)!).push(p);
  }
  const genees = (points: Point[], siens: number[]) => {
    const touchees = new Set<number>();
    for (const [i, b] of points.slice(1).entries()) {
      for (const c of traversees(...points[i], ...b)) for (const { k, r } of cases.get(c) ?? []) if (!siens.includes(k) && distance(places[k], points[i], b) < r + ECART) touchees.add(k);
    }
    return touchees.size;
  };
  ciel.coudes = new Map();
  for (const couple of ciel.couples) {
    for (const depart of departs(ciel, couple)) {
      const [p, q = p] = depart.map((k) => places[k]), origine = { place: [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2] as Point, r: depart.length > 1 ? 0 : ciel.personnes[depart[0]].r };
      for (const k of couple.enfants) {
        const [a, b] = duCentre(ciel, { place: places[k], r: ciel.personnes[k].r }, origine);
        let mieux = Infinity, choisie = OBLIQUE;
        for (const forme of formes(a.place, b.place, a.r, b.r)) {
          const n = genees(trajet(a.place, b.place, forme, a.r, b.r), [k, ...depart]);
          if (n < mieux) [mieux, choisie] = [n, forme];
          if (!n) break;
        }
        ciel.coudes.set(cleLien(k, depart), choisie);
      }
    }
  }
}
