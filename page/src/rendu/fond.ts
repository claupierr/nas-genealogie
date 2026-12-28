// Fond de carte : MapLibre et tuiles servies par l'application, aux couleurs du thème. Aucune requête extérieure.
import { AttributionControl, Map as Carte, addProtocol, setWorkerUrl } from 'maplibre-gl';
import type { LayerSpecification, StyleSpecification } from 'maplibre-gl';
import travailleur from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { Protocol } from 'pmtiles';
import { couleur, suivreTheme } from '../noyau/theme.ts';

let quittee = false;
addEventListener('beforeunload', () => { quittee = true; });
addEventListener('pageshow', () => { quittee = false; });

setWorkerUrl(new URL(travailleur, location.origin).href);  // un fichier servi par l'application : la politique de sécurité refuse tout autre
addProtocol('pmtiles', new Protocol().tile);
const SOURCES = 'Natural Earth · <a href="https://www.geonames.org" target="_blank" rel="noopener noreferrer">GeoNames</a> (CC BY 4.0) · MapLibre';

function style(villes: boolean): StyleSpecification {
  const [mer, terre, cote, texte] = ['mer', 'terre', 'cote', 'texte-2'].map(couleur);
  const couche = (id: string, type: string, source: string, paint: object, reste: object = {}) => ({ id, type, source: 'fond', 'source-layer': source, paint, ...reste }) as LayerSpecification;
  const noms = { 'text-color': texte, 'text-halo-color': terre, 'text-halo-width': 1.2 };
  return {
    version: 8,
    glyphs: new URL('/fond/glyphes/{fontstack}/{range}.pbf', location.origin).href.replaceAll('%7B', '{').replaceAll('%7D', '}'),
    sources: { fond: { type: 'vector', url: `pmtiles://${new URL('/fond/monde.pmtiles', location.origin).href}`, attribution: SOURCES } },
    layers: [
      { id: 'mer', type: 'background', paint: { 'background-color': mer } },
      couche('terres', 'fill', 'pays', { 'fill-color': terre }),
      couche('lacs', 'fill', 'lacs', { 'fill-color': mer }),
      couche('regions', 'line', 'regions', { 'line-color': cote, 'line-width': 0.4 }, { minzoom: 5 }),
      couche('frontieres', 'line', 'pays', { 'line-color': cote, 'line-width': 1 }),
      ...(villes ? [
        couche('points-villes', 'circle', 'villes', { 'circle-color': texte, 'circle-radius': 1.8 }, { minzoom: 4 }),
        couche('noms-villes', 'symbol', 'villes', noms, { minzoom: 4, layout: { 'text-field': ['get', 'nom'], 'text-font': ['Noto Sans Regular'],
          'text-size': 11, 'text-anchor': 'top', 'text-offset': [0, 0.4], 'symbol-sort-key': ['-', 0, ['get', 'pop']] } }),
      ] : [
        couche('noms-pays', 'symbol', 'etiquettes_pays', noms, { maxzoom: 5, layout: { 'text-field': ['get', 'nom'], 'text-font': ['Noto Sans Medium'],
          'text-size': 12, 'text-max-width': 8, 'symbol-sort-key': ['get', 'rang'] } }),
      ]),
    ],
  };
}

// villes : avec les noms de villes, pour se repérer en plaçant un lieu. `fermer()` : l'écran est quitté.
export function creerFond(conteneur: HTMLElement, { villes = false } = {}) {
  let ferme = false;
  const carte = new Carte({ container: conteneur, style: style(villes), center: [2.5, 46.6], zoom: 4.6, minZoom: 1, maxZoom: 12, attributionControl: false,
    dragRotate: false, pitchWithRotate: false, touchPitch: false, renderWorldCopies: false });
  carte.touchZoomRotate.disableRotation();
  carte.keyboard.disableRotation();
  carte.addControl(new AttributionControl({ compact: true }), 'bottom-left');
  carte.once('load', () => conteneur.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show'));
  const oublierTheme = suivreTheme(() => carte.setStyle(style(villes)));
  carte.on('error', ({ error }) => { if (!quittee && !ferme) console.error(error); });  // quitter l'écran interrompt les tuiles en route : ce n'est pas une panne
  const fermer = () => {
    ferme = true;
    oublierTheme();
    carte.remove();
  };
  return { carte, fermer };
}
