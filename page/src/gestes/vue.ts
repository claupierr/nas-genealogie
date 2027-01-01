// Déplacement et zoom d'une surface : souris (glisser, molette), doigt (un pour déplacer, deux pour zoomer). En option, comme sur une carte
// routière : élan au lâcher, double appui pour rapprocher, second appui maintenu puis glissé pour régler le zoom d'un doigt, et rotation (deux
// doigts, ou clic droit ou Ctrl et glisser).
import { limiter } from '../noyau/calcul.ts';
import { calme } from '../noyau/mouvement.ts';
import type { Point, Pose } from '../noyau/repere.ts';
import { auPlusCourt, placeDans, tourner, versSurface, vueSur } from '../noyau/repere.ts';
import { DoubleAppui } from './appui.ts';
import { course, vitesse } from './elan.ts';

const SEUIL = 6;           // pixels : en deçà, l'appui est un clic sur la carte
const CRAN = 2;            // facteur d'un double appui
const DUREE_CRAN = 250;    // ms
const COURSE_ZOOM = 150;   // pixels de glissé qui multiplient l'échelle par e
const TORSION = 0.17;      // radians (10°) : en deçà, deux doigts qui zooment ne font pas tourner
const RATTRAPAGE = 20;     // pixels restant à parcourir : au-delà, l'appui arrête la surface et ne choisit personne

export interface Marges { g: number; d: number; h: number; b: number }  // pixels du cadre que des volets recouvrent, de chaque côté
const AUCUNE: Marges = { g: 0, d: 0, h: 0, b: 0 };
export interface Contenu { selecteur: string; visible: (vue: Pose) => boolean }
interface But { x: number; y: number; echelle: number; angle?: number }
type Trace = [number, number, number];

export class Vue {
  cadre: HTMLElement; surChange: (vue: Vue) => void; zoom: { min: number; max: number }; tournante: boolean;
  x = 0; y = 0; angle = 0; echelle = 1;
  reste = 0;  // pixels que l'élan en cours doit encore parcourir
  pointeurs = new Map<number, [number, number]>();
  contenu: Contenu | null; appui: DoubleAppui | null;
  image = 0; glisse = false; rattrape = false; pivote = false; depart = [0, 0]; traces: Trace[] | null = null; loupe: Point | null = null; torsion: number | null = null;

  // cadre : zone visible ; surChange(vue) : l'origine du contenu est en (x, y) dans le cadre, à cette échelle et à cet angle ; zoom : { min, max }
  // contenu : { selecteur, visible(vue) }, pour l'élan et le double appui : ce qui reçoit l'appui ; faux si, à { x, y, echelle, angle }, l'écran serait vide
  // tournante : la surface peut pivoter ; marges() : ce que des volets recouvrent, le milieu étant celui de la zone libre
  constructor(cadre: HTMLElement, surChange: (vue: Vue) => void, zoom: { min: number; max: number }, contenu: Contenu | null = null, tournante = false, public marges: () => Marges = () => AUCUNE) {
    this.cadre = cadre;
    this.surChange = surChange;
    this.zoom = zoom;
    this.tournante = tournante;
    this.contenu = contenu;
    this.appui = contenu && new DoubleAppui(contenu.selecteur);
    cadre.addEventListener('pointerdown', (e) => this.#poser(e));
    cadre.addEventListener('pointermove', (e) => this.#glisser(e));
    for (const fin of ['pointerup', 'pointercancel'] as const) cadre.addEventListener(fin, (e) => this.#lever(e));
    // clic qui termine un glissé ou arrête l'élan : pas un choix de personne. Celui du clavier ou d'un script (`detail` nul) n'en termine aucun.
    cadre.addEventListener('click', (e) => {
      if (!e.detail) return;
      if (!this.glisse && !this.rattrape) { this.appui?.retenir(e); return; }
      e.stopPropagation();
      e.preventDefault();
      this.glisse = this.rattrape = false;
    }, true);
    cadre.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.zoomer(Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0015)), placeDans(cadre, e));
    }, { passive: false });
    if (tournante) cadre.addEventListener('contextmenu', (e) => e.preventDefault());  // le clic droit fait tourner
  }

  // Seul endroit où la vue change : tout déplacement met fin à celui que la vue menait.
  poser(x: number, y: number, echelle: number, angle = this.angle) {
    this.#arreter();
    Object.assign(this, { x, y, echelle, angle });
    this.surChange(this);
  }

  // Fonction de l'avancement k (0 à 1) qui mène la vue à `but`, sauf si un geste la déplace entre-temps. L'échelle varie par facteur : de tout
  // près à très loin, le rapprochement reste régulier.
  trajet(but: But) {
    const centre = this.milieu(), e0 = this.echelle, e1 = but.echelle, t0 = this.angle, t1 = but.angle ?? t0, tour = auPlusCourt(t1 - t0);
    const a = versSurface(this, ...centre), b = versSurface({ ...but, angle: t1 }, ...centre);
    let pose = this.#pose();
    return (k: number) => {
      if (this.#pose() !== pose) return;
      if (k === 1) this.poser(but.x, but.y, but.echelle, t1);
      else {
        const e = e0 * (e1 / e0) ** k, part = Math.abs(e1 / e0 - 1) < 1e-3 ? k : (1 / e - 1 / e0) / (1 / e1 - 1 / e0);
        const { x, y, echelle, angle } = vueSur([0, 1].map((i) => a[i] + (b[i] - a[i]) * part), centre, e, t0 + tour * k);
        this.poser(x, y, echelle, angle);
      }
      pose = this.#pose();
    };
  }

  // Ce que rien ne recouvre : coin du haut à gauche, largeur et hauteur.
  zone() {
    const { g, d, h, b } = this.marges();
    return { x: g, y: h, l: Math.max(1, this.cadre.clientWidth - g - d), h: Math.max(1, this.cadre.clientHeight - h - b) };
  }

  milieu(): Point {
    const { x, y, l, h } = this.zone();
    return [x + l / 2, y + h / 2];
  }

  #pose() {
    return [this.x, this.y, this.echelle, this.angle].join();
  }

  // Vue redressée, ce qui est au milieu y restant.
  droite() {
    const centre = this.milieu();
    return vueSur(versSurface(this, ...centre), centre, this.echelle, 0);
  }

  // Tourne de `ecart` radians autour du point (cx, cy) du cadre.
  tourner(ecart: number, cx: number, cy: number) {
    const [dx, dy] = tourner(this.x - cx, this.y - cy, ecart);
    this.poser(cx + dx, cy + dy, this.echelle, auPlusCourt(this.angle + ecart));
  }

  zoomer(facteur: number, [cx, cy]: Point = this.milieu()) {
    const { x, y, echelle } = this.#autour(facteur, cx, cy);
    this.poser(x, y, echelle);
  }

  // Vue à cette échelle, le point (cx, cy) du cadre restant sous le doigt.
  #autour(facteur: number, cx: number, cy: number) {
    const echelle = limiter(this.echelle * facteur, this.zoom.min, this.zoom.max), k = echelle / this.echelle;
    return { x: cx - (cx - this.x) * k, y: cy - (cy - this.y) * k, echelle };
  }

  // --- Mouvements menés par la vue ---

  // `avancer(ms)` à chaque image, tant qu'il renvoie vrai.
  #mener(avancer: (ms: number) => boolean) {
    const debut = performance.now(), suite = (t: number) => { if (avancer(Math.max(0, t - debut))) this.image = requestAnimationFrame(suite); };
    this.image = requestAnimationFrame(suite);
  }

  #arreter() {
    cancelAnimationFrame(this.image);
    this.reste = 0;
  }

  #lancer(v: [number, number]) {
    const { x, y, echelle, angle } = this, elan = course(v, (dx, dy) => this.contenu!.visible({ x: x + dx, y: y + dy, echelle, angle }));
    if (!elan || calme.matches) return;
    const total = Math.hypot(elan.dx, elan.dy);
    this.#mener((ms) => {
      const part = elan.a(ms), reste = total * (1 - part), encore = reste > 0.5, k = encore ? part : 1;
      this.poser(x + elan.dx * k, y + elan.dy * k, echelle);
      this.reste = encore ? reste : 0;
      return encore;
    });
  }

  #rapprocher([cx, cy]: Point) {
    const but = this.#autour(CRAN, cx, cy), aller = this.trajet(but);
    if (calme.matches) { aller(1); return; }
    this.#mener((ms) => {
      const k = Math.min(1, ms / DUREE_CRAN);
      aller(1 - (1 - k) ** 3);
      return k < 1;
    });
  }

  // L'écran est quitté : plus aucun mouvement. Les écouteurs partent avec le cadre.
  detruire() {
    this.#arreter();
  }

  // --- Gestes ---

  #poser(e: PointerEvent) {
    if (e.button && !(this.tournante && e.button === 2)) return;
    if (!this.pointeurs.size) {
      this.glisse = false;
      this.rattrape = this.reste > RATTRAPAGE && !!(e.target as Element).closest(this.contenu!.selecteur);  // un bouton posé dessus agit, lui
      if (this.reste) this.#arreter();
      this.depart = [e.clientX, e.clientY];
      this.traces = [[e.timeStamp, e.clientX, e.clientY]];
      this.loupe = this.appui?.suit(e) ? placeDans(this.cadre, e) : null;  // second appui : point autour duquel zoomer
      this.pivote = this.tournante && e.pointerType === 'mouse' && (e.button === 2 || e.ctrlKey);
      if (this.pivote) this.traces = this.loupe = null;
    } else {
      this.traces = this.loupe = null;  // à deux doigts, ni élan ni zoom d'un doigt
      this.torsion = 0;                 // tant qu'elle n'atteint pas le seuil ; null ensuite : les doigts font tourner
    }
    this.pointeurs.set(e.pointerId, [e.clientX, e.clientY]);
  }

  #lever(e: PointerEvent) {
    if (!this.pointeurs.delete(e.pointerId) || this.pointeurs.size || !this.contenu || e.type !== 'pointerup') return;
    if (this.loupe) {
      if (!this.glisse) this.#rapprocher(this.loupe);
      this.glisse = true;  // le clic de ce second appui ne choisit personne
    } else if (this.glisse && this.traces) this.#lancer(vitesse(this.traces, e.timeStamp));
  }

  #glisser(e: PointerEvent) {
    const avant = this.pointeurs.get(e.pointerId);
    if (!avant) return;
    if (!this.glisse) {
      if (this.pointeurs.size < 2 && Math.hypot(e.clientX - this.depart[0], e.clientY - this.depart[1]) < SEUIL) return;
      this.glisse = true;
      this.cadre.setPointerCapture(e.pointerId);  // la suite du geste reste à la surface, même hors du cadre
    }
    const autre = [...this.pointeurs].find(([id]) => id !== e.pointerId)?.[1];
    this.pointeurs.set(e.pointerId, [e.clientX, e.clientY]);
    if (this.loupe) { this.zoomer(Math.exp((e.clientY - avant[1]) / COURSE_ZOOM), this.loupe); return; }  // vers le bas : rapprocher
    this.traces?.push([e.timeStamp, e.clientX, e.clientY]);
    const b = this.cadre.getBoundingClientRect(), ici: [number, number] = [e.clientX, e.clientY];
    if (this.pivote) {
      const [cx, cy] = this.milieu();
      this.tourner(virage([b.left + cx, b.top + cy], avant, ici), cx, cy);
      return;
    }
    if (!autre) { this.poser(this.x + e.clientX - avant[0], this.y + e.clientY - avant[1], this.echelle); return; }
    const ecart = (p: number[]) => Math.hypot(p[0] - autre[0], p[1] - autre[1]), milieu: Point = [(e.clientX + autre[0]) / 2 - b.left, (e.clientY + autre[1]) / 2 - b.top];
    this.zoomer(ecart(ici) / Math.max(1, ecart(avant)), milieu);
    if (this.tournante) this.#tordre(virage(autre, avant, ici), milieu);
    this.poser(this.x + (e.clientX - avant[0]) / 2, this.y + (e.clientY - avant[1]) / 2, this.echelle);
  }

  #tordre(ecart: number, milieu: Point) {
    if (this.torsion !== null) {
      this.torsion += ecart;
      if (Math.abs(this.torsion) < TORSION) return;
      this.torsion = null;
    }
    this.tourner(ecart, ...milieu);
  }
}

// Angle dont un pointeur a tourné autour d'un pivot, de `avant` à `ici`.
const virage = ([px, py]: number[], avant: number[], ici: number[]) => auPlusCourt(Math.atan2(ici[1] - py, ici[0] - px) - Math.atan2(avant[1] - py, avant[0] - px));
