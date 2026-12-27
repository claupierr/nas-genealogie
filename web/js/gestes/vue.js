// Déplacement et zoom d'une surface : souris (glisser, molette), doigt (un pour déplacer, deux pour zoomer). En option, comme sur une carte
// routière : élan au lâcher, double appui pour rapprocher, et second appui maintenu puis glissé pour régler le zoom d'un doigt.
import { calme } from '../noyau/mouvement.js';
import { DoubleAppui } from './appui.js';
import { course, vitesse } from './elan.js';

const SEUIL = 6;           // pixels : en deçà, l'appui est un clic sur la carte
const CRAN = 2;            // facteur d'un double appui
const DUREE_CRAN = 250;    // ms
const COURSE_ZOOM = 150;   // pixels de glissé qui multiplient l'échelle par e
const RATTRAPAGE = 20;     // pixels restant à parcourir : au-delà, l'appui arrête la surface et ne choisit personne

export class Vue {
  // cadre : zone visible ; surChange(vue) : l'origine du contenu est en (x, y) dans le cadre, à cette échelle ; zoom : { min, max }
  // contenu : { selecteur, visible(vue) }, pour l'élan et le double appui : ce qui reçoit l'appui ; faux si, à { x, y, echelle }, l'écran serait vide
  constructor(cadre, surChange, zoom, contenu = null) {
    this.cadre = cadre;
    this.surChange = surChange;
    this.zoom = zoom;
    this.x = this.y = 0;
    this.echelle = 1;
    this.reste = 0;  // pixels que l'élan en cours doit encore parcourir
    this.pointeurs = new Map();
    this.contenu = contenu;
    this.appui = contenu && new DoubleAppui(contenu.selecteur);
    cadre.addEventListener('pointerdown', (e) => this.#poser(e));
    cadre.addEventListener('pointermove', (e) => this.#glisser(e));
    for (const fin of ['pointerup', 'pointercancel']) cadre.addEventListener(fin, (e) => this.#lever(e));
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
      const b = cadre.getBoundingClientRect();
      this.zoomer(Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0015)), e.clientX - b.left, e.clientY - b.top);
    }, { passive: false });
  }

  // Seul endroit où la vue change : tout déplacement met fin à celui que la vue menait.
  poser(x, y, echelle) {
    this.#arreter();
    Object.assign(this, { x, y, echelle });
    this.surChange(this);
  }

  // Fonction de l'avancement k (0 à 1) qui mène la vue à `but`, sauf si un geste la déplace entre-temps. L'échelle varie par facteur : de tout
  // près à très loin, le rapprochement reste régulier.
  trajet(but) {
    const l = this.cadre.clientWidth / 2, h = this.cadre.clientHeight / 2, e0 = this.echelle, e1 = but.echelle;
    const milieu = (v) => [(l - v.x) / v.echelle, (h - v.y) / v.echelle], a = milieu(this), b = milieu(but);
    let pose = [this.x, this.y, this.echelle];
    return (k) => {
      if (this.x !== pose[0] || this.y !== pose[1] || this.echelle !== pose[2]) return;
      if (k === 1) this.poser(but.x, but.y, but.echelle);
      else {
        const e = e0 * (e1 / e0) ** k, part = Math.abs(e1 / e0 - 1) < 1e-3 ? k : (1 / e - 1 / e0) / (1 / e1 - 1 / e0);
        this.poser(l - (a[0] + (b[0] - a[0]) * part) * e, h - (a[1] + (b[1] - a[1]) * part) * e, e);
      }
      pose = [this.x, this.y, this.echelle];
    };
  }

  zoomer(facteur, cx = this.cadre.clientWidth / 2, cy = this.cadre.clientHeight / 2) {
    const { x, y, echelle } = this.#autour(facteur, cx, cy);
    this.poser(x, y, echelle);
  }

  // Vue à cette échelle, le point (cx, cy) du cadre restant sous le doigt.
  #autour(facteur, cx, cy) {
    const echelle = Math.min(this.zoom.max, Math.max(this.zoom.min, this.echelle * facteur)), k = echelle / this.echelle;
    return { x: cx - (cx - this.x) * k, y: cy - (cy - this.y) * k, echelle };
  }

  // --- Mouvements menés par la vue ---

  // `avancer(ms)` à chaque image, tant qu'il renvoie vrai.
  #mener(avancer) {
    const debut = performance.now(), suite = (t) => { if (avancer(Math.max(0, t - debut))) this.image = requestAnimationFrame(suite); };
    this.image = requestAnimationFrame(suite);
  }

  #arreter() {
    cancelAnimationFrame(this.image);
    this.reste = 0;
  }

  #lancer(v) {
    const { x, y, echelle } = this, elan = course(v, (dx, dy) => this.contenu.visible({ x: x + dx, y: y + dy, echelle }));
    if (!elan || calme.matches) return;
    const total = Math.hypot(elan.dx, elan.dy);
    this.#mener((ms) => {
      const part = elan.a(ms), reste = total * (1 - part), encore = reste > 0.5, k = encore ? part : 1;
      this.poser(x + elan.dx * k, y + elan.dy * k, echelle);
      this.reste = encore ? reste : 0;
      return encore;
    });
  }

  #rapprocher([cx, cy]) {
    const but = this.#autour(CRAN, cx, cy), aller = this.trajet(but);
    if (calme.matches) { aller(1); return; }
    this.#mener((ms) => {
      const k = Math.min(1, ms / DUREE_CRAN);
      aller(1 - (1 - k) ** 3);
      return k < 1;
    });
  }

  // --- Gestes ---

  #poser(e) {
    if (e.button) return;
    if (!this.pointeurs.size) {
      const b = this.cadre.getBoundingClientRect();
      this.glisse = false;
      this.rattrape = this.reste > RATTRAPAGE && !!e.target.closest(this.contenu.selecteur);  // un bouton posé dessus agit, lui
      if (this.reste) this.#arreter();
      this.depart = [e.clientX, e.clientY];
      this.traces = [[e.timeStamp, ...this.depart]];
      this.loupe = this.appui?.suit(e) ? [e.clientX - b.left, e.clientY - b.top] : null;  // second appui : point autour duquel zoomer
    } else this.traces = this.loupe = null;  // à deux doigts, ni élan ni zoom d'un doigt
    this.pointeurs.set(e.pointerId, [e.clientX, e.clientY]);
  }

  #lever(e) {
    if (!this.pointeurs.delete(e.pointerId) || this.pointeurs.size || !this.contenu || e.type !== 'pointerup') return;
    if (this.loupe) {
      if (!this.glisse) this.#rapprocher(this.loupe);
      this.glisse = true;  // le clic de ce second appui ne choisit personne
    } else if (this.glisse && this.traces) this.#lancer(vitesse(this.traces, e.timeStamp));
  }

  #glisser(e) {
    const avant = this.pointeurs.get(e.pointerId);
    if (!avant) return;
    if (!this.glisse) {
      if (this.pointeurs.size < 2 && Math.hypot(e.clientX - this.depart[0], e.clientY - this.depart[1]) < SEUIL) return;
      this.glisse = true;
      this.cadre.setPointerCapture(e.pointerId);  // la suite du geste reste à la surface, même hors du cadre
    }
    const autre = [...this.pointeurs].find(([id]) => id !== e.pointerId)?.[1];
    this.pointeurs.set(e.pointerId, [e.clientX, e.clientY]);
    if (this.loupe) { this.zoomer(Math.exp((e.clientY - avant[1]) / COURSE_ZOOM), ...this.loupe); return; }  // vers le bas : rapprocher
    this.traces?.push([e.timeStamp, e.clientX, e.clientY]);
    if (!autre) { this.poser(this.x + e.clientX - avant[0], this.y + e.clientY - avant[1], this.echelle); return; }
    const b = this.cadre.getBoundingClientRect();
    const ecart = (p) => Math.hypot(p[0] - autre[0], p[1] - autre[1]);
    this.zoomer(ecart([e.clientX, e.clientY]) / Math.max(1, ecart(avant)), (e.clientX + autre[0]) / 2 - b.left, (e.clientY + autre[1]) / 2 - b.top);
    this.poser(this.x + (e.clientX - avant[0]) / 2, this.y + (e.clientY - avant[1]) / 2, this.echelle);
  }
}
