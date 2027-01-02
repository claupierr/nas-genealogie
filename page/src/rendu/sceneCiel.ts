// Constellation à l'écran : son dessin, qui prend forme sous les yeux, sa vue (déplacement, zoom, rotation), son cadrage. La page lui dit quoi montrer.
import type { PersonneLiee } from '../noyau/modeles.ts';
import { TELEPHONE } from '../noyau/adresse.ts';
import { calme } from '../noyau/mouvement.ts';
import { DOIGT, cercleSous, placeDans, tourner, versSurface, vueSur } from '../noyau/repere.ts';
import { Attraction } from '../donnees/attraction.ts';
import type { Ciel, PersonneCiel } from '../donnees/ciel.ts';
import { lireCiel, orientations } from '../donnees/ciel.ts';
import { choisirCoudes } from '../donnees/coudes.ts';
import { restreindre } from '../donnees/restriction.ts';
import { dimensionner } from '../donnees/tailles.ts';
import type { Marges } from '../gestes/vue.ts';
import { Vue } from '../gestes/vue.ts';
import { animer, arreterAnimation } from './animation.ts';
import type { EtatCiel } from './ciel.ts';
import { DessinCiel } from './ciel.ts';

const ECHELLE_MIN = 0.7;    // à l'ouverture : tout le dessin s'il se lit à cette échelle, sinon les générations proches
const AVANCE = 250;         // ms de calcul avant de montrer le dessin ; la suite se fait sous les yeux
const PART = 12;            // ms de calcul par image
const ENTREE = 50, SORTIE = 150;  // ms : une bulle seulement traversée n'est pas survolée ; de l'une à l'autre, le dessin entier ne reparaît pas
const REPOS = 120;          // ms sans tourner avant de revoir de quel côté tourne chaque trait
const DEGRE = Math.PI / 180;

const BULLES = { ordinateur: [6, 62], telephone: [6, 42] };  // rayons à l'échelle 1 ; sur un petit écran, les plus grosses couvriraient les noms
const TRAITS = [3, 23];     // pixels de l'écran

type Garde = (p: PersonneLiee) => boolean;
interface Rapports { surAngle: (degres: number) => void; surSurvol: (k: number | null) => void; surAppui: (k: number | null) => void }

export class SceneCiel {
  vue: Vue;
  dessin: DessinCiel;
  ciel: Ciel | null = null;                   // ce que les filtres gardent de la lignée
  #centre!: PersonneLiee;                     // personne au milieu, avec toute sa lignée
  #directions!: Map<string, number>;          // où va chaque branche, filtrée ou non
  #forces: Attraction | null = null;
  #survolee: number | null = null;
  #visee: number | null = null;               // sous la souris : survolée si elle y reste
  #survol: ReturnType<typeof setTimeout> | undefined;
  #pose: number[] | null = null;              // vue posée à l'ouverture d'un dessin : tant qu'elle n'a pas bougé, elle le suit pendant qu'il se forme ; un filtre la fige
  #guet: ResizeObserver;
  #tournee: ReturnType<typeof setTimeout> | undefined;
  #angle = 0;                                 // celui pour lequel les coudes sont choisis

  // marges() : ce que les volets recouvrent ; degres : rotation de départ ; surAngle(degres) : la vue a bougé ; surSurvol(k), surAppui(k) : bulle sous le pointeur, ou null
  constructor(public cadre: HTMLElement, canvas: HTMLCanvasElement, marges: () => Marges, degres: number, { surAngle, surSurvol, surAppui }: Rapports) {
    this.vue = new Vue(cadre, () => { this.dessin.demander(); this.#recouder(); surAngle(Math.round(this.vue.angle / DEGRE)); }, { min: 0.02, max: 4 },
      { selecteur: '#dessin', visible: (v) => this.dessin.visible(v) }, true, marges);
    this.vue.angle = degres * DEGRE;
    this.dessin = new DessinCiel(canvas, this.vue);
    const survoler = (k: number | null) => {
      this.#visee = k;
      cadre.classList.toggle('sur-bulle', k !== null);
      clearTimeout(this.#survol);
      this.#survol = setTimeout(() => { if (k !== this.#survolee) surSurvol(this.#survolee = k); }, k === null ? SORTIE : ENTREE);
    };
    cadre.addEventListener('pointermove', (e) => {
      if (!this.ciel || e.pointerType !== 'mouse' || e.buttons) return;
      const k = this.#sous(e);
      if (k !== this.#visee) survoler(k);
    });
    cadre.addEventListener('pointerleave', () => { if (this.#visee !== null) survoler(null); });
    cadre.addEventListener('click', (e) => { if (this.ciel && !(e.target as Element).closest('button')) surAppui(this.#sous(e)); });
    let [largeur, hauteur] = [0, 0];
    this.#guet = new ResizeObserver(() => {
      const { clientWidth: l, clientHeight: h } = cadre;
      if (largeur) {
        if (this.#intacte()) this.#poser(this.#cadrage(ECHELLE_MIN));
        else this.vue.poser(this.vue.x + (l - largeur) / 2, this.vue.y + (h - hauteur) / 2, this.vue.echelle);
      }
      [largeur, hauteur] = [l, h];
      this.dessin.dimensionner();
      this.dessin.dessiner();  // tout de suite : redimensionné, le Canvas est vide, et l'écran serait blanc le temps d'une image
    });
    this.#guet.observe(cadre);
    this.dessin.dimensionner();
  }

  detruire() {
    this.#forces = null;
    clearTimeout(this.#tournee);
    this.#oublierSurvol();
    this.#guet.disconnect();
    this.vue.detruire();
    this.dessin.detruire();
    arreterAnimation();
  }

  // Nouvelle lignée.
  ouvrir(centre: PersonneLiee, sens: string, garde: Garde) {
    this.#centre = centre;
    this.#directions = orientations(centre, sens);
    this.ciel = this.#composer(sens, garde);
    this.#oublierSurvol();
    this.#former();
    return this.ciel;
  }

  // Refait le dessin si les filtres, ou le lien demandé, y changent quelqu'un. Un filtre ne touche pas à la vue ; un lien demandé (ses personnes) la recadre, pour se voir en entier.
  filtrer(garde: Garde, lien: string[] | null) {
    const ancien = this.ciel!, nouveau = this.#composer(ancien.sens, garde);
    if (nouveau.personnes.length === ancien.personnes.length && nouveau.personnes.every((p) => ancien.rang.has(p.ref))) {
      if (lien) animer(this.vue.trajet(this.#cadrage(0, lien.map((r) => ancien.personnes[ancien.rang.get(r)!]))));
      return ancien;
    }
    this.ciel = nouveau;
    if (!lien) this.#pose = null;
    this.#oublierSurvol();
    this.#former(!!lien);
    return nouveau;
  }

  montrer(etat: Omit<EtatCiel, 'ciel'>) { this.dessin.montrer({ ...etat, ciel: this.ciel! }); }

  #oublierSurvol() {
    clearTimeout(this.#survol);
    this.#survolee = this.#visee = null;
  }

  // Palette changée : les couleurs portent les mêmes noms.
  repeindre() {
    this.dessin.oublierTeintes();
    this.dessin.demander();
  }

  // Les volets ont changé de taille : le dessin s'y recadre tant que personne ne l'a déplacé.
  revoir() { if (this.ciel && this.#intacte()) this.#poser(this.#cadrage(ECHELLE_MIN)); }

  zoomer(facteur: number) { this.vue.zoomer(facteur); }
  viser(p: PersonneCiel) {
    animer(this.vue.trajet(vueSur([p.x, p.y], this.vue.milieu(), Math.max(this.vue.echelle, ECHELLE_MIN), this.vue.angle)));
  }
  toutVoir() { if (this.ciel) animer(this.vue.trajet(this.#cadrage(0))); }
  redresser() { animer(this.vue.trajet(this.vue.droite())); }

  // Le dessin de ce qui est à montrer, à ses tailles.
  #composer(sens: string, garde: Garde) {
    const compose = lireCiel(restreindre(this.#centre, garde), sens, this.#directions);
    dimensionner(compose, { bulle: BULLES[TELEPHONE.matches ? 'telephone' : 'ordinateur'], trait: TRAITS });
    return compose;
  }

  // Rang de la bulle sous le pointeur, ou null.
  #sous(e: MouseEvent) {
    return cercleSous(this.ciel!.personnes, ...versSurface(this.vue, ...placeDans(this.cadre, e)), DOIGT / this.vue.echelle)?.k ?? null;
  }

  #cadrage(minimum: number, montrees = this.ciel!.personnes) {
    const { x: gauche, y: haut, l, h } = this.vue.zone(), marge = 30, { angle } = this.vue, places = montrees.map((p) => [...tourner(p.x, p.y, angle), p.r]);
    const [[x1, x2], [y1, y2]] = [0, 1].map((i) => [Math.min(...places.map((p) => p[i] - p[2])) - marge, Math.max(...places.map((p) => p[i] + p[2])) + marge]), entier = Math.min(1.5, l / (x2 - x1), h / (y2 - y1));
    if (entier < minimum) return { x: gauche + l / 2, y: haut + h / 2, echelle: minimum, angle };  // le centre du dessin est en (0, 0)
    return { x: gauche + l / 2 - (x1 + x2) / 2 * entier, y: haut + h / 2 - (y1 + y2) / 2 * entier, echelle: entier, angle };
  }

  #poser({ x, y, echelle }: { x: number; y: number; echelle: number }) {
    this.vue.poser(x, y, echelle);
    this.#pose = [x, y, echelle, this.vue.angle];
  }

  #intacte() {
    const { vue } = this, pose = this.#pose;
    return !!pose && [vue.x, vue.y, vue.echelle, vue.angle].every((v, i) => v === pose[i]);
  }

  #couder() {
    this.#angle = this.vue.angle;
    choisirCoudes(this.ciel!, this.#angle);
    this.dessin.demander();
  }

  // Les traits gardent leurs angles pendant une rotation ; ils ne changent de côté qu'une fois le geste fini, jamais sous le doigt.
  #recouder() {
    if (!this.ciel || this.vue.angle === this.#angle) return;
    clearTimeout(this.#tournee);
    this.#tournee = setTimeout(() => { if (this.vue.pointeurs.size) this.#recouder(); else this.#couder(); }, REPOS);
  }

  // Le dessin prend sa forme : une part du calcul à chaque image, sans bloquer les gestes. D'un coup si l'appareil demande de réduire les mouvements.
  #former(recadrer = true) {
    const miennes = this.#forces = new Attraction(this.ciel!);
    miennes.avancer(calme.matches ? Infinity : AVANCE);
    if (recadrer || this.#intacte()) this.#poser(this.#cadrage(ECHELLE_MIN));
    this.#couder();
    const suite = () => {
      if (miennes !== this.#forces) return;  // un autre dessin l'a remplacé, ou l'écran est quitté
      const encore = miennes.avancer(PART);
      if (this.#intacte()) this.#poser(this.#cadrage(ECHELLE_MIN));
      this.dessin.demander();
      if (encore) { requestAnimationFrame(suite); return; }
      this.#couder();
      this.cadre.dataset.forme = '';
    };
    delete this.cadre.dataset.forme;
    requestAnimationFrame(suite);
  }
}
