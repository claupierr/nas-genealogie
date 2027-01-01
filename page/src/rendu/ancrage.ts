// Boîte ouverte par un bouton, et placée contre lui.
import { limiter } from '../noyau/calcul.ts';

// Place, en position fixe, d'une boîte de cette largeur : sous ce qui l'ouvre, ou au-dessus s'il est en bas de l'écran.
export function ancrer(touche: HTMLElement, largeur: number) {
  const { left, top, bottom } = touche.getBoundingClientRect(), dessous = bottom < innerHeight / 2;
  return { left: `${limiter(left, 8, innerWidth - largeur - 8)}px`, top: dessous ? `${bottom + 8}px` : 'auto', bottom: dessous ? 'auto' : `${innerHeight - top + 8}px` };
}
