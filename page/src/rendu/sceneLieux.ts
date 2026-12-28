// Carte de l'écran Lieux : fond avec les noms de villes, repères du lieu choisi, position que l'on pose au doigt.
import { Marker } from 'maplibre-gl';
import { creer } from '../noyau/dom.ts';
import { creerFond } from './fond.ts';

export type Point = [latitude: number, longitude: number];
export type Repere = [point: Point, texte: string, teinte: string];

export class SceneLieux {
  #fond: ReturnType<typeof creerFond>;
  #reperes: Marker[] = [];

  constructor(conteneur: HTMLElement, surPoint: (point: Point) => void) {
    this.#fond = creerFond(conteneur, { villes: true });
    this.#fond.carte.on('click', (e) => surPoint([e.lngLat.lat, e.lngLat.lng]));
  }

  detruire() { this.#fond.fermer(); }

  montrer(reperes: Repere[]) {
    for (const r of this.#reperes) r.remove();
    this.#reperes = reperes.map(([point, texte, teinte]) => (
      new Marker({ element: creer('div', { className: 'repere', dataset: { teinte }, textContent: texte }) }).setLngLat([point[1], point[0]]).addTo(this.#fond.carte)));
  }

  // Au milieu de la partie visible, au-dessus du panneau de correction, haut de `bas` pixels.
  viser(point: Point, zoom: number, bas: number) {
    this.#fond.carte.jumpTo({ center: [point[1], point[0]], zoom, padding: { top: 0, right: 0, left: 0, bottom: bas } });
  }
}
