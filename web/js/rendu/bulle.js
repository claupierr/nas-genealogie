// Info-bulle d'une période, dans un histogramme ou un graphe. Elle redit ce que son bouton annonce déjà aux lecteurs d'écran.
import { creer } from '../noyau/dom.js';

const bulle = creer('div', { id: 'bulle', hidden: true });
document.body.append(bulle);

// lignes : textes, un par ligne.
export function annoncer(element, titre, lignes) {
  const montrer = () => {
    bulle.replaceChildren(creer('b', { textContent: titre }), ...lignes.map((texte) => creer('p', { textContent: texte })));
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
