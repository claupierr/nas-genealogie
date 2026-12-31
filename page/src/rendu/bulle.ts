// Info-bulle d'une période, dans un histogramme ou un graphe, ou d'une personne de la constellation. Elle redit ce que la page dit déjà aux lecteurs d'écran.
import type { FocusEvent, PointerEvent } from 'react';
import { limiter } from '../noyau/calcul.ts';
import { creer } from '../noyau/dom.ts';

const bulle = creer('div', { id: 'bulle', hidden: true });

export const cacherBulle = () => { bulle.hidden = true; };

type Cible = Pick<DOMRect, 'left' | 'width' | 'top' | 'bottom'>;  // dans la fenêtre

// breve : sur une ligne, sans cadre.
export function montrerBulle(cible: Cible, titre: string, lignes: string[], breve = false) {
  if (!bulle.isConnected) document.body.append(bulle);
  bulle.replaceChildren(creer('b', { textContent: titre }), ...lignes.map((texte) => creer('p', { textContent: texte })));
  bulle.classList.toggle('breve', breve);
  bulle.hidden = false;
  const { offsetWidth: l, offsetHeight: h } = bulle;
  bulle.style.left = `${limiter(cible.left + cible.width / 2 - l / 2, 8, innerWidth - l - 8)}px`;
  bulle.style.top = `${cible.top - h - 6 > 0 ? cible.top - h - 6 : cible.bottom + 6}px`;
}

// Propriétés à donner à l'élément annoncé. lignes : textes, un par ligne.
export const annoncer = (titre: string, lignes: string[]) => ({
  onPointerEnter: (e: PointerEvent) => { if (e.pointerType === 'mouse') montrerBulle(e.currentTarget.getBoundingClientRect(), titre, lignes); },
  onFocus: (e: FocusEvent) => { if (e.currentTarget.matches(':focus-visible')) montrerBulle(e.currentTarget.getBoundingClientRect(), titre, lignes); },
  onPointerLeave: cacherBulle, onBlur: cacherBulle, onClickCapture: cacherBulle,
});
