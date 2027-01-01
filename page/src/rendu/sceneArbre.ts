// Arbre à l'écran : son dessin, sa vue (déplacement, zoom), son cadrage. La page lui dit quoi montrer.
import type { PersonneLiee, Reglages } from '../noyau/modeles.ts';
import type { Pose } from '../noyau/repere.ts';
import { TELEPHONE } from '../noyau/adresse.ts';
import { placeDans, vueSur } from '../noyau/repere.ts';
import type { Coloration, Lignee } from '../donnees/coloration.ts';
import type { Cadre, Disposition, Options } from '../donnees/disposition.ts';
import { Vue } from '../gestes/vue.ts';
import { animer, arreterAnimation } from './animation.ts';
import { DessinArbre, LISIBLE } from './arbre.ts';

const ECHELLE_MIN = 0.45;  // à l'ouverture, jamais moins : en deçà, les cartes ne se lisent plus
const ECHELLE_LECTURE = 0.8;
const MARGE = 8;

// lien : c'est le lien entre deux personnes ; centre : personne toujours montrée ; cousins : combien à chaque degré, sauf pour un lien ; avis : à dire à l'ouverture
export interface ArbreCharge { cle: string; centre?: string; lien: boolean; lignee: Lignee; cousins?: number[]; placer: (o: Options) => Disposition; avis: string }
type Garde = (p: PersonneLiee) => boolean;
export interface Affichage { arbre: ArbreCharge; garde: Garde; reglages: Reglages; coloration: Coloration }

export class SceneArbre {
  vue: Vue;
  dessin: DessinArbre;
  affichage: Affichage | null = null;
  disposition: Disposition | null = null;
  #largeur: number;
  #hauteur: number;
  #guet: ResizeObserver;

  constructor(public cadre: HTMLElement, canvas: HTMLCanvasElement, blocs: HTMLElement, surChoix: (ref: string) => void) {
    this.vue = new Vue(cadre, () => { cadre.classList.toggle('de-loin', this.vue.echelle < LISIBLE); this.dessin.demander(); }, { min: 0.15, max: 2.5 },
      { selecteur: '#dessin, #blocs', visible: (v: Pose) => this.dessin.visible(v) });
    this.dessin = new DessinArbre(canvas, blocs, this.vue, surChoix);
    this.dessin.dimensionner();
    [this.#largeur, this.#hauteur] = [cadre.clientWidth, cadre.clientHeight];
    this.#guet = new ResizeObserver(() => this.#redimensionner());
    this.#guet.observe(cadre);
    // Vues de loin, les cartes ne sont pas des boutons : l'appui rapproche de l'endroit touché.
    cadre.addEventListener('click', (e) => {
      const place = this.vue.echelle < LISIBLE && this.disposition && e.target === canvas && this.dessin.proche(...placeDans(cadre, e));
      if (place) this.#aller(vueSur([place.x, place.y], [cadre.clientWidth / 2, cadre.clientHeight / 2], ECHELLE_LECTURE, 0));
    });
  }

  detruire() {
    this.#guet.disconnect();
    this.vue.detruire();
    this.dessin.detruire();
    arreterAnimation();
  }

  // recadrer : près de la personne centrale ; sinon la vue ne bouge que si plus personne n'y serait.
  montrer(affichage: Affichage, recadrer: boolean) {
    const { arbre, garde, coloration } = this.affichage = affichage, disposition = this.disposition = arbre.placer(this.#options());
    this.vue.zoom.min = Math.min(0.15, this.#echellePour(disposition.cadre));
    this.dessin.montrer(disposition, { coloration, garde, chemin: disposition.chemin ?? null },
      recadrer || !this.dessin.verrait(disposition) ? this.vue.trajet(this.#presDuCentre()) : () => {});
  }

  colorer(coloration: Coloration) {
    if (!this.affichage) return;
    this.affichage.coloration = coloration;
    this.dessin.colorer(coloration);
  }

  // Pendant un geste sur la frise : les personnes écartées disparaissent, les autres ne bougent pas.
  filtrer(garde: Garde) {
    if (!this.affichage) return;
    this.affichage.garde = garde;
    this.dessin.filtrer(garde);
  }

  zoomer(facteur: number) { this.vue.zoomer(facteur); }
  recadrer() { if (this.disposition) this.#aller(this.#presDuCentre()); }
  toutVoir() { if (this.disposition) this.#aller(this.#cadrage(this.disposition.cadre, 0)); }

  #aller(but: Omit<Pose, 'angle'>) { animer(this.vue.trajet(but)); }

  #options(): Options {
    const { garde, reglages: { conjoints, fratries } } = this.affichage!, petit = TELEPHONE.matches, proches = petit ? [2, 2] : [3, 2];
    const carte = petit ? { l: 86, h: 58, centrale: 116, ecart: 8 } : { l: 104, h: 62, centrale: 134, ecart: 12 };
    const pas = (this.cadre.clientHeight - carte.h - 60) / (proches[0] + proches[1]);
    return { garde, conjoints, fratries, carte, pas: Math.min(carte.h + 74, Math.max(carte.h + 50, pas)), proches };
  }

  #echellePour({ x1, x2, y1, y2 }: Cadre) {
    return Math.min(1, (this.cadre.clientWidth - 2 * MARGE) / (x2 - x1), (this.cadre.clientHeight - 2 * MARGE) / (y2 - y1));
  }

  // Montre toute la zone, ou la personne centrale au milieu si la zone est trop grande pour l'échelle minimale.
  #cadrage(zone: Cadre, minimum: number) {
    const echelle = Math.max(minimum, this.#echellePour(zone));
    const caler = (taille: number, a: number, b: number) => ((b - a) * echelle <= taille ? (taille - (a + b) * echelle) / 2 : taille / 2);
    return { x: caler(this.cadre.clientWidth, zone.x1, zone.x2), y: caler(this.cadre.clientHeight, zone.y1, zone.y2), echelle };
  }

  #presDuCentre() {
    const { proche, large } = this.disposition!;
    if (!this.affichage!.arbre.lien) return this.#cadrage(proche, ECHELLE_MIN);
    return this.#cadrage(large && this.#echellePour(large) >= LISIBLE ? large : proche, LISIBLE);  // toutes les branches d'un lien si elles se lisent, au moins ses deux bouts
  }

  #redimensionner() {
    this.dessin.dimensionner();
    const { clientWidth: l, clientHeight: h } = this.cadre, change = l !== this.#largeur || (this.affichage?.arbre.lien && h !== this.#hauteur);  // la phrase du lien, au téléphone, prend de la hauteur
    if (l) [this.#largeur, this.#hauteur] = [l, h];
    if (this.affichage && l && change) this.montrer(this.affichage, true);
  }
}
