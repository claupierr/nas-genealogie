// Graphe d'évolution : valeur centrale de chaque période en trait net, étendue habituelle en fond clair. Toucher une période ouvre la liste de ce qu'elle compte.
import { creer, creerSvg } from '../noyau/dom.js';
import { ANS_PAR_TRANCHE, ASSEZ, dire, disposer, reperes } from '../donnees/evolution.js';
import { periode } from '../donnees/statistiques.js';
import { annoncer } from './bulle.js';

const [L, H] = [340, 190], MARGES = { gauche: 32, droite: 10, haut: 10, bas: 24 }, SEULE = 6;  // SEULE : demi-largeur d'une bande sans voisine

// mots : voir donnees/evolution.js ; surPeriode(tranche)
export function courbe(points, mots, surPeriode) {
  const { de, a, pas, sommet, bandes } = disposer(points);
  const x = (annee) => MARGES.gauche + (annee - de) / (a - de) * (L - MARGES.gauche - MARGES.droite), y = (v) => H - MARGES.bas - v / sommet * (H - MARGES.haut - MARGES.bas);
  const milieu = (p) => x(p.tranche + ANS_PAR_TRANCHE / 2), suite = (coins) => coins.map(([u, v]) => `${u.toFixed(1)},${v.toFixed(1)}`).join(' L');
  const cadre = creerSvg('svg', { viewBox: `0 0 ${L} ${H}`, 'aria-hidden': 'true' });
  for (let v = 0; v <= sommet; v += pas) {
    cadre.append(creerSvg('line', { x1: MARGES.gauche, x2: L - MARGES.droite, y1: y(v), y2: y(v) }), creerSvg('text', { x: MARGES.gauche - 7, y: y(v) + 4, 'text-anchor': 'end' }, String(v)));
  }
  for (const t of reperes(de, a)) cadre.append(creerSvg('text', { x: Math.min(x(t), L - 16), y: H - 6, 'text-anchor': 'middle' }, String(t)));
  for (const bande of bandes) {
    const bord = (p, cote) => (bande.length > 1 ? [milieu(p)] : [milieu(p) - SEULE, milieu(p) + SEULE]).map((u) => [u, y(p[cote])]);
    cadre.append(creerSvg('path', { class: 'bande', d: `M${suite([...bande.flatMap((p) => bord(p, 'haut')), ...bande.flatMap((p) => bord(p, 'bas')).reverse()])}Z` }));
  }
  cadre.append(creerSvg('path', { class: 'mediane', d: `M${suite(points.map((p) => [milieu(p), y(p.valeur)]))}` }),
    ...points.map((p) => creerSvg('circle', { class: p.n < ASSEZ ? 'creux' : '', cx: milieu(p), cy: y(p.valeur), r: 4.5 })));
  return creer('div', { className: 'evolution', role: 'group', ariaLabel: 'Évolution, par 25 ans' }, cadre, points.map((p) => {
    const textes = dire(p, mots), bouton = creer('button', { type: 'button', dataset: { tranche: p.tranche }, ariaLabel: `${periode(p.tranche)} : ${textes.join(', ')}`,
      style: `left: ${100 * x(p.tranche) / L}%; width: ${100 * (x(p.tranche + ANS_PAR_TRANCHE) - x(p.tranche)) / L}%`, onclick: () => surPeriode(p.tranche) });
    annoncer(bouton, periode(p.tranche), textes);
    return bouton;
  }));
}
