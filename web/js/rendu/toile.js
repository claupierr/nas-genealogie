// Canvas d'un écran : taille, densité, couleurs du thème, textes lisibles sur n'importe quel trait. Une classe dérivée fournit `dessiner()`.
export const POLICE = '500 12.5px Roboto, system-ui, sans-serif';

export const couleur = (nom) => getComputedStyle(document.documentElement).getPropertyValue(`--${nom}`).trim();

// surTheme() : le thème clair ou sombre vient de changer.
export function suivreTheme(surTheme) {
  new MutationObserver(surTheme).observe(document.documentElement, { attributeFilter: ['data-theme'] });
}

export class Toile {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.largeurs = new Map();
    this.couleurs = null;  // relues au prochain dessin
    suivreTheme(() => { this.couleurs = null; this.demander(); });
    document.fonts.addEventListener('loadingdone', () => { this.largeurs.clear(); this.demander(); });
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
  dedans(x, y) {
    return x > 0 && x < this.l && y > 0 && y < this.h;
  }

  effacer() {
    this.ctx.setTransform(this.densite, 0, 0, this.densite, 0, 0);
    this.ctx.clearRect(0, 0, this.l, this.h);
    this.ctx.lineCap = 'round';
  }

  mesurer(texte) {
    if (!this.largeurs.has(texte)) { this.ctx.font = POLICE; this.largeurs.set(texte, this.ctx.measureText(texte).width); }
    return this.largeurs.get(texte);
  }

  // Texte cerné de la couleur du fond.
  ecrire(texte, x, y, encre, fond, alignement = 'center') {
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
