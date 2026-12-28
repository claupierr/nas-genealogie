// Dessin des migrations par-dessus le fond de carte, sur un Canvas : milliers de lieux et de trajets, redessinés à chaque image d'un geste.
import type { Map as Carte } from 'maplibre-gl';
import type { Filtres } from '../donnees/filtres.ts';
import type { Etape, Groupe, Groupes, Migrations } from '../donnees/migrations.ts';
import { couleur } from '../noyau/theme.ts';
import { partager } from '../donnees/anneaux.ts';
import { sansCollision } from '../donnees/etiquettes.ts';
import { courbe, grouper, mercator, rassembler } from '../donnees/migrations.ts';
import { nombre } from '../noyau/format.ts';
import { Toile } from './toile.ts';

interface Cercle { x: number; y: number; r: number; n: number; groupe: Groupe; parts?: [string, number, number][] }
interface Nomme { x: number; y: number; r: number; texte: string; rang: number }
interface Point { x: number; y: number }
export interface EtatMigrations { donnees: Migrations; filtres: Filtres; ecart: number; points: { montres: string[]; rayons: number[] } | null; parcours: Etape[] | null }

const ANNEES_VIVES = 80;   // avant la fin de la période ; un trajet plus ancien a fini de s'estomper
const PALE = 0.28;
const ANNEAU = { trou: 0.58, mini: 10, chiffres: 15 };  // part du rayon vide au centre ; en deçà de ces rayons, en pixels : disque plein, et aucun nombre
export const COULEURS: Record<string, string> = { naissance: 'domaine-1', deces: 'domaine-2' };
const rayon = (n: number) => (n ? Math.min(15, 2 + 1.1 * Math.log2(1 + n)) : 0);

export class DessinMigrations extends Toile<{ texte: string; fond: string; trajet: string; faits: Record<string, string> }> {
  cercles: Cercle[] = [];
  etat: EtatMigrations | null = null;
  donnees: Migrations | null = null;
  palier = 0;
  ecart = 0;
  groupes!: Groupes;
  resultat: ReturnType<typeof rassembler> | null = null;
  cle = '';
  projeter!: (p: Point) => Point;

  constructor(canvas: HTMLCanvasElement, public carte: Carte) {
    super(canvas);
    carte.on('render', () => this.dessiner());  // dans la même image que le fond : les deux ne se décalent jamais
  }

  // etat : { donnees, filtres, ecart (pixels entre deux lieux distincts), points (null, ou naissances et décès sans flèches : { montres, rayons }), parcours (étapes d'une personne) ou null }
  montrer(etat: EtatMigrations) {
    this.etat = etat;
    this.demander();
  }

  // Résultat gardé : pendant un déplacement de la carte, seule la projection change.
  #calculer(zoom: number) {
    const { donnees, filtres, ecart } = this.etat!, palier = Math.floor(zoom * 2) / 2;
    if (this.donnees !== donnees || this.palier !== palier || this.ecart !== ecart) {
      Object.assign(this, { donnees, palier, ecart, groupes: grouper(donnees.sites, 512 * 2 ** palier, ecart), resultat: null });
    }
    const cle = JSON.stringify(filtres);
    if (!this.resultat || this.cle !== cle) Object.assign(this, { cle, resultat: rassembler(donnees, this.groupes, filtres) });
    return this.resultat!;
  }

  dessiner() {
    if (!this.etat || !this.canvas.width) return;
    this.couleurs ??= { texte: couleur('texte'), fond: couleur('terre'), trajet: couleur('bleu'), faits: Object.fromEntries(Object.entries(COULEURS).map(([f, nom]) => [f, couleur(nom)])) };
    const { ctx, etat: { points, parcours, filtres } } = this, zoom = this.carte.getZoom(), monde = 512 * 2 ** zoom;
    const { lng, lat } = this.carte.getCenter(), centre = mercator(lat, lng);
    this.projeter = (p) => ({ x: (p.x - centre.x) * monde + this.l / 2, y: (p.y - centre.y) * monde + this.h / 2 });
    const { effectifs, reunis } = this.#calculer(zoom);
    this.effacer();
    const anneaux = points && partager(effectifs, points.montres, points.rayons);
    const cercles: Cercle[] = this.groupes.groupes.map((g, k) => ({ ...this.projeter(g), groupe: g, ...(anneaux ? anneaux[k]
      : { n: effectifs[k].total, r: rayon(effectifs[k].total) || (effectifs[k].trajets && 2.5) }) }));  // 2,5 : lieu connu par la seule naissance d'un enfant
    this.cercles = cercles.filter((c) => c.r && c.x > -c.r && c.x < this.l + c.r && c.y > -c.r && c.y < this.h + c.r).sort((a, b) => b.n - a.n);  // les petits par-dessus
    const attenue = parcours ? 0.15 : 1;
    if (points) this.#naissancesEtDeces(attenue);
    else {
      const fin = filtres.a ?? new Date().getFullYear();
      for (const t of reunis) {
        const fraicheur = Math.max(PALE, 1 - (fin - t.annee) / ANNEES_VIVES);
        this.#fleche(cercles[t.de.n], cercles[t.a.n], Math.min(7, 1.1 + 0.9 * Math.log2(t.n)), fraicheur * attenue);
      }
      ctx.globalAlpha = attenue;
      ctx.fillStyle = this.couleurs!.texte;
      ctx.strokeStyle = this.couleurs!.fond;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (const c of this.cercles) { ctx.moveTo(c.x + c.r, c.y); ctx.arc(c.x, c.y, c.r, 0, 2 * Math.PI); }
      ctx.fill();
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    if (parcours) this.#parcours(parcours);
    else this.#noms(this.cercles.map((c) => ({ ...c, texte: c.groupe.nom, rang: -c.n })));
  }

  #fleche(a: Point, b: Point & { r: number }, largeur: number, opacite: number) {
    if (Math.max(a.x, b.x) < 0 || Math.min(a.x, b.x) > this.l || Math.max(a.y, b.y) < 0 || Math.min(a.y, b.y) > this.h) return;
    const { ctx } = this, { cx, cy, x, y, angle } = courbe(a, b, b.r), pointe = 5 + largeur * 1.6, part = Math.PI / 7;
    ctx.globalAlpha = opacite;
    ctx.strokeStyle = ctx.fillStyle = this.couleurs!.trajet;
    ctx.lineWidth = largeur;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.quadraticCurveTo(cx, cy, x - Math.cos(angle) * pointe * 0.7, y - Math.sin(angle) * pointe * 0.7);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x - Math.cos(angle - part) * pointe, y - Math.sin(angle - part) * pointe);
    ctx.lineTo(x - Math.cos(angle + part) * pointe, y - Math.sin(angle + part) * pointe);
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  // Un anneau par lieu, partagé entre naissances et décès, le total au centre.
  #naissancesEtDeces(attenue: number) {
    const { ctx } = this, { fond, texte, faits } = this.couleurs!;
    ctx.globalAlpha = attenue;
    for (const { x, y, r, n, parts = [] } of this.cercles) {
      for (const [fait, debut, fin] of parts) {
        ctx.fillStyle = faits[fait];
        ctx.beginPath();
        if (parts.length > 1) ctx.moveTo(x, y);
        ctx.arc(x, y, r, debut, fin);
        ctx.closePath();
        ctx.fill();
        if (parts.length > 1) this.#cerner(fond);
      }
      if (r > ANNEAU.mini) {
        this.#disque(x, y, r * ANNEAU.trou, fond);
        const total = nombre(n);
        if (r > ANNEAU.chiffres && this.mesurer(total) < 2 * r * ANNEAU.trou - 2) this.ecrire(total, x, y + 1, texte, fond);
      }
      ctx.beginPath();
      ctx.arc(x, y, r + 1, 0, 2 * Math.PI);
      this.#cerner(fond);
    }
    ctx.globalAlpha = 1;
  }

  #disque(x: number, y: number, r: number, encre: string) {
    const { ctx } = this;
    ctx.fillStyle = encre;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 2 * Math.PI);
    ctx.fill();
  }

  // Le tracé en cours.
  #cerner(encre: string) {
    this.ctx.lineWidth = 2;
    this.ctx.strokeStyle = encre;
    this.ctx.stroke();
  }

  // Étapes d'une personne, dans l'ordre, même hors du périmètre affiché.
  #parcours(etapes: Etape[]) {
    const vues = new Map<string, Nomme>();
    const lieux = etapes.map((e) => ({ ...this.projeter(mercator(e.latitude, e.longitude)), r: 6, texte: e.commune, rang: 0 }));
    for (let k = 1; k < lieux.length; k++) this.#fleche(lieux[k - 1], lieux[k], 3, 1);
    for (const c of lieux) {
      this.#disque(c.x, c.y, c.r, this.couleurs!.trajet);
      this.#cerner(this.couleurs!.fond);
      vues.set(c.texte, c);
    }
    this.#noms([...vues.values()]);
  }

  #noms(cercles: Nomme[]) {
    const etiquettes = cercles.sort((a, b) => a.rang - b.rang).slice(0, 150).map(({ x, y, r, texte }) => {
      const l = this.mesurer(texte), cote = r + l / 2 + 5;
      return { versions: [{ places: [[x + cote, y], [x - cote, y], [x, y + r + 9], [x, y - r - 9],
        [x + cote, y + r + 4], [x + cote, y - r - 4], [x - cote, y + r + 4], [x - cote, y - r - 4]], l, h: 14, texte }] };
    });
    for (const { texte, x, y } of sansCollision(etiquettes, cercles)) this.ecrire(texte, x, y, this.couleurs!.texte, this.couleurs!.fond);
  }
}
