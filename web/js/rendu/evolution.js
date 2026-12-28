// Graphes d'évolution, par périodes. Courbe : valeur centrale en trait net, étendue habituelle en fond clair. Aires : parts empilées jusqu'à 100 %.
// Toucher une période ouvre la liste de ce qu'elle compte ; dans les aires, celle de la valeur touchée.
import { creer, creerSvg } from '../noyau/dom.js';
import { ANS_PAR_TRANCHE, ASSEZ, dire, direParts, disposer, empiler, reperes, toucher } from '../donnees/evolution.js';
import { periode } from '../donnees/statistiques.js';
import { annoncer } from './bulle.js';
import { cssDe } from './couleurs.js';
import { bouton } from './elements.js';

const [L, H] = [340, 190], MARGES = { gauche: 32, droite: 10, haut: 10, bas: 24 }, SEULE = 6;  // SEULE : demi-largeur d'une bande sans voisine
const HAUTEUR = H - MARGES.haut - MARGES.bas;

const suivre = (coins) => coins.map(([u, v]) => `${u.toFixed(1)},${v.toFixed(1)}`).join(' L');

// Années en bas, valeurs à gauche. Rend le graphe à remplir et la place d'une année et d'une valeur.
function tracerAxes({ de, a, pas, sommet }) {
  const x = (annee) => MARGES.gauche + (annee - de) / (a - de) * (L - MARGES.gauche - MARGES.droite), y = (v) => H - MARGES.bas - v / sommet * HAUTEUR;
  const cadre = creerSvg('svg', { viewBox: `0 0 ${L} ${H}`, 'aria-hidden': 'true' });
  for (let v = 0; v <= sommet; v += pas) {
    cadre.append(creerSvg('line', { x1: MARGES.gauche, x2: L - MARGES.droite, y1: y(v), y2: y(v) }), creerSvg('text', { x: MARGES.gauche - 7, y: y(v) + 4, 'text-anchor': 'end' }, String(v)));
  }
  for (const t of reperes(de, a)) cadre.append(creerSvg('text', { x: Math.min(x(t), L - 16), y: H - 6, 'text-anchor': 'middle' }, String(t)));
  return { cadre, x, y };
}

// Contour fermé entre les valeurs basse et haute de périodes voisines ; une période seule a une largeur à elle. bornesDe(p) : [basse, haute]
function contour(suite, x, y, bornesDe) {
  const milieu = (p) => x(p.tranche + ANS_PAR_TRANCHE / 2), bord = (p, cote) => (suite.length > 1 ? [milieu(p)] : [milieu(p) - SEULE, milieu(p) + SEULE]).map((u) => [u, y(bornesDe(p)[cote])]);
  return `M${suivre([...suite.flatMap((p) => bord(p, 1)), ...suite.flatMap((p) => bord(p, 0)).reverse()])}Z`;
}

// Un bouton par période, sur toute la hauteur. textesDe(p) ; surClic(p, e)
const poser = (nom, cadre, points, x, textesDe, surClic) => creer('div', { className: 'evolution', role: 'group', ariaLabel: nom }, cadre, points.map((p) => {
  const textes = textesDe(p), touche = bouton({ dataset: { tranche: p.tranche }, ariaLabel: `${periode(p.tranche)} : ${textes.join(', ')}`,
    style: `left: ${100 * x(p.tranche) / L}%; width: ${100 * (x(p.tranche + ANS_PAR_TRANCHE) - x(p.tranche)) / L}%`, onclick: (e) => surClic(p, e) });
  annoncer(touche, periode(p.tranche), textes);
  return touche;
}));

// mots : voir donnees/evolution.js ; surPeriode(tranche)
export function courbe(points, mots, surPeriode) {
  const { bandes, ...etendue } = disposer(points), { cadre, x, y } = tracerAxes(etendue), milieu = (p) => x(p.tranche + ANS_PAR_TRANCHE / 2);
  cadre.append(...bandes.map((bande) => creerSvg('path', { class: 'bande', d: contour(bande, x, y, (p) => [p.bas, p.haut]) })),
    creerSvg('path', { class: 'mediane', d: `M${suivre(points.map((p) => [milieu(p), y(p.valeur)]))}` }),
    ...points.map((p) => creerSvg('circle', { class: p.n < ASSEZ ? 'creux' : '', cx: milieu(p), cy: y(p.valeur), r: 4.5 })));
  return poser('Évolution, par 25 ans', cadre, points, x, (p) => dire(p, mots), (p) => surPeriode(p.tranche));
}

// ordre : valeurs, de bas en haut ; couleurDe(valeur) : nom de donnees/coloration.js ; surPart(tranche, valeur, ou undefined pour toute la période)
export function aires(points, ordre, { qui }, couleurDe, surPart) {
  const { de, a, valeurs, suites } = empiler(points, ordre), { cadre, x, y } = tracerAxes({ de, a, pas: 25, sommet: 100 });
  for (const suite of suites) {
    cadre.append(...valeurs.filter((v) => suite.some((p) => p.parts[v])).map((v) => creerSvg('path', { class: 'aire', fill: cssDe(couleurDe(v)), d: contour(suite, x, y, (p) => p.etages.get(v)) })),
      ...suite.filter((p) => p.n < ASSEZ).map((p) => creerSvg('rect', { class: 'voile', x: x(p.tranche), y: MARGES.haut, width: x(p.tranche + ANS_PAR_TRANCHE) - x(p.tranche), height: HAUTEUR })));
  }
  return poser('Parts, par 25 ans', cadre, points, x, (p) => direParts(p, qui), (p, e) => {
    const suite = suites.find((s) => s.some((q) => q.tranche === p.tranche)), k = suite.findIndex((q) => q.tranche === p.tranche);
    const colonne = e.currentTarget.getBoundingClientRect(), graphe = cadre.getBoundingClientRect(), hauteur = (e.clientY - graphe.top) / graphe.height * H;
    surPart(p.tranche, e.detail ? toucher(suite, k, (e.clientX - colonne.left) / colonne.width, 100 * (H - MARGES.bas - hauteur) / HAUTEUR) : undefined);  // detail nul : au clavier
  });
}
