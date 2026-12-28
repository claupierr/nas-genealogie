// Dessin de l'arbre : liens sur un Canvas, cartes en boutons. L'arbre entier peut compter des milliers de personnes : seules les cartes à
// l'écran existent dans la page, et de trop loin pour être lues, elles deviennent de simples rectangles du Canvas.
import { creer } from '../noyau/dom.js';
import { annees, nom, nomComplet, pluriel, prenom, vie } from '../noyau/format.js';
import { animer, effacer } from './animation.js';
import { INCONNUE, cssDe } from './couleurs.js';
import { Toile, couleur } from './toile.js';

export const LISIBLE = 0.3;  // échelle en deçà de laquelle les cartes sont des rectangles
const MARGE = 150;           // pixels autour de l'écran où les cartes sont déjà prêtes
const ESTOMPE = 0.25;       // comme .en-retrait (css/app.css)
const POINTILLE = [2, 7];    // pixels : lien par-dessus des générations écartées
const REPERE = 9;            // rayon minimal du repère autour d'une personne mise en avant, vue de loin

export class DessinArbre extends Toile {
  // surChoix(ref) : clic sur une carte
  constructor(canvas, couche, vue, surChoix) {
    super(canvas);
    Object.assign(this, { couche, vue, surChoix, places: new Map(), liens: [], partants: [], avancement: 1 });
  }

  // Passe à une nouvelle disposition ; les cartes déjà placées glissent de leur ancienne place à la nouvelle.
  // coloration : couleur de chaque personne (donnees/coloration.js) ; garde(p) : faux pour une personne que les filtres écartent ; chemin : { cartes, liens } à mettre en évidence, ou null
  // (donnees/liaison.js). `suivre(k)` : avancement (0 à 1) à chaque image, pour animer aussi le cadrage.
  montrer({ cartes, liens }, { coloration, garde, chemin }, suivre) {
    const anciennes = this.places, anciens = new Map(this.liens.map((l) => [l.cle, l]));
    if (!this.couleurs) this.#lireCouleurs();
    Object.assign(this, { garde, chemin, coloration });
    this.places = new Map(cartes.map((carte) => {
      const a = anciennes.get(carte.cle);
      anciennes.delete(carte.cle);
      const place = { carte, x: a?.x ?? carte.x, y: a?.y ?? carte.y, nouvelle: !a, element: a?.element };
      place.x0 = place.x;
      place.y0 = place.y;
      if (place.element) this.#remplir(place);
      return [carte.cle, place];
    }));
    effacer([...anciennes.values()].map((a) => a.element).filter(Boolean), 250);
    this.liens = liens.map((l) => {
      const nouveau = !anciens.delete(l.cle);
      return { cle: l.cle, haut: this.places.get(l.haut.cle), dx: l.dx, bas: this.places.get(l.bas.cle), de: l.de, sautees: l.sautees, nouveau,
        evident: !!chemin?.liens.has(l.cle), estompe: !!chemin && !chemin.liens.has(l.cle) };
    });
    this.partants = [...anciens.values()];

    const placer = (k) => {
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
  colorer(coloration) {
    this.coloration = coloration;
    this.teintes = new Map();  // la palette a pu changer
    for (const p of this.places.values()) if (p.element) this.#peindre(p);
    this.demander();
  }

  // Autres filtres, pendant un geste : les personnes écartées disparaissent, les autres ne bougent pas. La disposition suit au relâchement (`montrer`).
  filtrer(garde) {
    this.garde = garde;
    for (const { element, carte } of this.places.values()) element?.classList.toggle('ecartee', this.#ecartee(carte));
    this.demander();
  }

  // Place de la carte la plus proche d'un point de l'écran.
  proche(x, y) {
    const { vue } = this, X = (x - vue.x) / vue.echelle, Y = (y - vue.y) / vue.echelle;
    let choisie = null, mieux = Infinity;
    for (const p of this.places.values()) {
      const d = Math.hypot(p.x - X, p.y - Y);
      if (d < mieux) [choisie, mieux] = [p, d];
    }
    return choisie;
  }

  // Au moins une carte serait à l'écran, avec son milieu, pour cette vue.
  visible({ x, y, echelle: e }) {
    return [...this.places.values()].some((p) => this.dedans(x + p.x * e, y + p.y * e));
  }

  // Au moins une carte de cette disposition serait à l'écran, sans bouger la vue.
  verrait({ cartes }) {
    const { x, y, echelle: e } = this.vue;
    return cartes.some((c) => this.dedans(x + c.x * e, y + c.y * e));
  }

  dessiner() {
    if (!this.places.size || !this.canvas.width) return;
    if (!this.couleurs) {  // le thème vient de changer
      this.#lireCouleurs();
      for (const p of this.places.values()) if (p.element) this.#peindre(p);
    }
    const { vue } = this, e = vue.echelle, lisible = e >= LISIBLE;
    this.couche.style.transform = `translate(${vue.x}px, ${vue.y}px) scale(${e})`;
    const x1 = (-MARGE - vue.x) / e, x2 = (this.l + MARGE - vue.x) / e, y1 = (-MARGE - vue.y) / e, y2 = (this.h + MARGE - vue.y) / e;
    const visibles = [];
    for (const p of this.places.values()) {
      const { l, h } = p.carte;
      if (p.x + l / 2 > x1 && p.x - l / 2 < x2 && p.y + h / 2 > y1 && p.y - h / 2 < y2) visibles.push(p);
      else this.#retirer(p);
    }
    this.effacer();
    this.#liens(x1, x2, y1, y2);
    for (const p of visibles) if (lisible) this.#poser(p); else this.#retirer(p);
    if (!lisible) this.#rectangles(visibles);
  }

  // Hors du chemin mis en évidence.
  #enRetrait({ cle }) {
    return !!this.chemin && !this.chemin.cartes.has(cle);
  }

  // Un parent inconnu part avec son enfant.
  #ecartee({ cle, personne, suite }) {
    return !this.chemin?.cartes.has(cle) && (personne ? !this.garde(personne) : !!suite?.personne && !suite.relais && this.#ecartee(suite));
  }

  // --- cartes ---

  #poser(p) {
    if (!p.element) {
      p.element = creer('button', { type: 'button' });
      this.#remplir(p);
      this.couche.append(p.element);
    }
    p.element.style.transform = `translate(${p.x - p.carte.l / 2}px, ${p.y - p.carte.h / 2}px)`;
    p.element.style.opacity = p.nouvelle ? this.avancement : 1;
  }

  #retirer(p) {
    p.element?.remove();
    p.element = null;
  }

  #peindre({ element, carte: { personne } }) {
    if (!personne) return;
    const nomCouleur = this.coloration.de(personne);
    element.style.setProperty('--teinte', this.#teinte(nomCouleur));
    element.classList.toggle('sans-valeur', nomCouleur === null);
  }

  #remplir(place) {
    const { element, carte: c } = place;
    const p = c.personne;
    element.className = ['personne', c.centrale && 'centrale', !p && 'inconnue', c.cote, this.#enRetrait(c) && 'en-retrait', this.#ecartee(c) && 'ecartee',
      this.chemin?.cartes.has(c.cle) && 'sur-chemin'].filter(Boolean).join(' ');
    element.style.width = `${c.l}px`;
    element.style.height = `${c.h}px`;
    element.disabled = !p;
    if (!p) {
      element.replaceChildren(creer('b', { textContent: 'Inconnu' }), creer('span', { textContent: c.role }));
      return;
    }
    this.#peindre(place);
    element.dataset.ref = p.ref;
    element.title = `${nomComplet(p)}, ${vie(p)}`;
    element.onclick = () => this.surChoix(p.ref);
    element.replaceChildren(...[
      creer('b', { textContent: prenom(p) }), creer('span', { textContent: nom(p) }),
      creer('small', { textContent: annees(p), className: p.signe_naissance === 'est' ? 'estimee' : '' }),
      c.numero && creer('em', { className: 'numero', textContent: c.numero, title: `Personne ${c.numero}` }),
      c.places > 1 && creer('em', { className: 'implexe', textContent: `×${c.places}`, title: `Présent à ${c.places} places de l’arbre` })].filter(Boolean));
  }

  // --- Canvas ---

  #lireCouleurs() {
    this.couleurs = { texte: couleur('texte'), discret: couleur('texte-2'), fond: couleur('surface'), centre: couleur('or') };
    this.teintes = new Map();
  }

  #teinte(nomCouleur) {
    if (!this.teintes.has(nomCouleur)) this.teintes.set(nomCouleur, cssDe(nomCouleur));
    return this.teintes.get(nomCouleur);
  }

  // Un seul tracé par couleur et opacité : bien plus rapide que des milliers de petits.
  #liens(x1, x2, y1, y2) {
    const { ctx, vue } = this, e = vue.echelle, traces = new Map(), ponts = [], X = (x) => vue.x + x * e, Y = (y) => vue.y + y * e;
    const ajouter = (lien, opacite) => {
      const { haut, bas } = lien, xh = haut.x + lien.dx, yh = haut.y + haut.carte.h / 2, xb = bas.x, yb = bas.y - bas.carte.h / 2;
      if (Math.max(xh, xb) < x1 || Math.min(xh, xb) > x2 || Math.max(yh, yb) < y1 || Math.min(yh, yb) > y2) return;
      if (this.#ecartee(haut.carte) || this.#ecartee(bas.carte)) return;
      if (lien.estompe) opacite *= ESTOMPE;
      const pointille = lien.sautees > 0, nomCouleur = lien.de ? this.coloration.de(lien.de) : INCONNUE, cle = `${nomCouleur} ${opacite} ${lien.evident} ${pointille}`, m = Y((yh + yb) / 2);
      let trace = traces.get(cle);
      if (!trace) traces.set(cle, trace = { chemin: new Path2D(), nomCouleur, opacite, evident: lien.evident, pointille });
      if (pointille) ponts.push({ x: X(haut.carte.generation < 0 ? xh : xb), y: haut.carte.generation < 0 ? Y(yh) + 13 : Y(yb) - 13, l: (lien.dx ? 2 : 1) * haut.carte.l * e, sautees: lien.sautees, opacite });
      trace.chemin.moveTo(X(xh), Y(yh));
      trace.chemin.bezierCurveTo(X(xh), m, X(xb), m, X(xb), Y(yb));
    };
    const k = this.avancement;
    for (const lien of this.liens) ajouter(lien, lien.nouveau ? k : 1);
    if (k < 1 / 3) for (const lien of this.partants) ajouter(lien, 1 - 3 * k);  // effacés avant les cartes : elles ne bougent plus avec eux
    for (const { chemin, nomCouleur, opacite, evident, pointille } of [...traces.values()].sort((a, b) => a.evident - b.evident)) {  // le chemin par-dessus
      ctx.lineWidth = evident ? Math.max(2.5, 5 * e) : Math.max(0.4, 2 * e);
      ctx.globalAlpha = opacite * (e < LISIBLE && !evident ? 0.6 : 1);
      ctx.strokeStyle = this.#teinte(nomCouleur);
      ctx.setLineDash(pointille ? POINTILLE : []);
      ctx.stroke(chemin);
    }
    ctx.setLineDash([]);
    for (const { x, y, l, sautees, opacite } of ponts) {
      const texte = pluriel(sautees, 'génération');
      if (this.mesurer(texte) > l) continue;  // de loin, elle déborderait sur la voisine
      ctx.globalAlpha = opacite;
      this.ecrire(texte, x, y, this.couleurs.discret, this.couleurs.fond);
    }
    ctx.globalAlpha = 1;
  }

  #rectangles(places) {
    const { ctx, vue } = this, e = vue.echelle, connues = places.filter((p) => p.carte.personne && !this.#ecartee(p.carte));
    const cleDe = ({ carte: c }) => `${c.centrale ? 'centre' : this.coloration.de(c.personne)} ${this.#enRetrait(c)}`;
    for (const [cle, siennes] of Map.groupBy(connues, cleDe)) {
      const nomCouleur = this.coloration.de(siennes[0].carte.personne);
      ctx.globalAlpha = (cle.endsWith('true') ? ESTOMPE : 1) * (nomCouleur === null ? 0.45 : 1);
      ctx.fillStyle = cle.startsWith('centre') ? this.couleurs.centre : this.#teinte(nomCouleur);
      ctx.beginPath();
      for (const { x, y, carte } of siennes) {
        const mini = this.chemin?.cartes.has(carte.cle) ? 5 : 1, l = Math.max(mini, (carte.l - 4) * e), h = Math.max(mini, 2, carte.h * e);
        ctx.rect(vue.x + x * e - l / 2, vue.y + y * e - h / 2, l, h);
      }
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.strokeStyle = this.couleurs.texte;
    ctx.lineWidth = 2.5;
    for (const p of places) {
      if (!p.carte.centrale) continue;
      ctx.beginPath();
      ctx.arc(vue.x + p.x * e, vue.y + p.y * e, Math.max(REPERE, p.carte.l * e * 0.7), 0, 2 * Math.PI);
      ctx.stroke();
    }
  }
}
