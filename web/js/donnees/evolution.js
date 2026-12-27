// Graphe d'évolution sans page : étendue des axes, bandes, texte d'un point.
import { nombre, pluriel } from '../noyau/format.js';

export const ANS_PAR_TRANCHE = 25;
export const ASSEZ = 5;  // valeurs dans une période : en dessous, le point est creux et n'a pas de bande (comme calculs/evolutions.py)
const PAS = [1, 2, 5, 10, 20, 25, 50], GRADUATIONS = 4;

// Axe des valeurs, de zéro à un compte rond.
export function graduer(plusHaute) {
  const pas = PAS.find((p) => plusHaute <= p * GRADUATIONS) ?? PAS.at(-1);
  return { pas, sommet: Math.max(1, Math.ceil(plusHaute / pas)) * pas };
}

// Années écrites sous le graphe : tous les 25, 50 ou 100 ans selon sa longueur.
export function reperes(de, a) {
  const pas = a - de > 200 ? 100 : a - de > 75 ? 50 : 25, suite = [];
  for (let t = Math.ceil(de / pas) * pas; t <= a; t += pas) suite.push(t);
  return suite;
}

// points : ceux du serveur, { tranche, n, valeur, bas, haut }, dans l'ordre. bandes : suites de périodes voisines dont l'étendue est connue.
export function disposer(points) {
  const bandes = [];
  for (const p of points.filter((q) => q.bas !== null)) {
    if (bandes.length && p.tranche - bandes.at(-1).at(-1).tranche === ANS_PAR_TRANCHE) bandes.at(-1).push(p); else bandes.push([p]);
  }
  const de = points[0].tranche, a = points.at(-1).tranche + ANS_PAR_TRANCHE;
  return { de, a, bandes, ...graduer(Math.max(...points.map((p) => p.haut ?? p.valeur))) };
}

// Ce que dit un point, une ligne par idée. mots : { unite, qui, taux }.
export function dire({ n, valeur, bas, haut }, { unite, qui, taux }) {
  if (taux) return [`${nombre(valeur)} % ${taux}`, pluriel(n, qui)];
  return [`Médiane : ${pluriel(valeur, unite)}`, bas !== null && `70 % ${bas === haut ? `à ${pluriel(bas, unite)}` : `entre ${bas} et ${pluriel(haut, unite)}`}`, pluriel(n, qui)].filter(Boolean);
}
