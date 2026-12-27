// Barres et colonnes des statistiques. Chaque nombre est un bouton qui ouvre la liste de ce qu'il compte.
import { creer } from '../noyau/dom.js';
import { enTitre, nombre } from '../noyau/format.js';
import { colonnes, periode, somme } from '../donnees/statistiques.js';
import { annoncer } from './bulle.js';
import { nomBranche, teinte } from './branches.js';

const HAUTEUR = 72;  // de la plus haute colonne, en pixels

const morceaux = (n, branches, cote) => branches.map((b, k) => n[k] > 0 && creer('span', { dataset: { teinte: teinte(b) }, style: `${cote}: ${100 * n[k] / somme(n)}%` }));
const barre = (n, branches, part) => creer('span', { className: 'barre-n' }, creer('span', { style: `width: ${100 * part}%` }, morceaux(n, branches, 'flex-basis')));
const textes = (l, detail) => creer('span', { className: 'libelle' }, enTitre(l.libelle), detail && creer('small', { textContent: detail }));

// Une ligne : libellé, barre partagée entre les branches, total. maximum : le plus grand total de la carte.
export function ligneBarre(l, branches, maximum, detail, ouvrir) {
  const total = somme(l.n), bouton = creer('button', { type: 'button', className: 'ligne-n', onclick: () => ouvrir({}) },
    textes(l, detail), barre(l.n, branches, total / maximum), creer('span', { className: 'total', textContent: nombre(total) }));
  annoncer(bouton, [enTitre(l.libelle), detail].filter(Boolean).join(', '), l.n, branches);
  return creer('li', {}, bouton);
}

// Comparaison des branches, hors descendance commune (0) : une barre chacune, longue comme sa part des personnes renseignées de cette branche.
// connus : ces personnes, par branche.
const enPart = (p) => (p > 0 && p < 0.001 ? '< 0,1 %' : `${(100 * p).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} %`);
const part = (l, connus, k) => (connus[k] ? l.n[k] / connus[k] : 0);
export const partMaximale = (l, branches, connus) => Math.max(...branches.map((b, k) => (b ? part(l, connus, k) : 0)));

export function ligneComparee(l, branches, connus, maximum, detail, ouvrir) {
  return creer('li', { className: 'comparee' }, textes(l, detail), ...branches.map((b, k) => b > 0 && connus[k] > 0 && creer('button', { type: 'button', className: 'ligne-n', onclick: () => ouvrir({ branche: b }) },
    creer('span', { className: 'libelle discret', textContent: nomBranche(b) }), barre(branches.map((_, j) => (j === k ? l.n[k] : 0)), branches, part(l, connus, k) / maximum),
    creer('span', { className: 'total' }, nombre(l.n[k]), creer('small', { textContent: enPart(part(l, connus, k)) })))));
}

// Évolution : une colonne par période, choisie : période de la liste affichée.
export function histogramme(evolution, branches, choisie, surPeriode) {
  const suite = colonnes(evolution), maximum = Math.max(...suite.map((c) => somme(c.n)));
  let marquee = false;  // seule la plus haute colonne porte son nombre
  return creer('div', { className: 'colonnes', role: 'group', ariaLabel: 'Évolution par période' }, suite.map((c) => {
    const total = somme(c.n), haute = !marquee && total === maximum;
    marquee ||= haute;
    const bouton = creer('button', { type: 'button', ariaPressed: c.tranche === choisie, ariaLabel: `${periode(c.tranche)} : ${nombre(total)}`, onclick: () => surPeriode(c.tranche === choisie ? null : c.tranche) },
      haute && creer('span', { className: 'sommet', textContent: nombre(total) }),
      creer('span', { className: 'colonne-n', style: `height: ${Math.max(total ? 2 : 0, HAUTEUR * total / maximum)}px` }, morceaux(c.n, branches, 'flex-basis').reverse()),
      creer('span', { className: 'an', textContent: c.tranche % 100 === 0 || suite.length < 4 ? c.tranche : '' }));
    annoncer(bouton, periode(c.tranche), c.n, branches);
    return bouton;
  }));
}
