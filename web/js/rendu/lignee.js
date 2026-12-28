// Canvas d'une lignée (arbre, constellation) : couleurs communes, couleur de chaque personne, liens tracés ensemble.
import { cssDe } from './couleurs.js';
import { Toile, couleur } from './toile.js';

const POINTILLE = [2, 7];  // pixels : lien par-dessus des générations écartées

export class ToileLignee extends Toile {
  // Au premier dessin, puis après un changement de thème ; faux si elles étaient déjà lues.
  lireCouleurs() {
    if (this.couleurs) return false;
    this.couleurs = { texte: couleur('texte'), discret: couleur('texte-2'), fond: couleur('surface'), centre: couleur('or') };
    this.oublierTeintes();
    return true;
  }

  // La palette a pu changer.
  oublierTeintes() { this.teintes = new Map(); }

  // nomCouleur : rendu par donnees/coloration.js
  teinte(nomCouleur) {
    if (!this.teintes.has(nomCouleur)) this.teintes.set(nomCouleur, cssDe(nomCouleur));
    return this.teintes.get(nomCouleur);
  }

  // traces : clé → { chemin (Path2D), nomCouleur, epaisseur, opacite, pointille, devant (par-dessus les autres) }. Les liens de même style n'en font
  // qu'un : bien plus rapide que des milliers de petits.
  tracer(traces) {
    const { ctx } = this;
    for (const { chemin, nomCouleur, epaisseur, opacite, pointille } of [...traces.values()].sort((a, b) => a.devant - b.devant)) {
      ctx.lineWidth = epaisseur;
      ctx.globalAlpha = opacite;
      ctx.strokeStyle = this.teinte(nomCouleur);
      ctx.setLineDash(pointille ? POINTILLE : []);
      ctx.stroke(chemin);
    }
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
  }
}
