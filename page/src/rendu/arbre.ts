// Dessin de l'arbre : liens sur un Canvas, cartes en boutons. L'arbre entier peut compter des milliers de personnes : seules les cartes à
// l'écran existent dans la page, et de trop loin pour être lues, elles deviennent de simples rectangles du Canvas.
import type { PersonneLiee } from '../noyau/modeles.ts';
import type { Pose } from '../noyau/repere.ts';
import type { Coloration } from '../donnees/coloration.ts';
import type { Carte, Chemin, Disposition } from '../donnees/disposition.ts';
import { avecMetier } from '../donnees/disposition.ts';
import { creer } from '../noyau/dom.ts';
import { annees, direMetier, nom, nomComplet, pluriel, prenom, vie } from '../noyau/format.ts';
import { animer, effacer } from './animation.ts';
import { INCONNUE } from './couleurs.ts';
import type { Trace } from './lignee.ts';
import { ToileLignee } from './lignee.ts';

type Garde = (p: PersonneLiee) => boolean;
interface Place { carte: Carte; x: number; y: number; x0: number; y0: number; nouvelle: boolean; element?: HTMLButtonElement | null }
interface LienPlace { cle: string; haut: Place; dx: number; bas: Place; de: PersonneLiee | null; sautees: number; nouveau: boolean; evident: boolean; estompe: boolean }

export const LISIBLE = 0.3;  // échelle en deçà de laquelle les cartes sont des rectangles
const DE_PRES = 0.8;         // échelle à partir de laquelle s'écrivent le métier et, sous la carte, le nombre qui colore
const PASTILLE = 20;         // ce dont ce nombre dépasse de la carte (.valeur, css/app.css)
const METIER = 14;           // ce dont un métier l'allonge (.allongee, css/app.css)
const MARGE = 150;           // pixels autour de l'écran où les cartes sont déjà prêtes
const ESTOMPE = 0.25;       // comme .en-retrait (css/app.css)
const REPERE = 9;            // rayon minimal du repère autour d'une personne mise en avant, vue de loin

export class DessinArbre extends ToileLignee {
  // surChoix(ref) : clic sur une carte
  places = new Map<string, Place>();
  liens: LienPlace[] = [];
  partants: LienPlace[] = [];
  avancement = 1;
  garde: Garde = () => true;
  chemin: Chemin | null = null;
  allongees = new Set<string>();
  coloration!: Coloration;

  constructor(canvas: HTMLCanvasElement, public couche: HTMLElement, public vue: Pose, public surChoix: (ref: string) => void) {
    super(canvas);
  }

  // Passe à une nouvelle disposition ; les cartes déjà placées glissent de leur ancienne place à la nouvelle.
  // coloration : couleur de chaque personne (donnees/coloration.ts) ; garde(p) : faux pour une personne que les filtres écartent ; chemin : { cartes, liens } à mettre en évidence, ou null
  // (donnees/liaison.ts). `suivre(k)` : avancement (0 à 1) à chaque image, pour animer aussi le cadrage.
  montrer({ cartes, liens }: Disposition, { coloration, garde, chemin }: { coloration: Coloration; garde: Garde; chemin: Chemin | null }, suivre: (k: number) => void) {
    const anciennes = this.places, anciens = new Map(this.liens.map((l) => [l.cle, l]));
    this.lireCouleurs();
    Object.assign(this, { garde, chemin, coloration, allongees: avecMetier(cartes) });
    this.places = new Map(cartes.map((carte) => {
      const a = anciennes.get(carte.cle);
      anciennes.delete(carte.cle);
      const x = a?.x ?? carte.x, y = a?.y ?? carte.y, place: Place = { carte, x, y, x0: x, y0: y, nouvelle: !a, element: a?.element };
      if (place.element) this.#remplir(place);
      return [carte.cle, place];
    }));
    effacer([...anciennes.values()].map((a) => a.element).filter((e) => !!e), 250);
    this.liens = liens.map((l) => {
      const nouveau = !anciens.delete(l.cle);
      return { cle: l.cle, haut: this.places.get(l.haut.cle)!, dx: l.dx, bas: this.places.get(l.bas.cle)!, de: l.de, sautees: l.sautees, nouveau,
        evident: !!chemin?.liens.has(l.cle), estompe: !!chemin && !chemin.liens.has(l.cle) };
    });
    this.partants = [...anciens.values()];

    const placer = (k: number) => {
      this.avancement = k;
      for (const p of this.places.values()) {
        p.x = p.x0 + (p.carte.x - p.x0) * k;
        p.y = p.y0 + (p.carte.y - p.y0) * k;
      }
      if (k === 1) this.partants = [];
      suivre(k);
      this.demander();
    };
    animer(placer, [...this.places.values()].every((p) => p.nouvelle) ? 0 : undefined);  // premier dessin : immédiat
  }

  // Autres couleurs, sans rien déplacer.
  colorer(coloration: Coloration) {
    this.coloration = coloration;
    this.oublierTeintes();
    for (const p of this.places.values()) if (p.element) this.#peindre(p);
    this.demander();
  }

  // Autres filtres, pendant un geste : les personnes écartées disparaissent, les autres ne bougent pas. La disposition suit au relâchement (`montrer`).
  filtrer(garde: Garde) {
    this.garde = garde;
    for (const { element, carte } of this.places.values()) element?.classList.toggle('ecartee', this.#ecartee(carte));
    this.demander();
  }

  // Place de la carte la plus proche d'un point de l'écran.
  proche(x: number, y: number) {
    const { vue } = this, X = (x - vue.x) / vue.echelle, Y = (y - vue.y) / vue.echelle;
    let choisie: Place | null = null, mieux = Infinity;
    for (const p of this.places.values()) {
      if (p.carte.relais) continue;
      const d = Math.hypot(p.x - X, p.y - Y);
      if (d < mieux) [choisie, mieux] = [p, d];
    }
    return choisie;
  }

  // Au moins une carte serait à l'écran, avec son milieu, pour cette vue.
  visible({ x, y, echelle: e }: Pose) {
    return [...this.places.values()].some((p) => this.dedans(x + p.x * e, y + p.y * e));
  }

  // Au moins une carte de cette disposition serait à l'écran, sans bouger la vue.
  verrait({ cartes }: Disposition) {
    const { x, y, echelle: e } = this.vue;
    return cartes.some((c) => this.dedans(x + c.x * e, y + c.y * e));
  }

  dessiner() {
    if (!this.places.size || !this.canvas.width) return;
    if (this.lireCouleurs()) for (const p of this.places.values()) if (p.element) this.#peindre(p);  // le thème vient de changer
    const { vue } = this, e = vue.echelle, lisible = e >= LISIBLE;
    this.couche.classList.toggle('de-pres', e >= DE_PRES);
    this.couche.style.transform = `translate(${vue.x}px, ${vue.y}px) scale(${e})`;
    const x1 = (-MARGE - vue.x) / e, x2 = (this.l + MARGE - vue.x) / e, y1 = (-MARGE - vue.y) / e, y2 = (this.h + MARGE - vue.y) / e;
    const visibles: Place[] = [];
    for (const p of this.places.values()) {
      const { l, h, relais } = p.carte;
      if (relais) continue;  // d'où partent des liens seulement
      if (p.x + l / 2 > x1 && p.x - l / 2 < x2 && p.y + h / 2 > y1 && p.y - h / 2 < y2) visibles.push(p);
      else this.#retirer(p);
    }
    this.effacer();
    this.#liens(x1, x2, y1, y2);
    for (const p of visibles) if (lisible) this.#poser(p); else this.#retirer(p);
    if (!lisible) this.#rectangles(visibles);
  }

  // Hors du chemin mis en évidence.
  #enRetrait({ cle }: Carte) {
    return !!this.chemin && !this.chemin.cartes.has(cle);
  }

  // Un parent inconnu part avec son enfant.
  #ecartee({ cle, personne, suite }: Carte): boolean {
    return !this.chemin?.cartes.has(cle) && (personne ? !this.garde(personne) : !!suite?.personne && !suite.relais && this.#ecartee(suite));
  }

  // --- cartes ---

  #poser(p: Place) {
    if (!p.element) {
      p.element = creer('button', { type: 'button' });
      this.#remplir(p);
      this.couche.append(p.element);
    }
    p.element.style.transform = `translate(${p.x - p.carte.l / 2}px, ${p.y - p.carte.h / 2}px)`;
    p.element.style.opacity = String(p.nouvelle ? this.avancement : 1);
  }

  #retirer(p: Place) {
    p.element?.remove();
    p.element = null;
  }

  #peindre({ element, carte: { personne } }: Place) {
    if (!personne || !element) return;
    const nomCouleur = this.coloration.de(personne);
    element.style.setProperty('--teinte', this.teinte(nomCouleur));
    element.classList.toggle('sans-valeur', nomCouleur === null);
    const valeur = element.querySelector<HTMLElement>('.valeur')!;
    valeur.textContent = this.coloration.dire?.(personne) ?? '';
    valeur.style.color = nomCouleur === null ? '' : this.encre(this.teinte(nomCouleur));
  }

  #remplir(place: Place) {
    const { carte: c } = place, element = place.element!;
    const p = c.personne;
    element.className = ['personne', c.centrale && 'centrale', !p && 'inconnue', c.cote, this.#enRetrait(c) && 'en-retrait', this.#ecartee(c) && 'ecartee',
      this.chemin?.cartes.has(c.cle) && 'sur-chemin', this.allongees.has(c.cle) && 'allongee'].filter(Boolean).join(' ');
    element.style.width = `${c.l}px`;
    element.style.setProperty('--h', `${c.h}px`);
    element.disabled = !p;
    if (!p) {
      element.replaceChildren(creer('b', { textContent: 'Inconnu' }), creer('span', { textContent: c.role ?? '' }));
      return;
    }
    element.dataset.ref = p.ref;
    element.title = `${nomComplet(p)}, ${vie(p)}`;
    element.onclick = () => this.surChoix(p.ref);
    element.replaceChildren(
      creer('b', { textContent: prenom(p) }), creer('span', { textContent: nom(p) }),
      creer('small', { textContent: annees(p), className: p.signe_naissance === 'est' ? 'estimee' : '' }),
      creer('small', { className: 'metier', textContent: p.metier ? direMetier(p.metier) : '' }),
      ...(c.numero ? [creer('em', { className: 'numero', textContent: String(c.numero), title: `Personne ${c.numero}` })] : []),
      ...(c.places > 1 ? [creer('em', { className: 'implexe', textContent: `×${c.places}`, title: `Présent à ${c.places} places de l’arbre` })] : []),
      creer('em', { className: 'valeur' }));
    this.#peindre(place);
  }

  // --- Canvas ---

  #liens(x1: number, x2: number, y1: number, y2: number) {
    const { ctx, vue } = this, e = vue.echelle, traces = new Map<string, Trace>(), X = (x: number) => vue.x + x * e, Y = (y: number) => vue.y + y * e;
    const pres = e >= DE_PRES, sousPastille = pres && this.coloration.dire ? PASTILLE : 0, ponts: { x: number; y: number; l: number; sautees: number; opacite: number }[] = [];
    const ajouter = (lien: LienPlace, opacite: number) => {
      const { haut, bas } = lien, xh = haut.x + lien.dx, yh = haut.y + haut.carte.h / 2 + (pres && this.allongees.has(haut.carte.cle) ? METIER : 0), haute = haut.carte.passage ? haut.y - haut.carte.h / 2 : yh, xb = bas.x, yb = bas.y - bas.carte.h / 2;
      if (Math.max(xh, xb) < x1 || Math.min(xh, xb) > x2 || Math.max(yh, yb) < y1 || Math.min(haute, yb) > y2) return;
      if (this.#ecartee(haut.carte) || this.#ecartee(bas.carte)) return;
      if (lien.estompe) opacite *= ESTOMPE;
      const pointille = lien.sautees > 0, nomCouleur = lien.de ? this.coloration.de(lien.de) : INCONNUE, cle = `${nomCouleur} ${opacite} ${lien.evident} ${pointille}`, m = Y((yh + yb) / 2);
      let trace = traces.get(cle);
      if (!trace) traces.set(cle, trace = { chemin: new Path2D(), nomCouleur, epaisseur: lien.evident ? Math.max(2.5, 5 * e) : Math.max(0.4, 2 * e),
        opacite: opacite * (e < LISIBLE && !lien.evident ? 0.6 : 1), pointille, devant: lien.evident });
      if (pointille && !haut.carte.relais) ponts.push({ x: X(haut.carte.generation < 0 ? xh : xb), y: haut.carte.generation < 0 ? Math.min(Y(yh + sousPastille) + 13, Y(yb) - 9) : Y(yb) - 13, l: (lien.dx ? 2 : 1) * haut.carte.l * e, sautees: lien.sautees, opacite });
      trace.chemin.moveTo(X(xh), Y(haute));
      if (haute !== yh) trace.chemin.lineTo(X(xh), Y(yh));
      trace.chemin.bezierCurveTo(X(xh), m, X(xb), m, X(xb), Y(yb));
    };
    const k = this.avancement;
    for (const lien of this.liens) ajouter(lien, lien.nouveau ? k : 1);
    if (k < 1 / 3) for (const lien of this.partants) ajouter(lien, 1 - 3 * k);  // effacés avant les cartes : elles ne bougent plus avec eux
    this.tracer(traces);
    for (const { x, y, l, sautees, opacite } of ponts) {
      const texte = pluriel(sautees, 'génération');
      if (this.mesurer(texte) > l) continue;  // de loin, elle déborderait sur la voisine
      ctx.globalAlpha = opacite;
      this.ecrire(texte, x, y, this.couleurs!.discret, this.couleurs!.fond);
    }
    ctx.globalAlpha = 1;
  }

  #rectangles(places: Place[]) {
    const { ctx, vue } = this, e = vue.echelle, connues = places.filter((p) => p.carte.personne && !this.#ecartee(p.carte));
    const cleDe = ({ carte: c }: Place) => `${c.centrale ? 'centre' : this.coloration.de(c.personne!)} ${this.#enRetrait(c)}`;
    for (const [cle, siennes] of Map.groupBy(connues, cleDe)) {
      const nomCouleur = this.coloration.de(siennes[0].carte.personne!);
      ctx.globalAlpha = (cle.endsWith('true') ? ESTOMPE : 1) * (nomCouleur === null ? 0.45 : 1);
      ctx.fillStyle = cle.startsWith('centre') ? this.couleurs!.centre : this.teinte(nomCouleur);
      ctx.beginPath();
      for (const { x, y, carte } of siennes) {
        const mini = this.chemin?.cartes.has(carte.cle) ? 5 : 1, l = Math.max(mini, (carte.l - 4) * e), h = Math.max(mini, 2, carte.h * e);
        ctx.rect(vue.x + x * e - l / 2, vue.y + y * e - h / 2, l, h);
      }
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.strokeStyle = this.couleurs!.texte;
    ctx.lineWidth = 2.5;
    for (const p of places) {
      if (!p.carte.centrale) continue;
      ctx.beginPath();
      ctx.arc(vue.x + p.x * e, vue.y + p.y * e, Math.max(REPERE, p.carte.l * e * 0.7), 0, 2 * Math.PI);
      ctx.stroke();
    }
  }
}
