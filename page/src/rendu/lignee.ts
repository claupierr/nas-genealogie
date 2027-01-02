// Canvas d'une lignée (arbre, constellation) : couleurs communes, couleur de chaque personne, liens tracés ensemble.
import { encreSur } from '../donnees/palettes.ts';
import type { Palettes } from './couleurs.ts';
import { cssDe } from './couleurs.ts';
import { couleur } from '../noyau/theme.ts';
import { Toile } from './toile.ts';

interface CouleursLignee { texte: string; discret: string; fond: string; centre: string; nom: string }
export interface Trace { chemin: Path2D; nomCouleur: string | null; epaisseur: number; opacite: number; pointille: boolean; devant: boolean }

const POINTILLE = [2, 7];  // pixels : lien par-dessus des générations écartées

export abstract class ToileLignee extends Toile<CouleursLignee> {
  teintes = new Map<string | null, string>();
  encres = new Map<string, string>();
  papier = 'surface';  // couleur derrière le dessin (css/app.css)
  palettes: Palettes = {};

  // Au premier dessin, puis après un changement de thème ; faux si elles étaient déjà lues.
  lireCouleurs() {
    if (this.couleurs) return false;
    this.couleurs = { texte: couleur('texte'), discret: couleur('texte-2'), fond: couleur(this.papier), centre: couleur('or'), nom: couleur('station') };
    this.oublierTeintes();
    return true;
  }

  // La palette a pu changer.
  oublierTeintes() { this.teintes = new Map(); }

  // nomCouleur : rendu par donnees/coloration.ts
  teinte(nomCouleur: string | null) {
    if (!this.teintes.has(nomCouleur)) this.teintes.set(nomCouleur, cssDe(nomCouleur, this.palettes));
    return this.teintes.get(nomCouleur)!;
  }

  // Encre lisible sur cette couleur CSS, que le Canvas sait relire en « #rrvvbb ».
  encre(teinte: string) {
    if (!this.encres.has(teinte)) {
      this.ctx.fillStyle = teinte;
      const lue = String(this.ctx.fillStyle);
      this.encres.set(teinte, encreSur([1, 3, 5].map((i) => parseInt(lue.slice(i, i + 2), 16) / 255)));
    }
    return this.encres.get(teinte)!;
  }

  // traces : clé → { chemin (Path2D), nomCouleur, epaisseur, opacite, pointille, devant (par-dessus les autres) }. Les liens de même style n'en font
  // qu'un : bien plus rapide que des milliers de petits.
  tracer(traces: Map<string, Trace>) {
    const { ctx } = this;
    for (const { chemin, nomCouleur, epaisseur, opacite, pointille } of [...traces.values()].sort((a, b) => Number(a.devant) - Number(b.devant))) {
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
