// Barres et colonnes des statistiques. Chaque nombre est un bouton qui ouvre la liste de ce qu'il compte.
import { creer } from '../noyau/dom.js';
import { enTitre, nombre } from '../noyau/format.js';
import { colonnes, periode } from '../donnees/statistiques.js';
import { annoncer } from './bulle.js';

const HAUTEUR = 72;  // de la plus haute colonne, en pixels

// Une ligne : libellé, barre, nombre. maximum : le plus grand nombre de la carte.
export const ligneBarre = (l, maximum, detail, ouvrir) => creer('li', {}, creer('button', { type: 'button', className: 'ligne-n', onclick: ouvrir },
  creer('span', { className: 'libelle' }, enTitre(l.libelle), detail && creer('small', { textContent: detail })),
  creer('span', { className: 'barre-n' }, l.n > 0 && creer('span', { style: `width: ${100 * l.n / maximum}%` })),
  creer('span', { className: 'total', textContent: nombre(l.n) })));

// Une colonne par période ; choisie : période de la liste affichée.
export function histogramme(evolution, choisie, surPeriode) {
  const suite = colonnes(evolution), maximum = Math.max(...suite.map((c) => c.n));
  let marquee = false;  // seule la plus haute colonne porte son nombre
  return creer('div', { className: 'colonnes', role: 'group', ariaLabel: 'Par période' }, suite.map((c) => {
    const haute = !marquee && c.n === maximum;
    marquee ||= haute;
    const bouton = creer('button', { type: 'button', ariaPressed: c.tranche === choisie, ariaLabel: `${periode(c.tranche)} : ${nombre(c.n)}`, onclick: () => surPeriode(c.tranche === choisie ? null : c.tranche) },
      haute && creer('span', { className: 'sommet', textContent: nombre(c.n) }),
      creer('span', { className: 'colonne-n', style: `height: ${Math.max(c.n ? 2 : 0, HAUTEUR * c.n / maximum)}px` }),
      creer('span', { className: 'an', textContent: c.tranche % 100 === 0 || suite.length < 4 ? c.tranche : '' }));
    annoncer(bouton, periode(c.tranche), [`${nombre(c.n)} au total`]);
    return bouton;
  }));
}
