// Constellation à l'écran : son dessin, qui prend forme sous les yeux, sa vue (déplacement, zoom, rotation), son cadrage. La page lui dit quoi montrer.
import type { PersonneLiee } from '../noyau/modeles.ts';
import { calme } from '../noyau/mouvement.ts';
import { DOIGT, cercleSous, placeDans, tourner, versEcran, versSurface, vueSur } from '../noyau/repere.ts';
import { Attraction } from '../donnees/attraction.ts';
import type { Ciel, PersonneCiel } from '../donnees/ciel.ts';
import { lireCiel, orientations } from '../donnees/ciel.ts';
import { choisirCoudes } from '../donnees/coudes.ts';
import { restreindre } from '../donnees/restriction.ts';
import { dimensionner } from '../donnees/tailles.ts';
import { Vue } from '../gestes/vue.ts';
import { animer, arreterAnimation } from './animation.ts';
import { cacherBulle, montrerBulle } from './bulle.ts';
import type { EtatCiel } from './ciel.ts';
import { DessinCiel } from './ciel.ts';

const ECHELLE_MIN = 0.7;    // à l'ouverture : tout le dessin s'il se lit à cette échelle, sinon les générations proches
const AVANCE = 250;         // ms de calcul avant de montrer le dessin ; la suite se fait sous les yeux
const PART = 12;            // ms de calcul par image
const ENTREE = 50, SORTIE = 150;  // ms : une bulle seulement traversée n'est pas survolée ; de l'une à l'autre, le dessin entier ne reparaît pas
const ATTENTE = 1000;       // ms de survol avant l'info-bulle
const MARGE = 6;            // pixels : entre une bulle et son info-bulle
const REPOS = 120;          // ms sans tourner avant de revoir de quel côté tourne chaque trait
const DEGRE = Math.PI / 180;

export interface Annonce { k: number; titre: string; lignes: string[] }
export interface Tailles { bulle: number[]; trait: number[] }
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
  #attente: ReturnType<typeof setTimeout> | undefined;
  #annonce: Annonce | null = null;            // info-bulle en cours : elle suit sa bulle
  #pose: number[] | null = null;              // vue posée à l'ouverture d'un dessin : tant qu'elle n'a pas bougé, elle le suit pendant qu'il se forme ; un filtre la fige
  #detente: ReturnType<typeof setTimeout> | undefined;
  #guet: ResizeObserver;
  #tournee: ReturnType<typeof setTimeout> | undefined;
  #angle = 0;                                 // celui pour lequel les coudes sont choisis

  // degres : rotation de départ ; surAngle(degres) : la vue a bougé ; surSurvol(k), surAppui(k) : bulle sous le pointeur, ou null
  constructor(public cadre: HTMLElement, canvas: HTMLCanvasElement, public tailles: Tailles, degres: number, { surAngle, surSurvol, surAppui }: Rapports) {
    this.vue = new Vue(cadre, () => { this.dessin.demander(); this.#placerAnnonce(); this.#recouder(); surAngle(Math.round(this.vue.angle / DEGRE)); }, { min: 0.02, max: 4 },
      { selecteur: '#dessin', visible: (v) => this.dessin.visible(v) }, true);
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
    cadre.addEventListener('click', (e) => { if (this.ciel && !(e.target as Element).closest('button')) surAppui(this.#sous(e)); });  // la boussole a son propre rôle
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
    clearTimeout(this.#detente);
    clearTimeout(this.#tournee);
    clearTimeout(this.#attente);
    this.#oublierSurvol();
    this.#guet.disconnect();
    this.vue.detruire();
    cacherBulle();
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

  // Refait le dessin si les filtres, ou le lien demandé, y changent quelqu'un. Un filtre ne touche pas à la vue ; un lien demandé la recadre, pour se voir en entier.
  filtrer(garde: Garde, recadrer: boolean) {
    const ancien = this.ciel!, nouveau = this.#composer(ancien.sens, garde);
    if (nouveau.personnes.length === ancien.personnes.length && nouveau.personnes.every((p) => ancien.rang.has(p.ref))) return ancien;
    this.ciel = nouveau;
    if (!recadrer) this.#pose = null;
    this.#oublierSurvol();
    this.#former(recadrer);
    return nouveau;
  }

  montrer(etat: Omit<EtatCiel, 'ciel'>) { this.dessin.montrer({ ...etat, ciel: this.ciel! }); }

  #oublierSurvol() {
    clearTimeout(this.#survol);
    this.#survolee = this.#visee = null;
  }

  // Info-bulle d'une personne du dessin, si elle reste survolée ; null pour la retirer.
  annoncer(annonce: Annonce | null) {
    clearTimeout(this.#attente);
    const montrer = () => { this.#annonce = annonce; this.#placerAnnonce(); };
    if (annonce?.k === this.#annonce?.k) { montrer(); return; }
    this.#annonce = null;
    this.#placerAnnonce();
    if (annonce) this.#attente = setTimeout(montrer, ATTENTE);
  }

  #placerAnnonce() {
    const p = this.#annonce && this.ciel?.personnes[this.#annonce.k];
    if (!p) { cacherBulle(); return; }
    const { left, top } = this.cadre.getBoundingClientRect(), [x, y] = versEcran(this.vue, p.x, p.y), r = p.r * this.vue.echelle + MARGE;
    if (this.dessin.dedans(x, y)) montrerBulle({ left: left + x - r, width: 2 * r, top: top + y - r, bottom: top + y + r }, this.#annonce!.titre, this.#annonce!.lignes, true);
    else cacherBulle();
  }

  // Palette changée : les couleurs portent les mêmes noms.
  repeindre() {
    this.dessin.oublierTeintes();
    this.dessin.demander();
  }

  // Appliquées sous le doigt ; le dessin se détend ensuite, pour que les bulles ne se touchent pas.
  redimensionner(tailles: Tailles) {
    this.tailles = tailles;
    if (!this.ciel) return;
    dimensionner(this.ciel, tailles);
    this.dessin.demander();
    clearTimeout(this.#detente);
    this.#detente = setTimeout(() => this.#former(false), 300);
  }

  viser(p: PersonneCiel) {
    animer(this.vue.trajet(vueSur([p.x, p.y], [this.cadre.clientWidth / 2, this.cadre.clientHeight / 2], Math.max(this.vue.echelle, ECHELLE_MIN), this.vue.angle)));
  }
  toutVoir() { if (this.ciel) animer(this.vue.trajet(this.#cadrage(0))); }
  redresser() { animer(this.vue.trajet(this.vue.droite())); }

  // Le dessin de ce qui est à montrer, à ses tailles.
  #composer(sens: string, garde: Garde) {
    const compose = lireCiel(restreindre(this.#centre, garde), sens, this.#directions);
    dimensionner(compose, this.tailles);
    return compose;
  }

  // Rang de la bulle sous le pointeur, ou null.
  #sous(e: MouseEvent) {
    return cercleSous(this.ciel!.personnes, ...versSurface(this.vue, ...placeDans(this.cadre, e)), DOIGT / this.vue.echelle)?.k ?? null;
  }

  #cadrage(minimum: number) {
    const { clientWidth: l, clientHeight: h } = this.cadre, marge = 30, { angle } = this.vue, places = this.ciel!.personnes.map((p) => [...tourner(p.x, p.y, angle), p.r]);
    const [[x1, x2], [y1, y2]] = [0, 1].map((i) => [Math.min(...places.map((p) => p[i] - p[2])) - marge, Math.max(...places.map((p) => p[i] + p[2])) + marge]), entier = Math.min(1.5, l / (x2 - x1), h / (y2 - y1));
    if (entier < minimum) return { x: l / 2, y: h / 2, echelle: minimum, angle };  // le centre du dessin est en (0, 0)
    return { x: l / 2 - (x1 + x2) / 2 * entier, y: h / 2 - (y1 + y2) / 2 * entier, echelle: entier, angle };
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
      this.#placerAnnonce();
      if (encore) { requestAnimationFrame(suite); return; }
      this.#couder();
      this.cadre.dataset.forme = '';
    };
    delete this.cadre.dataset.forme;
    requestAnimationFrame(suite);
  }
}
