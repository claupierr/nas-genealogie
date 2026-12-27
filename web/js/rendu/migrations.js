// Dessin des migrations par-dessus le fond de carte, sur un Canvas : milliers de lieux et de trajets, redessinés à chaque image d'un geste.
import { sansCollision } from '../donnees/etiquettes.js';
import { courbe, grouper, mercator, rassembler } from '../donnees/migrations.js';
import { teinte } from './branches.js';
import { Toile, couleur } from './toile.js';

const ECART = 26;          // pixels entre deux lieux distincts
const ANNEES_VIVES = 80;   // avant la fin de la période ; un trajet plus ancien a fini de s'estomper
const PALE = 0.28;
const rayon = (n) => (n ? Math.min(15, 2 + 1.1 * Math.log2(1 + n)) : 0);

export class DessinMigrations extends Toile {
  constructor(canvas, carte) {
    super(canvas);
    this.carte = carte;
    this.cercles = [];
    carte.on('render', () => this.dessiner());  // dans la même image que le fond : les deux ne se décalent jamais
  }

  // etat : { donnees, filtres, points (naissances et décès, sans flèches), parcours (étapes d'une personne) ou null, branche }
  montrer(etat) {
    this.etat = etat;
    this.demander();
  }

  // Résultat gardé : pendant un déplacement de la carte, seule la projection change.
  #calculer(zoom) {
    const { donnees, filtres } = this.etat, palier = Math.floor(zoom * 2) / 2;
    if (this.donnees !== donnees || this.palier !== palier) {
      Object.assign(this, { donnees, palier, groupes: grouper(donnees.sites, 512 * 2 ** palier, ECART), resultat: null });
    }
    const cle = JSON.stringify(filtres);
    if (!this.resultat || this.cle !== cle) Object.assign(this, { cle, resultat: rassembler(donnees, this.groupes, filtres) });
    return this.resultat;
  }

  #teinte(branche) {
    const { teintes } = this.couleurs;
    return teintes.get(branche) ?? teintes.set(branche, couleur(teinte(branche))).get(branche);
  }

  dessiner() {
    if (!this.etat || !this.canvas.width) return;
    this.couleurs ??= { texte: couleur('texte'), fond: couleur('terre'), teintes: new Map() };
    const { ctx, etat: { points, parcours, filtres } } = this, zoom = this.carte.getZoom(), monde = 512 * 2 ** zoom;
    const { lng, lat } = this.carte.getCenter(), centre = mercator(lat, lng);
    this.projeter = (p) => ({ x: (p.x - centre.x) * monde + this.l / 2, y: (p.y - centre.y) * monde + this.h / 2 });
    const { effectifs, reunis } = this.#calculer(zoom);
    this.effacer();
    const cercles = this.groupes.groupes.map((g, k) => ({ ...this.projeter(g), groupe: g, effectif: effectifs[k],
      r: points ? Math.max(rayon(effectifs[k].naissance), rayon(effectifs[k].deces)) : rayon(effectifs[k].total) || (effectifs[k].trajets && 2.5) }));  // 2,5 : lieu connu par la seule naissance d'un enfant
    this.cercles = cercles.filter((c) => c.r && c.x > -20 && c.x < this.l + 20 && c.y > -20 && c.y < this.h + 20);
    const attenue = parcours ? 0.15 : 1;
    if (points) this.#naissancesEtDeces(attenue);
    else {
      const fin = filtres.a ?? new Date().getFullYear();
      for (const t of reunis) {
        const fraicheur = Math.max(PALE, 1 - (fin - t.annee) / ANNEES_VIVES);
        this.#fleche(cercles[t.de.n], cercles[t.a.n], this.#teinte(t.branche), Math.min(7, 1.1 + 0.9 * Math.log2(t.n)), fraicheur * attenue);
      }
      ctx.globalAlpha = attenue;
      ctx.fillStyle = this.couleurs.texte;
      ctx.strokeStyle = this.couleurs.fond;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (const c of this.cercles) { ctx.moveTo(c.x + c.r, c.y); ctx.arc(c.x, c.y, c.r, 0, 2 * Math.PI); }
      ctx.fill();
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    if (parcours) this.#parcours(parcours);
    else this.#noms(this.cercles.map((c) => ({ ...c, texte: c.groupe.nom, rang: -c.effectif.total })));
  }

  #fleche(a, b, teinteTrait, largeur, opacite) {
    if (Math.max(a.x, b.x) < 0 || Math.min(a.x, b.x) > this.l || Math.max(a.y, b.y) < 0 || Math.min(a.y, b.y) > this.h) return;
    const { ctx } = this, { cx, cy, x, y, angle } = courbe(a, b, b.r), pointe = 5 + largeur * 1.6, part = Math.PI / 7;
    ctx.globalAlpha = opacite;
    ctx.strokeStyle = ctx.fillStyle = teinteTrait;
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

  // Disque plein : naissances ; anneau : décès. À la couleur de la branche la plus présente.
  #naissancesEtDeces(attenue) {
    const { ctx } = this;
    for (const c of this.cercles) {
      const [branche] = [...c.effectif.branches].reduce((a, b) => (b[1] > a[1] ? b : a));
      ctx.fillStyle = ctx.strokeStyle = this.#teinte(branche);
      const [plein, anneau] = [rayon(c.effectif.naissance), rayon(c.effectif.deces)];
      ctx.globalAlpha = 0.5 * attenue;
      ctx.beginPath();
      ctx.arc(c.x, c.y, plein, 0, 2 * Math.PI);
      ctx.fill();
      if (!anneau) continue;
      ctx.globalAlpha = attenue;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(c.x, c.y, anneau, 0, 2 * Math.PI);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  // Étapes d'une personne, dans l'ordre, même hors du périmètre affiché.
  #parcours(etapes) {
    const { ctx } = this, vues = new Map(), trait = this.#teinte(this.etat.branche);
    const lieux = etapes.map((e) => ({ ...this.projeter(mercator(e.latitude, e.longitude)), r: 6, texte: e.commune, rang: 0 }));
    for (let k = 1; k < lieux.length; k++) this.#fleche(lieux[k - 1], lieux[k], trait, 3, 1);
    for (const c of lieux) {
      ctx.beginPath();
      ctx.arc(c.x, c.y, c.r, 0, 2 * Math.PI);
      ctx.fillStyle = trait;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = this.couleurs.fond;
      ctx.stroke();
      vues.set(c.texte, c);
    }
    this.#noms([...vues.values()]);
  }

  #noms(cercles) {
    const etiquettes = cercles.sort((a, b) => a.rang - b.rang).slice(0, 150).map(({ x, y, r, texte }) => {
      const l = this.mesurer(texte), cote = r + l / 2 + 5;
      return { versions: [{ places: [[x + cote, y], [x - cote, y], [x, y + r + 9], [x, y - r - 9],
        [x + cote, y + r + 4], [x + cote, y - r - 4], [x - cote, y + r + 4], [x - cote, y - r - 4]], l, h: 14, texte }] };
    });
    for (const { texte, x, y } of sansCollision(etiquettes, cercles)) this.ecrire(texte, x, y, this.couleurs.texte, this.couleurs.fond);
  }
}
