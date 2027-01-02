// Dessin de la constellation sur un Canvas : des milliers de bulles et leurs liens restent fluides, là où autant d'éléments de page ne le seraient pas.
import type { PersonneLiee } from '../noyau/modeles.ts';
import type { Cercle, Point, Pose } from '../noyau/repere.ts';
import type { Ciel, Pas, PersonneCiel } from '../donnees/ciel.ts';
import type { Coloration } from '../donnees/coloration.ts';
import type { Version } from '../donnees/etiquettes.ts';
import { departs, lienSuivi } from '../donnees/ciel.ts';
import { DOUBLE, cleLien, duCentre, trajet } from '../donnees/coudes.ts';
import { sansCollision } from '../donnees/etiquettes.ts';
import { limiter } from '../noyau/calcul.ts';
import { longueur, versEcran } from '../noyau/repere.ts';
import { dates, direMetier, nom, pluriel, prenom } from '../noyau/format.ts';
import { calme } from '../noyau/mouvement.ts';
import { INCONNUE } from './couleurs.ts';
import { NOM, POLICE } from './toile.ts';
import type { Trace } from './lignee.ts';
import { ToileLignee } from './lignee.ts';

export interface EtatCiel { ciel: Ciel; coloration: Coloration; choisie: number | null; accent: Set<number> | null; suite: Pas[]; garde: (p: PersonneLiee) => boolean }
interface VersionNom extends Version { textes: string[]; station?: number }  // abscisse de la bulle nommée ; aucune : le nombre de générations d'un pointillé
interface Fondu { avant: HTMLCanvasElement; apres: HTMLCanvasElement; debut: number }
interface Lien { points: Point[]; bouts: [number, number] }                  // rayons des bulles aux deux bouts

const RAYON_NOM = 5;        // pixels : en deçà, une bulle ne porte pas de nom
const RAYON_DETAIL = 2;     // en deçà : pas de contour
const ECHELLE_DATES = 0.7;  // à partir de laquelle dates et profession s'écrivent sous le nom
const ECHELLE_VALEURS = 1;  // à partir de laquelle le nombre qui colore s'écrit dans la bulle, si elle y tient
const VALEUR = { petite: 12, grande: 24, part: 0.4, bord: 7 };  // taille du texte en pixels, selon le rayon ; place libre au bord
const LETTRES = 30;         // d'une profession, au plus
const ESTOMPE = 0.13;
const FONDU = 120;          // ms : d'un lien en évidence à l'autre
const LONGUEUR_PONT = 110;  // pixels
const LIGNE = 14.5;         // d'une ligne de texte à la suivante
const VIRAGE = { part: 1.3, minimum: 4.5, visible: 1.5 };  // place que prend un arrondi sur chaque segment : une part de l'épaisseur du trait, et des pixels au moins ; en deçà de `visible`, il ne se voit pas
const RAYON = 1 / Math.tan(Math.PI / 8);     // d'un virage à 45°, pour 1 pixel pris sur chaque segment
const ANNEAU = 7;           // pixels : le double anneau du centre
const JALON = 8;            // pixels : entre deux points d'un trait qu'un nom évite
const SUIVI = { trait: 4, rayon: 4 };  // au moins, en pixels : le lien suivi se voit de loin
const CENTRE = { rayon: 11, halo: 8 };  // en pixels, au moins ; et place que prend son double anneau
const PAS_TRAIT = 0.5;      // pixels : les traits d'épaisseurs voisines se tracent ensemble

// Une couleur ou un filtre ne lisent que les champs propres à la personne, pas ses liens, que la constellation remplace par des rangs.
const lue = (p: PersonneCiel) => p.source;
const entre = (a: Point, b: Point, part: number): Point => [a[0] + (b[0] - a[0]) * part, a[1] + (b[1] - a[1]) * part];
const couper = (texte: string) => (texte.length > LETTRES ? `${texte.slice(0, LETTRES - 1).trimEnd()}…` : texte);

export class DessinCiel extends ToileLignee {
  etat: EtatCiel | null = null;
  noms: (string | null)[] = [];
  suivis = new Set<number>();
  lien: ReturnType<typeof lienSuivi> = [];
  places: Point[] = [];
  rayons: number[] = [];
  ponts: { x: number; y: number; sautees: number }[] = [];
  jalons: Cercle[] = [];
  #aFondre = false;
  #fondu: Fondu | null = null;
  #copies = [document.createElement('canvas'), document.createElement('canvas')];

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
    const avant = this.etat;
    if (avant?.ciel === etat.ciel && (avant.choisie !== etat.choisie || avant.accent?.size !== etat.accent?.size)) this.#aFondre = !calme.matches;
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
    const avant = this.#aFondre ? this.#copier(0) : null;
    this.#aFondre = false;
    this.#peindre();
    this.#fondu = avant && { avant, apres: this.#copier(1), debut: performance.now() };  // tout autre dessin y met fin : la vue bouge, le fondu s'arrête
    this.#fondre(this.#fondu);
  }

  #copier(k: number) {
    const copie = this.#copies[k];
    copie.width = this.canvas.width;  // vide aussi la copie
    copie.height = this.canvas.height;
    copie.getContext('2d')!.drawImage(this.canvas, 0, 0);
    return copie;
  }

  // Les deux images se fondent, sans rien redessiner : aussi rapide pour trois mille personnes que pour dix.
  #fondre(fondu: Fondu | null) {
    if (!fondu || fondu !== this.#fondu) return;
    const { ctx, canvas } = this, part = Math.min(1, (performance.now() - fondu.debut) / FONDU);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.globalCompositeOperation = 'lighter';  // les deux parts s'ajoutent : ce qui ne change pas garde sa couleur
    for (const [image, opacite] of [[fondu.avant, 1 - part], [fondu.apres, part]] as const) {
      ctx.globalAlpha = opacite;
      ctx.drawImage(image, 0, 0);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    if (part < 1) requestAnimationFrame(() => this.#fondre(fondu)); else this.#fondu = null;
  }

  #peindre() {
    this.lireCouleurs();
    const { vue, l, h } = this, { ciel, accent, garde } = this.etat!;
    this.places = ciel.personnes.map((p) => versEcran(vue, p.x, p.y));
    this.rayons = ciel.personnes.map((p) => Math.max(p.r * vue.echelle, p.k === 0 ? CENTRE.rayon : this.suivis.has(p.k) ? SUIVI.rayon : 0));
    this.effacer();
    const montrees = ciel.personnes.map((p) => this.suivis.has(p.k) || garde(lue(p))), actives = ciel.personnes.map((p) => montrees[p.k] && (!accent || accent.has(p.k) || this.suivis.has(p.k)));
    const visibles = ciel.personnes.filter(({ k }) => {
      const [x, y] = this.places[k], r = this.rayons[k] + CENTRE.halo;
      return montrees[k] && x + r > 0 && x - r < l && y + r > 0 && y - r < h;
    });
    const devant = visibles.filter((p) => actives[p.k]);
    const { estompes, vifs } = this.#liens(montrees, actives);
    this.tracer(estompes);
    this.#bulles(visibles.filter((p) => !actives[p.k]));
    if (accent) this.#voiler();
    this.tracer(vifs);
    this.#suivi();
    this.#bulles(devant);
    this.#valeurs(devant);
    this.#noms(devant);
  }

  // Un seul voile sur tout ce qui n'est pas en évidence, dessiné plein : traits et bulles pâlissent ensemble, sans se voir au travers les uns des autres.
  #voiler() {
    const { ctx } = this;
    ctx.globalAlpha = 1 - ESTOMPE;
    ctx.fillStyle = this.couleurs!.fond;
    ctx.fillRect(0, 0, this.l, this.h);
    ctx.globalAlpha = 1;
  }

  // Épaisseur à l'écran du lien d'une personne, prise du côté éloigné du centre ; jamais plus large que sa bulle.
  #epaisseur({ k, trait }: PersonneCiel) {
    return Math.max(0.5, Math.min(trait, 1.6 * this.rayons[k]));
  }

  #liens(montrees: boolean[], actives: boolean[]) {
    const { l, h } = this, { ciel } = this.etat!, { personnes, couples } = ciel, estompes = new Map<string, Trace>(), vifs = new Map<string, Trace>();
    this.ponts = [];   // milieux des pointillés assez longs pour porter leur nombre de générations
    this.jalons = [];  // le long des traits
    const tracer = (lien: Lien, nomCouleur: string | null, large: number, actif: boolean, sautees = 0) => {
      const { points } = lien, [x1, y1] = points[0], [x2, y2] = points.at(-1)!;  // les coudes sont dans le rectangle des deux bouts
      if (Math.max(x1, x2) < 0 || Math.min(x1, x2) > l || Math.max(y1, y2) < 0 || Math.min(y1, y2) > h) return;
      const pointille = sautees > 0, epaisseur = pointille ? 1.5 : Math.ceil(large / PAS_TRAIT) * PAS_TRAIT, cle = `${nomCouleur} ${epaisseur} ${pointille}`, traces = actif ? vifs : estompes;
      if (pointille && actif && longueur(points[0], points.at(-1)!) > LONGUEUR_PONT) { const [x, y] = this.#aMiChemin(points); this.ponts.push({ x, y, sautees }); }
      if (actif) this.#jalonner(points, epaisseur);
      let trace = traces.get(cle);
      if (!trace) traces.set(cle, trace = { chemin: new Path2D(), nomCouleur, epaisseur, opacite: 1, pointille, devant: false });
      this.#couder(trace.chemin, lien, epaisseur);
    };
    for (const couple of couples) {
      const parents = couple.parents.filter((k) => montrees[k]);
      if (!parents.length) continue;
      const [a, b = a] = parents;
      if (a !== b && ciel.sens !== 'ascendants') tracer(this.#couple(a, b), INCONNUE, 1.5, actives[a] && actives[b]);
      for (const depart of departs(ciel, { parents })) {
        for (const [i, k] of couple.enfants.entries()) {
          if (!montrees[k]) continue;
          const loin = personnes[k].generation > personnes[depart[0]].generation ? k : depart[0];
          tracer(this.#lien(k, depart), this.noms[loin], this.#epaisseur(personnes[loin]), actives[k] && depart.some((j) => actives[j]), couple.sautees[i]);
        }
      }
    }
    return { estompes, vifs };
  }

  // Rayon à l'écran, anneau du centre compris.
  #bord(k: number) { return this.rayons[k] + (k ? 0 : ANNEAU); }

  // Trait d'un enfant à l'un de ses parents, ou au milieu du couple.
  #lien(enfant: number, depart: number[]): Lien {
    const { ciel } = this.etat!, [p, q = p] = depart, [a, b] = duCentre(ciel, { place: this.places[enfant], r: this.#bord(enfant) }, { place: entre(this.places[p], this.places[q], 0.5), r: p === q ? this.#bord(p) : 0 });
    return { points: trajet(a.place, b.place, ciel.coudes.get(cleLien(enfant, depart)) ?? 0, a.r, b.r), bouts: [a.r, b.r] };
  }

  // Trait entre conjoints : son milieu est celui des deux bulles, d'où partent leurs enfants.
  #couple(a: number, b: number): Lien {
    return { points: trajet(this.places[a], this.places[b], DOUBLE), bouts: [0, 0] };
  }

  // Segments droits et virages arrondis, hors des bulles autant que possible.
  #couder(chemin: Path2D | CanvasRenderingContext2D, { points, bouts }: Lien, epaisseur: number) {
    const dernier = points.length - 1, voulu = Math.max(VIRAGE.minimum, VIRAGE.part * epaisseur);
    const place = (i: number, l: number) => (i === 0 || i === dernier ? Math.max(l - bouts[i ? 1 : 0], Math.min(VIRAGE.minimum, l)) : l / 2);
    chemin.moveTo(...points[0]);
    for (let i = 1; i < dernier; i++) {
      const coude = points[i], apres = points[i + 1], t = Math.min(voulu, place(i - 1, longueur(points[i - 1], coude)), place(i + 1, longueur(coude, apres)));
      if (t < VIRAGE.visible) chemin.lineTo(coude[0], coude[1]); else chemin.arcTo(coude[0], coude[1], apres[0], apres[1], t * RAYON);
    }
    chemin.lineTo(...points[dernier]);
  }

  #aMiChemin(points: Point[]) {
    let reste = points.slice(1).reduce((s, b, i) => s + longueur(points[i], b), 0) / 2;
    for (const [i, b] of points.slice(1).entries()) {
      const l = longueur(points[i], b);
      if (reste <= l) return entre(points[i], b, l && reste / l);
      reste -= l;
    }
    return points[0];
  }

  // Repères le long d'un trait, à l'écran seulement.
  #jalonner(points: Point[], epaisseur: number) {
    const r = Math.max(JALON / 2, epaisseur / 2 + 1);
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1], b = points[i], n = Math.ceil(longueur(a, b) / JALON);
      for (let j = 1; j <= n; j++) {  // le premier est sous une bulle, ou le dernier du segment d'avant
        const x = a[0] + (b[0] - a[0]) * j / n, y = a[1] + (b[1] - a[1]) * j / n;
        if (this.dedans(x, y)) this.jalons.push({ x, y, r });
      }
    }
  }

  // Lien suivi : par-dessus les autres traits, sous les bulles.
  #suivi() {
    const { ctx } = this, { personnes } = this.etat!.ciel;
    ctx.lineJoin = 'round';
    for (const [a, parents, b, sautees] of this.lien) {
      const [p, q = p] = parents, enfant = [a, b].find((k) => !parents.includes(k)), liens: Lien[] = enfant === undefined ? [this.#couple(p, q)] : [this.#lien(enfant, parents)];
      if (enfant !== undefined && p !== q) {  // du parent suivi au milieu du couple, le long de leur trait
        const parent = a === enfant ? b : a, [bout, coude] = this.#couple(parent, parent === p ? q : p).points;
        liens.push({ points: [bout, coude, entre(this.places[p], this.places[q], 0.5)], bouts: [0, 0] });
      }
      const loin = personnes[b].generation > personnes[a].generation ? b : a;
      ctx.setLineDash(sautees ? [3, 9] : []);
      ctx.lineWidth = Math.max(SUIVI.trait, sautees ? 0 : this.#epaisseur(personnes[loin]) + 1);
      ctx.strokeStyle = this.teinte(this.noms[loin]);
      ctx.beginPath();
      for (const lien of liens) this.#couder(ctx, lien, ctx.lineWidth);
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

  // De près, au milieu de la bulle : le nombre qui lui donne sa couleur, s'il est connu et s'il y tient.
  #valeurs(personnes: PersonneCiel[]) {
    const { ctx } = this, { dire } = this.etat!.coloration;
    if (!dire || this.vue.echelle < ECHELLE_VALEURS) return;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const p of personnes) {
      const texte = dire(lue(p)), r = this.rayons[p.k] - VALEUR.bord;
      if (!texte) continue;
      for (let taille = limiter(Math.round(r * VALEUR.part), VALEUR.petite, VALEUR.grande); taille >= VALEUR.petite; taille--) {
        const police = `500 ${taille}px Roboto, system-ui, sans-serif`;
        if (Math.hypot(this.mesurer(texte, police), taille) > 2 * r) continue;
        ctx.fillStyle = this.encre(p.k ? this.teinte(this.noms[p.k]) : this.couleurs!.centre);
        ctx.font = police;
        ctx.fillText(texte, ...this.places[p.k]);
        break;
      }
    }
  }

  // Prénom et nom, contre la bulle et hors des traits, comme les stations d'un plan ; de près, dates et profession dessous s'il y a la place. Les personnes du lien suivi sont servies les premières.
  #noms(personnes: PersonneCiel[]) {
    const { choisie, accent } = this.etat!, couleurs = this.couleurs!, etiquettes: { versions: VersionNom[]; rang: number }[] = [], bulles: Cercle[] = [];
    const version = (textes: string[], [x, y]: Point, r: number): VersionNom => {
      const l = Math.max(...textes.map((t, i) => this.mesurer(t, i > 1 ? POLICE : NOM))), h = LIGNE * textes.length, demi = l / 2;
      const cote = r + demi + 5, v = r + h / 2 + 2, bord = demi - 0.6 * r;
      const cotes = [0, h / 3, -h / 3].flatMap((d) => [[x + cote, y + d], [x - cote, y + d]]);  // à droite, à gauche ; puis dessus et dessous, aligné sur un bord de la bulle ou centré
      const places = [...cotes, ...[bord, -bord, 0, demi + 2, -demi - 2].flatMap((d) => [[x + d, y - v], [x + d, y + v]])];
      const entier = ([cx, cy]: number[]) => cx > demi && cx < this.l - demi && cy > h / 2 && cy < this.h - h / 2;  // d'abord celles où il ne sort pas de l'écran
      return { textes, l, h, station: x, places: [...places.filter(entier), ...places.filter((p) => !entier(p))] };
    };
    for (const p of personnes) {
      const place = this.places[p.k], r = this.rayons[p.k] + (p.k ? p.k === choisie ? 4 : 0 : CENTRE.halo);
      if (r >= RAYON_DETAIL) bulles.push({ x: place[0], y: place[1], r });
      if (r < RAYON_NOM && !(accent && accent.size < 60) && p.k !== choisie) continue;
      const court = [prenom(p), nom(p)], suite = this.vue.echelle < ECHELLE_DATES ? [] : [dates(lue(p)), p.metier && couper(direMetier(p.metier))].filter(Boolean);
      etiquettes.push({ versions: [...(suite.length ? [version([...court, ...suite], place, r)] : []), version(court, place, r)],
        rang: p.k === choisie ? -2 : this.suivis.has(p.k) ? -1 : p.generation + (p.conjoint ? 0.5 : 0) - p.n / 1e6 });
    }
    for (const { x, y, sautees } of this.ponts) {
      const textes = [pluriel(sautees, 'génération')];
      etiquettes.push({ versions: [{ textes, l: this.mesurer(textes[0]), h: LIGNE, places: [[x, y]] }], rang: Infinity });
    }
    etiquettes.sort((a, b) => a.rang - b.rang);
    for (const { textes, x, y, l, station } of sansCollision(etiquettes, bulles, this.jalons)) {
      const ecart = x - (station ?? x), [alignement, bord]: [CanvasTextAlign, number] = Math.abs(ecart) < 2 ? ['center', x] : ecart > 0 ? ['left', x - l / 2] : ['right', x + l / 2];
      this.ecrireLignes(textes.map((texte, i) => ({ texte, y: y + (i - (textes.length - 1) / 2) * LIGNE, ...(station === undefined || i > 1 ? { encre: couleurs.discret, police: POLICE } : { encre: couleurs.nom, police: NOM }) })), bord, couleurs.fond, alignement);
    }
  }
}
