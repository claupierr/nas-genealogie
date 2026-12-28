// Canvas d'un écran : taille, densité, couleurs du thème, textes lisibles sur n'importe quel trait. Une classe dérivée fournit `dessiner()`.
import { suivreTheme } from '../noyau/theme.ts';

const POLICE = '500 12.5px Roboto, system-ui, sans-serif';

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

  mesurer(texte: string) {
    if (!this.largeurs.has(texte)) { this.ctx.font = POLICE; this.largeurs.set(texte, this.ctx.measureText(texte).width); }
    return this.largeurs.get(texte)!;
  }

  // Texte cerné de la couleur du fond.
  ecrire(texte: string, x: number, y: number, encre: string, fond: string, alignement: CanvasTextAlign = 'center') {
    const { ctx } = this;
    ctx.font = POLICE;
    ctx.textAlign = alignement;
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 4;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = fond;
    ctx.strokeText(texte, x, y);
    ctx.fillStyle = encre;
    ctx.fillText(texte, x, y);
  }
}
