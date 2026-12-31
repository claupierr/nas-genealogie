// Canvas d'un écran : taille, densité, couleurs du thème, textes lisibles sur n'importe quel trait. Une classe dérivée fournit `dessiner()`.
import { suivreTheme } from '../noyau/theme.ts';

export const POLICE = '500 12.5px Roboto, system-ui, sans-serif';
export const NOM = '600 13.5px Roboto, system-ui, sans-serif';  // d'une personne de la constellation

export interface Ligne { texte: string; y: number; encre: string; police: string }

// C : couleurs du thème que lit la classe dérivée.
export abstract class Toile<C> {
  ctx: CanvasRenderingContext2D;
  largeurs = new Map<string, number>();
  couleurs: C | null = null;  // relues au prochain dessin
  densite = 1; l = 0; h = 0;
  image: number | null = null;
  #fermeture = new AbortController();

  constructor(public canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
    this.#fermeture.signal.addEventListener('abort', suivreTheme(() => { this.couleurs = null; this.demander(); }));
    document.fonts.addEventListener('loadingdone', () => { this.largeurs.clear(); this.demander(); }, { signal: this.#fermeture.signal });
  }

  abstract dessiner(): void;

  // L'écran est quitté.
  detruire() {
    this.#fermeture.abort();
    if (this.image !== null) cancelAnimationFrame(this.image);
  }

  // Une seule image par rafraîchissement de l'écran, quel que soit le nombre de demandes.
  demander() {
    this.image ??= requestAnimationFrame(() => { this.image = null; this.dessiner(); });
  }

  dimensionner() {
    this.densite = Math.min(2, devicePixelRatio || 1);
    this.l = this.canvas.clientWidth;
    this.h = this.canvas.clientHeight;
    this.canvas.width = Math.round(this.l * this.densite);
    this.canvas.height = Math.round(this.h * this.densite);
    this.demander();
  }

  // Ce point de l'écran est dans le dessin.
  dedans(x: number, y: number) {
    return x > 0 && x < this.l && y > 0 && y < this.h;
  }

  effacer() {
    this.ctx.setTransform(this.densite, 0, 0, this.densite, 0, 0);
    this.ctx.clearRect(0, 0, this.l, this.h);
    this.ctx.lineCap = 'round';
  }

  mesurer(texte: string, police = POLICE) {
    const cle = `${police} ${texte}`;
    if (!this.largeurs.has(cle)) { this.ctx.font = police; this.largeurs.set(cle, this.ctx.measureText(texte).width); }
    return this.largeurs.get(cle)!;
  }

  // Texte cerné de la couleur du fond.
  ecrire(texte: string, x: number, y: number, encre: string, fond: string) { this.ecrireLignes([{ texte, y, encre, police: POLICE }], x, fond); }

  // Tous les contours d'abord : celui d'une ligne ne mord pas sur la précédente.
  ecrireLignes(lignes: Ligne[], x: number, fond: string, alignement: CanvasTextAlign = 'center') {
    const { ctx } = this;
    ctx.textAlign = alignement;
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 4;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = fond;
    for (const { texte, y, police } of lignes) { ctx.font = police; ctx.strokeText(texte, x, y); }
    for (const { texte, y, police, encre } of lignes) { ctx.font = police; ctx.fillStyle = encre; ctx.fillText(texte, x, y); }
  }
}
