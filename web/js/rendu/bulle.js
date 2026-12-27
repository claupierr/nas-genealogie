// Info-bulle d'une barre ou d'une colonne : le nombre de chaque branche. Elle complète le dessin ; « Comparer » écrit les mêmes nombres.
import { creer } from '../noyau/dom.js';
import { nombre } from '../noyau/format.js';
import { somme } from '../donnees/statistiques.js';
import { nomBranche, teinte } from './branches.js';

const bulle = creer('div', { id: 'bulle', hidden: true });
document.body.append(bulle);

// n : nombres par branche, dans l'ordre de `branches` (identifiants).
export function annoncer(element, titre, n, branches) {
  const montrer = () => {
    bulle.replaceChildren(creer('b', { textContent: titre }), creer('p', {}, creer('b', { textContent: nombre(somme(n)) }), ' au total'),
      ...branches.map((b, k) => n[k] > 0 && creer('p', { dataset: { teinte: teinte(b) } }, creer('span', { className: 'puce' }), creer('b', { textContent: nombre(n[k]) }), nomBranche(b))).filter(Boolean));
    bulle.hidden = false;
    const cible = element.getBoundingClientRect(), { offsetWidth: l, offsetHeight: h } = bulle;
    bulle.style.left = `${Math.max(8, Math.min(innerWidth - l - 8, cible.left + cible.width / 2 - l / 2))}px`;
    bulle.style.top = `${cible.top - h - 6 > 0 ? cible.top - h - 6 : cible.bottom + 6}px`;
  };
  const cacher = () => { bulle.hidden = true; };
  element.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') montrer(); });
  element.addEventListener('focus', () => { if (element.matches(':focus-visible')) montrer(); });
  for (const fin of ['pointerleave', 'blur', 'click']) element.addEventListener(fin, cacher);
}
