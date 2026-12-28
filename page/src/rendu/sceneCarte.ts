// Carte des migrations à l'écran : fond, dessin par-dessus, cadrage, appuis sur les cercles.
import type { Position } from '../donnees/migrations.ts';
import { essentiel } from '../donnees/migrations.ts';
import type { Groupe } from '../donnees/migrations.ts';
import { TELEPHONE } from '../noyau/adresse.ts';
import { calme } from '../noyau/mouvement.ts';
import { DOIGT, cercleSous } from '../noyau/repere.ts';
import { creerFond } from './fond.ts';
import type { EtatMigrations } from './migrations.ts';
import { DessinMigrations } from './migrations.ts';

export class SceneCarte {
  #fond: ReturnType<typeof creerFond>;
  #dessin: DessinMigrations;
  #guet: ResizeObserver;

  // surGroupe(groupe) : cercle touché
  constructor(cadre: HTMLElement, conteneur: HTMLElement, canvas: HTMLCanvasElement, surGroupe: (groupe: Groupe) => void) {
    this.#fond = creerFond(conteneur);
    const { carte } = this.#fond, dessin = this.#dessin = new DessinMigrations(canvas, carte);
    this.#guet = new ResizeObserver(() => dessin.dimensionner());
    this.#guet.observe(cadre);
    dessin.dimensionner();
    const sous = (point: { x: number; y: number }) => cercleSous(dessin.cercles, point.x, point.y, DOIGT);
    carte.on('mousemove', (e) => { carte.getCanvas().style.cursor = sous(e.point) ? 'pointer' : ''; });
    carte.on('click', (e) => { const c = sous(e.point); if (c) surGroupe(c.groupe); });
  }

  detruire() {
    this.#guet.disconnect();
    this.#dessin.detruire();
    this.#fond.fermer();
  }

  montrer(etat: EtatMigrations) { this.#dessin.montrer(etat); }

  // part : lieux isolés que l'on accepte de laisser hors de la vue, de chaque côté
  cadrer(points: Position[], part?: number) {
    if (!points.length) return;
    this.#fond.carte.fitBounds(essentiel(points, part), { padding: { top: 70, right: TELEPHONE.matches ? 40 : 90, bottom: 50, left: TELEPHONE.matches ? 40 : 110 }, maxZoom: 9, duration: calme.matches ? 0 : 500 });
  }
}
