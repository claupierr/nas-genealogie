// Dessin de la constellation sur un Canvas : des milliers de bulles et leurs liens restent fluides, là où autant d'éléments de page ne le seraient pas.
import type { PersonneLiee } from '../noyau/modeles.ts';
import type { Cercle, Point, Pose } from '../noyau/repere.ts';
import type { Ciel, Pas, PersonneCiel } from '../donnees/ciel.ts';
import type { Coloration } from '../donnees/coloration.ts';
import type { Version } from '../donnees/etiquettes.ts';
import { departs, lienSuivi } from '../donnees/ciel.ts';
import { sansCollision } from '../donnees/etiquettes.ts';
import { versEcran } from '../noyau/repere.ts';
import { dates, enTitre, nom, pluriel, prenom } from '../noyau/format.ts';
import { INCONNUE } from './couleurs.ts';
import type { Trace } from './lignee.ts';
import { ToileLignee } from './lignee.ts';

export interface EtatCiel { ciel: Ciel; coloration: Coloration; choisie: number | null; accent: Set<number> | null; suite: Pas[]; garde: (p: PersonneLiee) => boolean }
interface VersionNom extends Version { textes: string[]; pont?: boolean }

const RAYON_NOM = 5;        // pixels : en deçà, une bulle ne porte pas de nom
const RAYON_DETAIL = 2;     // en deçà : pas de contour
const ECHELLE_DATES = 0.7;  // à partir de laquelle dates et profession s'écrivent sous le nom
const LETTRES = 30;         // d'une profession, au plus
const ESTOMPE = 0.13;
const LONGUEUR_PONT = 110;  // pixels
const LIGNE = 13;           // d'une ligne de texte à la suivante
const SUIVI = { trait: 4, rayon: 4 };  // au moins, en pixels : le lien suivi se voit de loin
const CENTRE = { rayon: 11, halo: 8 };  // en pixels, au moins ; et place que prend son double anneau
const PAS_TRAIT = 0.5;      // pixels : les traits d'épaisseurs voisines se tracent ensemble

// Une couleur ou un filtre ne lisent que les champs propres à la personne, pas ses liens, que la constellation remplace par des rangs.
const lue = (p: PersonneCiel) => p as unknown as PersonneLiee;
const couper = (texte: string) => (texte.length > LETTRES ? `${texte.slice(0, LETTRES - 1).trimEnd()}…` : texte);

export class DessinCiel extends ToileLignee {
  etat: EtatCiel | null = null;
  noms: (string | null)[] = [];
  suivis = new Set<number>();
  lien: ReturnType<typeof lienSuivi> = [];
  places: Point[] = [];
  rayons: number[] = [];
  ponts: { x: number; y: number; sautees: number }[] = [];

  constructor(canvas: HTMLCanvasElement, public vue: Pose) {
    super(canvas);
  }

  // etat : { ciel, coloration (donnees/coloration.ts), choisie (k ou null), accent (Set de k, ou null), suite (pas du lien à suivre, toutes branches comprises),
  // garde(p) : faux pour une personne que les filtres écartent, pendant un geste }
  montrer(etat: EtatCiel) {
    if (etat.ciel !== this.etat?.ciel || etat.coloration !== this.etat.coloration) {
      this.noms = etat.ciel.personnes.map((p) => etat.coloration.de(lue(p)));
      this.oublierTeintes();
    }
    this.etat = etat;
    this.suivis = new Set(etat.suite.flat());
    this.lien = lienSuivi(etat.ciel, etat.suite);
    this.demander();
  }

  // Au moins une bulle serait à l'écran, pour cette vue.
  visible(vue: Pose) {
    return !!this.etat?.ciel.personnes.some((p) => this.dedans(...versEcran(vue, p.x, p.y)));
  }

  dessiner() {
    if (!this.etat || !this.canvas.width) return;
    this.lireCouleurs();
    const { ctx, vue, l, h } = this, { ciel, accent, garde } = this.etat;
    this.places = ciel.personnes.map((p) => versEcran(vue, p.x, p.y));
    this.rayons = ciel.personnes.map((p) => Math.max(p.r * vue.echelle, p.k === 0 ? CENTRE.rayon : this.suivis.has(p.k) ? SUIVI.rayon : 0));
    this.effacer();
    const montrees = ciel.personnes.map((p) => this.suivis.has(p.k) || garde(lue(p))), actives = ciel.personnes.map((p) => montrees[p.k] && (!accent || accent.has(p.k) || this.suivis.has(p.k)));
    const visibles = ciel.personnes.filter(({ k }) => {
      const [x, y] = this.places[k], r = this.rayons[k] + CENTRE.halo;
      return montrees[k] && x + r > 0 && x - r < l && y + r > 0 && y - r < h;
    });
    const devant = visibles.filter((p) => actives[p.k]);
    this.#liens(montrees, actives);
    ctx.globalAlpha = ESTOMPE;
    this.#bulles(visibles.filter((p) => !actives[p.k]));
    ctx.globalAlpha = 1;
    this.#suivi();
    this.#bulles(devant);
    this.#noms(devant);
  }

  // Épaisseur à l'écran du lien d'une personne, prise du côté éloigné du centre ; jamais plus large que sa bulle.
  #epaisseur({ k, trait }: PersonneCiel) {
    return Math.max(0.5, Math.min(trait, 1.6 * this.rayons[k]));
  }

  #liens(montrees: boolean[], actives: boolean[]) {
    const { l, h } = this, { ciel } = this.etat!, { personnes, couples } = ciel, traces = new Map<string, Trace>();
    this.ponts = [];  // milieux des pointillés assez longs pour porter leur nombre de générations
    const tracer = ([x1, y1]: Point, [x2, y2]: Point, nomCouleur: string | null, large: number, actif: boolean, sautees = 0) => {
      if (Math.max(x1, x2) < 0 || Math.min(x1, x2) > l || Math.max(y1, y2) < 0 || Math.min(y1, y2) > h) return;
      const pointille = sautees > 0, epaisseur = pointille ? 1.5 : Math.ceil(large / PAS_TRAIT) * PAS_TRAIT, cle = `${nomCouleur} ${epaisseur} ${actif} ${pointille}`;
      if (pointille && actif && Math.hypot(x2 - x1, y2 - y1) > LONGUEUR_PONT) this.ponts.push({ x: (x1 + x2) / 2, y: (y1 + y2) / 2, sautees });
      let trace = traces.get(cle);
      if (!trace) traces.set(cle, trace = { chemin: new Path2D(), nomCouleur, epaisseur, opacite: actif ? 0.7 : ESTOMPE, pointille, devant: actif });
      trace.chemin.moveTo(x1, y1);
      trace.chemin.lineTo(x2, y2);
    };
    for (const couple of couples) {
      const parents = couple.parents.filter((k) => montrees[k]);
      if (!parents.length) continue;
      const [a, b = a] = parents;
      if (a !== b && ciel.sens !== 'ascendants') tracer(this.places[a], this.places[b], INCONNUE, 1.5, actives[a] && actives[b]);
      for (const depart of departs(ciel, { parents })) {
        for (const [i, k] of couple.enfants.entries()) {
          if (!montrees[k]) continue;
          const loin = personnes[k].generation > personnes[depart[0]].generation ? k : depart[0];
          tracer(this.#milieu(depart), this.places[k], this.noms[loin], this.#epaisseur(personnes[loin]), actives[k] && depart.some((j) => actives[j]), couple.sautees[i]);
        }
      }
    }
    this.tracer(traces);
  }

  #milieu([a, b = a]: number[]): Point {
    const [p, q] = [this.places[a], this.places[b]];
    return [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
  }

  // Lien suivi : par-dessus les autres traits, sous les bulles.
  #suivi() {
    const { ctx } = this, { personnes } = this.etat!.ciel;
    ctx.lineJoin = 'round';
    for (const [a, parents, b, sautees] of this.lien) {
      const loin = personnes[b].generation > personnes[a].generation ? b : a;
      ctx.setLineDash(sautees ? [3, 9] : []);
      ctx.lineWidth = Math.max(SUIVI.trait, sautees ? 0 : this.#epaisseur(personnes[loin]) + 1);
      ctx.strokeStyle = this.teinte(this.noms[loin]);
      ctx.beginPath();
      ctx.moveTo(...this.places[a]);
      ctx.lineTo(...this.#milieu(parents));
      ctx.lineTo(...this.places[b]);
      ctx.stroke();
    }
    ctx.setLineDash([]);
  }

  #cercle(k: number, ecart = 0) {
    const [x, y] = this.places[k], r = Math.max(0.8, this.rayons[k] + ecart);
    this.ctx.moveTo(x + r, y);
    this.ctx.arc(x, y, r, 0, 2 * Math.PI);
  }

  #cerner(ks: number[], epaisseur: number, encre: string, ecart: number) {
    const { ctx } = this;
    ctx.lineWidth = epaisseur;
    ctx.strokeStyle = encre;
    ctx.beginPath();
    for (const k of ks) this.#cercle(k, ecart);
    ctx.stroke();
  }

  // Les contours sont tracés à l'intérieur de la bulle : deux bulles voisines ne se touchent jamais.
  #bulles(personnes: PersonneCiel[]) {
    const { ctx, vue: { echelle: e } } = this, couleurs = this.couleurs!, ks = personnes.map((p) => p.k).filter((k) => k), epaisseur = Math.min(2.5, 2.4 * e);
    for (const [nomCouleur, siens] of Map.groupBy(ks, (k) => this.noms[k])) {
      ctx.fillStyle = nomCouleur === null ? couleurs.fond : this.teinte(nomCouleur);
      ctx.beginPath();
      for (const k of siens) this.#cercle(k);
      ctx.fill();
      if (nomCouleur === null) this.#cerner(siens, Math.min(2, epaisseur), this.teinte(INCONNUE), -1);
    }
    this.#cerner(personnes.filter((p) => p.k && p.vivant && this.rayons[p.k] >= RAYON_DETAIL).map((p) => p.k), epaisseur, couleurs.texte, -epaisseur / 2);
    const { choisie } = this.etat!;
    if (choisie && personnes.some((p) => p.k === choisie)) this.#cerner([choisie], 3, couleurs.texte, 3);
    if (!personnes.some((p) => p.k === 0)) return;
    ctx.fillStyle = couleurs.centre;  // la personne au centre : une couleur qui n'est qu'à elle, et un double anneau
    ctx.beginPath();
    this.#cercle(0);
    ctx.fill();
    this.#cerner([0], 3, couleurs.fond, 1.5);
    this.#cerner([0], 3, couleurs.texte, 5);
  }

  // Prénom et nom ; de près, dates et profession dessous s'il y a la place. Les personnes du lien suivi sont servies les premières.
  #noms(personnes: PersonneCiel[]) {
    const { choisie, accent } = this.etat!, couleurs = this.couleurs!, etiquettes: { versions: VersionNom[]; rang: number }[] = [], bulles: Cercle[] = [];
    const version = (textes: string[], [x, y]: Point, r: number): VersionNom => {
      const l = Math.max(...textes.map((t) => this.mesurer(t))), h = LIGNE * textes.length + 1, haut = r + h / 2 + 1.5, cote = r + l / 2 + 4;
      return { textes, l, h, places: [[x, y + haut], [x, y - haut], [x + cote, y], [x - cote, y]] };
    };
    for (const p of personnes) {
      const place = this.places[p.k], r = this.rayons[p.k] + (p.k ? p.k === choisie ? 4 : 0 : CENTRE.halo);
      if (r >= RAYON_DETAIL) bulles.push({ x: place[0], y: place[1], r });
      if (r < RAYON_NOM && !(accent && accent.size < 60) && p.k !== choisie) continue;
      const court = [prenom(p), nom(p)], suite = this.vue.echelle < ECHELLE_DATES ? [] : [dates(lue(p)), p.metier && couper(enTitre(p.metier))].filter(Boolean);
      etiquettes.push({ versions: [...(suite.length ? [version([...court, ...suite], place, r)] : []), version(court, place, r)],
        rang: p.k === choisie ? -2 : this.suivis.has(p.k) ? -1 : p.generation + (p.conjoint ? 0.5 : 0) - p.n / 1e6 });
    }
    for (const { x, y, sautees } of this.ponts) {
      const textes = [pluriel(sautees, 'génération')];
      etiquettes.push({ versions: [{ textes, l: this.mesurer(textes[0]), h: LIGNE + 1, places: [[x, y]], pont: true }], rang: Infinity });
    }
    etiquettes.sort((a, b) => a.rang - b.rang);
    for (const { textes, x, y, pont } of sansCollision(etiquettes, bulles)) {
      for (const [i, texte] of textes.entries()) this.ecrire(texte, x, y + (i - (textes.length - 1) / 2) * LIGNE, pont || i > 1 ? couleurs.discret : couleurs.texte, couleurs.fond);
    }
  }
}
