// Arbre à l'écran : son dessin, sa vue (déplacement, zoom), son cadrage. La page lui dit quoi montrer.
import type { PersonneLiee, Reglages } from '../noyau/modeles.ts';
import type { Pose } from '../noyau/repere.ts';
import { TELEPHONE } from '../noyau/adresse.ts';
import { placeDans, vueSur } from '../noyau/repere.ts';
import type { Coloration } from '../donnees/coloration.ts';
import type { Cadre, Disposition, Options } from '../donnees/disposition.ts';
import type { Marges } from '../gestes/vue.ts';
import { Vue } from '../gestes/vue.ts';
import { animer, arreterAnimation } from './animation.ts';
import { DessinArbre, LISIBLE } from './arbre.ts';

const ECHELLE_MIN = 0.45;  // à l'ouverture, jamais moins : en deçà, les cartes ne se lisent plus
const ECHELLE_LECTURE = 0.8;  // étape d'un lien, ou carte touchée de trop loin pour être lue
const MARGE = 8;

// placer : ce qu'il y a à dessiner, selon les filtres et les réglages ; lien : on y suit le lien entre deux personnes
export interface ArbreCharge { lien: boolean; placer: (o: Options) => Disposition }
type Garde = (p: PersonneLiee) => boolean;
export interface Affichage { arbre: ArbreCharge; garde: Garde; reglages: Pick<Reglages, 'conjoints' | 'fratries'>; coloration: Coloration }
type But = 'centre' | 'tout' | string;  // ou la clé d'une carte

export class SceneArbre {
  vue: Vue;
  dessin: DessinArbre;
  affichage: Affichage | null = null;
  disposition: Disposition | null = null;
  #largeur: number;
  #hauteur: number;
  #guet: ResizeObserver;
  #but: But | null = null;  // ce que montre la vue ; null dès qu'on la déplace
  #mienne = false;          // la vue bouge parce que la scène la mène
  #enCours = false;         // des cartes glissent, et la vue avec elles
  #vue = '';                // zone libre du dernier cadrage

  // marges() : ce que les volets recouvrent ; surBut(but) : ce que la vue montre vient de changer
  constructor(public cadre: HTMLElement, canvas: HTMLCanvasElement, blocs: HTMLElement, marges: () => Marges, surChoix: (ref: string) => void, public surBut: (but: But | null) => void) {
    this.vue = new Vue(cadre, () => {
      cadre.classList.toggle('de-loin', this.vue.echelle < LISIBLE);
      this.dessin.demander();
      if (!this.#mienne) this.#viser(null);
    }, { min: 0.15, max: 2.5 }, { selecteur: '#dessin, #blocs', visible: (v: Pose) => this.dessin.visible(v) }, false, marges);
    this.dessin = new DessinArbre(canvas, blocs, this.vue, surChoix);
    this.dessin.dimensionner();
    [this.#largeur, this.#hauteur] = [cadre.clientWidth, cadre.clientHeight];
    this.#guet = new ResizeObserver(() => this.#redimensionner());
    this.#guet.observe(cadre);
    // Vues de loin, les cartes ne sont pas des boutons : l'appui rapproche de l'endroit touché.
    cadre.addEventListener('click', (e) => {
      const place = this.vue.echelle < LISIBLE && this.disposition && e.target === canvas && this.dessin.proche(...placeDans(cadre, e));
      if (place) this.#aller(place.carte.cle);
    });
  }

  detruire() {
    this.#guet.disconnect();
    this.vue.detruire();
    this.dessin.detruire();
    arreterAnimation();
  }

  // recadrer : près de la personne centrale, ou tout le lien ; sinon la vue ne bouge que si plus personne n'y serait.
  montrer(affichage: Affichage, recadrer: boolean) {
    const { arbre, garde, coloration } = this.affichage = affichage, disposition = this.disposition = arbre.placer(this.#options());
    this.vue.zoom.min = Math.min(0.15, this.#echellePour(disposition.cadre));
    let suivre = (_: number) => {};
    if (recadrer || !this.dessin.verrait(disposition)) {
      this.#viser('centre');
      suivre = this.#mener('centre');
    }
    this.#enCours = true;
    this.dessin.montrer(disposition, { coloration, garde, chemin: disposition.chemin ?? null }, (k) => {
      suivre(k);
      if (k < 1) return;
      this.#enCours = false;
      this.revoir();
    });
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
  recadrer() { this.#aller('centre'); }
  toutVoir() { this.#aller('tout'); }

  // Étape d'un lien : mise en évidence, et amenée au milieu.
  montrerEtape(k: number | null) {
    const cle = k === null ? null : this.disposition?.chemin?.etapes[k] ?? null;
    this.dessin.designer(cle);
    if (cle) this.#aller(cle);
  }

  // Cette personne a une carte ici, même hors de l'écran.
  porte(ref: string) { return !!this.#carteDe(ref); }

  // Personne choisie : mise en évidence si elle n'est pas au centre ; `aller` : amenée au milieu.
  choisir(ref: string, aller: boolean) {
    const carte = this.#carteDe(ref);
    this.dessin.designer(carte && !carte.centrale ? carte.cle : null);
    if (carte && aller) this.#aller(carte.cle);
  }

  #carteDe(ref: string) { return this.disposition?.cartes.find((c) => c.personne?.ref === ref && !c.relais); }

  // Les volets ont changé de taille : le dessin s'y recadre tant que personne ne l'a déplacé.
  revoir() {
    if (!this.disposition || !this.#but || this.#enCours || this.#vue === this.#zone()) return;
    this.#mener(this.#but)(1);
  }

  #viser(but: But | null) {
    if (this.#but === but) return;
    this.#but = but;
    this.surBut(but);
  }

  #zone() { return Object.values(this.vue.zone()).join(); }

  #aller(but: But) {
    if (!this.disposition) return;
    if (this.#enCours) this.dessin.arriver();  // une animation à la fois : celle des cartes s'achève d'un coup
    this.#enCours = false;
    this.#viser(but);
    animer(this.#mener(but));
  }

  // Trajet vers ce but, mené par la scène.
  #mener(but: But) {
    const aller = this.vue.trajet(this.#cadrage(but));
    this.#vue = this.#zone();
    return (k: number) => {
      this.#mienne = true;
      aller(k);
      this.#mienne = false;
    };
  }

  #options(): Options {
    const { garde, reglages: { conjoints, fratries } } = this.affichage!, petit = TELEPHONE.matches, proches = petit ? [2, 2] : [3, 2];
    const carte = petit ? { l: 86, h: 58, centrale: 116, ecart: 8 } : { l: 104, h: 62, centrale: 134, ecart: 12 };
    const pas = (this.cadre.clientHeight - this.vue.marges().h - carte.h - 60) / (proches[0] + proches[1]);
    return { garde, conjoints, fratries, carte, pas: Math.min(carte.h + 74, Math.max(carte.h + 60, pas)), proches };
  }

  #echellePour({ x1, x2, y1, y2 }: Cadre) {
    const { l, h } = this.vue.zone();
    return Math.min(1, (l - 2 * MARGE) / (x2 - x1), (h - 2 * MARGE) / (y2 - y1));
  }

  #cadrage(but: But) {
    const { cadre, proche } = this.disposition!, carte = this.dessin.places.get(but)?.carte;
    const { lien } = this.affichage!.arbre;
    if (carte) return vueSur([carte.x, carte.y], this.vue.milieu(), Math.max(this.vue.echelle, lien || this.vue.echelle < LISIBLE ? ECHELLE_LECTURE : ECHELLE_MIN), 0);
    return but === 'tout' ? this.#montrant(cadre, 0) : this.#montrant(proche, lien ? LISIBLE : ECHELLE_MIN);
  }

  // Montre toute la zone, ou la personne centrale au milieu si la zone est trop grande pour l'échelle minimale.
  #montrant(vise: Cadre, minimum: number) {
    const echelle = Math.max(minimum, this.#echellePour(vise)), { x, y, l, h } = this.vue.zone();
    const caler = (taille: number, a: number, b: number) => ((b - a) * echelle <= taille ? (taille - (a + b) * echelle) / 2 : taille / 2);
    return { x: x + caler(l, vise.x1, vise.x2), y: y + caler(h, vise.y1, vise.y2), echelle };
  }

  #redimensionner() {
    this.dessin.dimensionner();
    const { clientWidth: l, clientHeight: h } = this.cadre, change = l !== this.#largeur;
    if (!l) return;
    const plusHaut = h !== this.#hauteur;
    [this.#largeur, this.#hauteur] = [l, h];
    if (this.affichage && change) this.montrer(this.affichage, true);
    else if (plusHaut) this.revoir();
  }
}
