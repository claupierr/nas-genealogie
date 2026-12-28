// Info-bulle d'une période, dans un histogramme ou un graphe. Elle redit ce que son bouton annonce déjà aux lecteurs d'écran.
import type { FocusEvent, PointerEvent } from 'react';
import { limiter } from '../noyau/calcul.ts';
import { creer } from '../noyau/dom.ts';

const bulle = creer('div', { id: 'bulle', hidden: true });

export const cacherBulle = () => { bulle.hidden = true; };

function montrer(element: Element, titre: string, lignes: string[]) {
  if (!bulle.isConnected) document.body.append(bulle);
  bulle.replaceChildren(creer('b', { textContent: titre }), ...lignes.map((texte) => creer('p', { textContent: texte })));
  bulle.hidden = false;
  const cible = element.getBoundingClientRect(), { offsetWidth: l, offsetHeight: h } = bulle;
  bulle.style.left = `${limiter(cible.left + cible.width / 2 - l / 2, 8, innerWidth - l - 8)}px`;
  bulle.style.top = `${cible.top - h - 6 > 0 ? cible.top - h - 6 : cible.bottom + 6}px`;
}

// Propriétés à donner à l'élément annoncé. lignes : textes, un par ligne.
export const annoncer = (titre: string, lignes: string[]) => ({
  onPointerEnter: (e: PointerEvent) => { if (e.pointerType === 'mouse') montrer(e.currentTarget, titre, lignes); },
  onFocus: (e: FocusEvent) => { if (e.currentTarget.matches(':focus-visible')) montrer(e.currentTarget, titre, lignes); },
  onPointerLeave: cacherBulle, onBlur: cacherBulle, onClickCapture: cacherBulle,
});
