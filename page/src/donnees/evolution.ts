// Graphe d'évolution sans page : étendue des axes, bandes, texte d'un point.
import { nombre, pluriel } from '../noyau/format.ts';

export interface Point { tranche: number; n: number; valeur: number; bas: number | null; haut: number | null }
export interface PointParts { tranche: number; n: number; parts: Record<string, number> }
export type PointEmpile = PointParts & { etages: Map<string, [number, number]> };
export interface Mots { unite?: string; qui: string; taux?: string }

export const ANS_PAR_TRANCHE = 50, PAS_GLISSANT = 10;  // périodes de 50 ans ; celles d'un graphe se recouvrent, tous les 10 ans (comme calculs/evolutions.rs)
export const ASSEZ = 5;  // valeurs dans une période : en dessous, la courbe est en tirets et n'a pas de bande (comme calculs/evolutions.rs)
// « 1850 – 1899 », ou « depuis 2000 » pour celle en cours.
export const periode = (tranche: number, cetteAnnee = new Date().getFullYear()) => (tranche + ANS_PAR_TRANCHE > cetteAnnee ? `depuis ${tranche}` : `${tranche} – ${tranche + ANS_PAR_TRANCHE - 1}`);

const PAS = [1, 2, 5, 10, 20, 25, 50], GRADUATIONS = 4;

// Axe des valeurs, de zéro à un compte rond.
export function graduer(plusHaute: number) {
  const pas = PAS.find((p) => plusHaute <= p * GRADUATIONS) ?? PAS.at(-1)!;
  return { pas, sommet: Math.max(1, Math.ceil(plusHaute / pas)) * pas };
}

// Années écrites sous le graphe : tous les 50 ou 100 ans selon sa longueur.
export function reperes(de: number, a: number) {
  const pas = a - de > 200 ? 100 : 50, suite: number[] = [];
  for (let t = Math.ceil(de / pas) * pas; t <= a; t += pas) suite.push(t);
  return suite;
}

// Ce qu'un point occupe en largeur : les dix ans au milieu de sa période.
export const colonne = (tranche: number): [number, number] => [tranche + (ANS_PAR_TRANCHE - PAS_GLISSANT) / 2, tranche + (ANS_PAR_TRANCHE + PAS_GLISSANT) / 2];

// Suites de périodes voisines : un graphe s'interrompt où il en manque une.
function grouper<P extends { tranche: number }>(points: P[]) {
  const suites: P[][] = [];
  for (const p of points) {
    if (suites.length && p.tranche - suites.at(-1)!.at(-1)!.tranche === PAS_GLISSANT) suites.at(-1)!.push(p); else suites.push([p]);
  }
  return suites;
}

const bornes = (points: { tranche: number }[]) => ({ de: points[0].tranche, a: points.at(-1)!.tranche + ANS_PAR_TRANCHE });

// points : ceux du serveur, { tranche, n, valeur, bas, haut }, dans l'ordre. bandes : suites dont l'étendue est connue.
export function disposer(points: Point[]) {
  return { ...bornes(points), bandes: grouper(points.filter((q) => q.bas !== null)), ...graduer(Math.max(...points.map((p) => p.haut ?? p.valeur))) };
}

// Morceaux de la courbe, chacun repartant du dernier point du précédent : `sur` entre deux périodes voisines qui ont assez de valeurs. Un point seul fait un morceau.
export function decouper(points: Point[]) {
  const assez = (p: Point) => p.n >= ASSEZ, morceaux: { sur: boolean; suite: Point[] }[] = points.length === 1 ? [{ sur: assez(points[0]), suite: points }] : [];
  for (const [k, p] of points.slice(1).entries()) {
    const avant = points[k], sur = assez(avant) && assez(p) && p.tranche - avant.tranche === PAS_GLISSANT;
    if (morceaux.at(-1)?.sur === sur) morceaux.at(-1)!.suite.push(p); else morceaux.push({ sur, suite: [avant, p] });
  }
  return morceaux;
}

// Ce que dit un point, une ligne par idée. mots : { unite, qui, taux }.
export function dire({ n, valeur, bas, haut }: Point, { unite, qui, taux }: Mots): string[] {
  if (taux) return [`${nombre(valeur)} % ${taux}`, pluriel(n, qui)];
  return [`Médiane : ${pluriel(valeur, unite!)}`, bas !== null && `70 % ${bas === haut ? `à ${pluriel(bas, unite!)}` : `entre ${bas} et ${pluriel(haut!, unite!)}`}`, pluriel(n, qui)].filter((texte) => texte !== false);
}

// --- Parts cumulées : des aires empilées jusqu'à 100 % ---

// points : { tranche, n, parts: { valeur: nombre } } ; ordre : valeurs, de bas en haut. Rend { de, a, valeurs (celles qui sont présentes), suites } ; chaque période
// y gagne `etages` : valeur → [bas, haut], en %.
export function empiler(points: PointParts[], ordre: string[]) {
  const valeurs = ordre.filter((v) => points.some((p) => p.parts[v]));
  const suites = grouper(points.map((p): PointEmpile => {
    let somme = 0;
    return { ...p, etages: new Map(valeurs.map((v) => [v, [100 * somme / p.n, 100 * (somme += p.parts[v] ?? 0) / p.n]])) };
  }));
  return { ...bornes(points), valeurs, suites };
}

// Valeur dessinée à cet endroit, si la période en compte : entre deux périodes, l'aire de l'une peut déborder sur l'autre. avance : de 0 à 1 dans sa colonne ; part : en %.
export function toucher(suite: PointEmpile[], k: number, avance: number, part: number) {
  const p = suite[k], voisine = suite[avance < 0.5 ? k - 1 : k + 1] ?? p, poids = Math.abs(avance - 0.5);
  const trouvee = [...p.etages].find(([v, [, haut]]) => part <= haut * (1 - poids) + voisine.etages.get(v)![1] * poids)?.[0];
  return trouvee !== undefined && p.parts[trouvee] ? trouvee : undefined;
}

// De la plus grande part à la plus petite.
export const direParts = ({ n, parts }: Pick<PointParts, 'n' | 'parts'>, qui: string) => [...Object.entries(parts).sort(([, a], [, b]) => b - a).map(([v, m]) => `${v} : ${nombre(Math.round(100 * m / n))} % (${nombre(m)})`), pluriel(n, qui)];
