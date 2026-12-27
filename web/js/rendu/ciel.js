// Dessin de la constellation sur un Canvas : des milliers de bulles et leurs liens restent fluides, là où autant d'éléments de page ne le seraient pas.
import { lienSuivi } from '../donnees/ciel.js';
import { sansCollision } from '../donnees/etiquettes.js';
import { nom, pluriel, prenom } from '../noyau/format.js';
import { teinte } from './branches.js';
import { Toile, couleur } from './toile.js';

const RAYON_NOM = 5;        // pixels : en deçà, une bulle ne porte pas de nom
const RAYON_DETAIL = 2;     // en deçà : pas de contour
const ESTOMPE = 0.13;
const LONGUEUR_PONT = 110;  // pixels
const LIGNE = 13;           // entre le prénom et le nom
const POINTILLE = [2, 7];   // pixels : lien par-dessus des générations écartées
const SUIVI = { trait: 4, rayon: 4 };  // au moins, en pixels : le lien suivi se voit de loin

export class DessinCiel extends Toile {
  constructor(canvas, vue) {
    super(canvas);
    this.vue = vue;
    this.etat = null;
  }

  // etat : { ciel, choisie (k ou null), accent (Set de k, ou null), suite (k du lien à suivre, dans l'ordre), garde(p) : faux pour
  // une personne que les filtres écartent, pendant un geste }
  montrer(etat) {
    if (etat.ciel !== this.etat?.ciel) this.couleurs = null;  // ses branches peuvent différer
    this.etat = etat;
    this.suivis = new Set(etat.suite);
    this.lien = lienSuivi(etat.ciel, etat.suite);
    this.demander();
  }

  // Au moins une bulle serait à l'écran, pour cette vue.
  visible({ x, y, echelle: e }) {
    return !!this.etat?.ciel.personnes.some((p) => this.dedans(x + p.x * e, y + p.y * e));
  }

  #lireCouleurs() {
    this.couleurs = { texte: couleur('texte'), fond: couleur('surface'), discret: couleur('texte-2') };
    this.teintes = new Map([...new Set(this.etat.ciel.personnes.map((p) => p.branche))].map((b) => [b, couleur(teinte(b))]));
  }

  dessiner() {
    if (!this.etat || !this.canvas.width) return;
    if (!this.couleurs) this.#lireCouleurs();
    const { ctx, vue: { x, y, echelle: e }, l, h } = this, { ciel, accent, garde } = this.etat;
    this.X = (v) => x + v * e;
    this.Y = (v) => y + v * e;
    this.effacer();
    const montrees = ciel.personnes.map((p) => this.suivis.has(p.k) || garde(p)), actives = ciel.personnes.map((p) => montrees[p.k] && (!accent || accent.has(p.k) || this.suivis.has(p.k)));
    const visibles = ciel.personnes.filter((p) => montrees[p.k] && this.X(p.x + p.r) > 0 && this.X(p.x - p.r) < l && this.Y(p.y + p.r) > 0 && this.Y(p.y - p.r) < h);
    const devant = visibles.filter((p) => actives[p.k]);
    this.#liens(montrees, actives);
    ctx.globalAlpha = ESTOMPE;
    this.#bulles(visibles.filter((p) => !actives[p.k]));
    ctx.globalAlpha = 1;
    this.#suivi();
    this.#bulles(devant);
    this.#noms(devant);
  }

  // Un seul tracé par couleur : bien plus rapide que des milliers de petits.
  #parTeinte(personnes, tracer, finir) {
    for (const [branche, siennes] of Map.groupBy(personnes, (p) => p.branche)) {
      this.ctx.beginPath();
      for (const p of siennes) tracer(p);
      finir(this.teintes.get(branche));
    }
  }

  // Trait entre conjoints, puis du milieu du couple vers chaque enfant, à la couleur de la branche la plus éloignée du centre.
  #liens(montrees, actives) {
    const { ctx, vue: { echelle: e }, l, h } = this, { personnes, couples } = this.etat.ciel, traces = new Map();
    this.ponts = [];  // milieux des pointillés assez longs pour porter leur nombre de générations
    const tracer = (x1, y1, x2, y2, branche, actif, sautees = 0) => {
      if (Math.max(x1, x2) < 0 || Math.min(x1, x2) > l || Math.max(y1, y2) < 0 || Math.min(y1, y2) > h) return;
      const pointille = sautees > 0, cle = `${branche} ${actif} ${pointille}`;
      if (pointille && actif && Math.hypot(x2 - x1, y2 - y1) > LONGUEUR_PONT) this.ponts.push({ x: x1 + (x2 - x1) / 2, y: y1 + (y2 - y1) / 2, sautees });
      let trace = traces.get(cle);
      if (!trace) traces.set(cle, trace = { chemin: new Path2D(), branche, actif, pointille });
      trace.chemin.moveTo(x1, y1);
      trace.chemin.lineTo(x2, y2);
    };
    for (const { parents, enfants, sautees } of couples) {
      const [a, b = a] = parents.filter((k) => montrees[k]).map((k) => personnes[k]);
      if (!a) continue;
      const ax = this.X(a.x), ay = this.Y(a.y), bx = this.X(b.x), by = this.Y(b.y);
      if (a !== b) tracer(ax, ay, bx, by, null, actives[a.k] && actives[b.k]);
      for (const [i, k] of enfants.entries()) {
        if (!montrees[k]) continue;
        const enfant = personnes[k], loin = enfant.generation > a.generation ? enfant : a;
        tracer((ax + bx) / 2, (ay + by) / 2, this.X(enfant.x), this.Y(enfant.y), loin.branche, actives[k] && (actives[a.k] || actives[b.k]), sautees[i]);
      }
    }
    for (const { chemin, branche, actif, pointille } of [...traces.values()].sort((a, b) => a.actif - b.actif)) {
      ctx.globalAlpha = actif ? 0.75 : ESTOMPE;
      ctx.lineWidth = Math.max(0.5, 2.4 * Math.min(1.3, e));
      ctx.strokeStyle = branche === null ? this.couleurs.texte : this.teintes.get(branche);
      ctx.setLineDash(pointille ? POINTILLE : []);
      ctx.stroke(chemin);
    }
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
  }

  // Lien suivi : par-dessus les autres traits, sous les bulles.
  #suivi() {
    const { ctx, vue: { echelle: e } } = this, { personnes } = this.etat.ciel;
    ctx.lineWidth = Math.max(SUIVI.trait, 6 * Math.min(1.3, e));
    ctx.lineJoin = 'round';
    for (const [a, parents, b, sautees] of this.lien) {
      ctx.setLineDash(sautees ? [3, 9] : []);
      const [depart, arrivee, p, q = p] = [a, b, ...parents].map((k) => personnes[k]), loin = arrivee.generation > depart.generation ? arrivee : depart;
      ctx.strokeStyle = this.teintes.get(loin.branche);
      ctx.beginPath();
      ctx.moveTo(this.X(depart.x), this.Y(depart.y));
      ctx.lineTo(this.X((p.x + q.x) / 2), this.Y((p.y + q.y) / 2));
      ctx.lineTo(this.X(arrivee.x), this.Y(arrivee.y));
      ctx.stroke();
    }
    ctx.setLineDash([]);
  }

  #rayon(p) {
    const r = p.r * this.vue.echelle;
    return this.suivis.has(p.k) ? Math.max(SUIVI.rayon, r) : r;
  }

  // Les contours sont tracés à l'intérieur de la bulle : deux bulles voisines ne se touchent jamais.
  #bulles(personnes) {
    const { ctx, vue: { echelle: e }, couleurs } = this, cercle = (p, retrait = 0) => {
      const r = Math.max(0.8, this.#rayon(p) - retrait), x = this.X(p.x), y = this.Y(p.y);
      ctx.moveTo(x + r, y);
      ctx.arc(x, y, r, 0, 2 * Math.PI);
    };
    this.#parTeinte(personnes, (p) => cercle(p), (teinte) => { ctx.fillStyle = teinte; ctx.fill(); });
    const epaisseur = Math.min(2.5, 2.4 * e);
    ctx.strokeStyle = couleurs.texte;
    ctx.lineWidth = epaisseur;
    ctx.beginPath();
    for (const p of personnes) if (p.vivant && p.r * e >= RAYON_DETAIL) cercle(p, epaisseur / 2);
    ctx.stroke();
    const choisie = personnes.find((p) => p.k === this.etat.choisie);
    if (!choisie) return;
    ctx.lineWidth = Math.max(3, epaisseur * 1.6);
    ctx.beginPath();
    cercle(choisie, ctx.lineWidth / 2 - 1);
    ctx.stroke();
  }

  // Prénom, et nom dessous ; les personnes du lien suivi sont servies les premières.
  #noms(personnes) {
    const { choisie, accent } = this.etat, etiquettes = [], bulles = [];
    for (const p of personnes) {
      const r = this.#rayon(p), x = this.X(p.x), y = this.Y(p.y);
      if (r >= RAYON_DETAIL) bulles.push({ x, y, r });
      if (r < RAYON_NOM && !(accent && accent.size < 60) && p.k !== choisie) continue;
      const textes = [prenom(p), nom(p)], large = Math.max(...textes.map((t) => this.mesurer(t))), cote = r + large / 2 + 4;
      etiquettes.push({ places: [[x, y + r + 15], [x, y - r - 15], [x + cote, y], [x - cote, y]], textes, l: large,
        rang: p.k === choisie ? -2 : this.suivis.has(p.k) ? -1 : p.generation + (p.conjoint ? 0.5 : 0) });
    }
    for (const { x, y, sautees } of this.ponts) {
      const textes = [pluriel(sautees, 'génération')];
      etiquettes.push({ places: [[x, y]], textes, l: this.mesurer(textes[0]), rang: Infinity, discret: true });
    }
    etiquettes.sort((a, b) => a.rang - b.rang);
    for (const { textes, x, y, discret } of sansCollision(etiquettes, bulles, 14 + LIGNE)) {
      for (const [i, texte] of textes.entries()) this.ecrire(texte, x, y + (i - (textes.length - 1) / 2) * LIGNE, discret ? this.couleurs.discret : this.couleurs.texte, this.couleurs.fond);
    }
  }
}
