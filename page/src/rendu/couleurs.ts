// Couleurs d'une lignée (donnees/coloration.ts) à l'écran : couleur CSS de chaque nom, selon le thème et les palettes de la session.
import { couleur, estSombre } from '../noyau/theme.ts';
import { session } from '../noyau/session.ts';
import { RANGS, VARIABLES } from '../donnees/coloration.ts';
import { CATEGORIES, DEGRADES, categorie, degrade, enCss } from '../donnees/palettes.ts';

export const INCONNUE = 'gris';  // traits d'une valeur inconnue ; sa bulle est en creux

export interface Palettes { degrade?: string; palette?: string; sombre?: boolean }
export const CLAIRES: Palettes = { sombre: false };  // arbre : les mêmes couleurs dans les deux modes

export const paletteChoisie = (cle: 'palette' | 'degrade') => String(session[cle] ?? (cle === 'palette' ? CATEGORIES : DEGRADES)[0][0]);
export const variable = () => String(session.coloration ?? VARIABLES[0][0]);

// nom : rendu par donnees/coloration.ts. Les palettes sont celles de la session, et du mode en cours, sauf demande contraire.
export function cssDe(nom: string | null, { degrade: suite = paletteChoisie('degrade'), palette = paletteChoisie('palette'), sombre = estSombre() }: Palettes = {}) {
  const [, rang] = /^rang-(\d+)$/.exec(nom ?? '') ?? [];
  if (rang !== undefined) return enCss(degrade(suite, Number(rang) / RANGS, sombre));
  const rvb = categorie(palette, nom, sombre);
  return rvb ? enCss(rvb) : couleur(INCONNUE);  // plus d'enfants que la palette n'a de couleurs
}
