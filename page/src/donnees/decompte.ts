// Listes des statistiques sans page : ce qu'ouvre un nombre, gardé dans un seul paramètre de l'adresse, ses titres, et les colonnes de son histogramme.
import { enTitre } from '../noyau/format.ts';
import { ANS_PAR_TRANCHE } from './evolution.ts';

export type Criteres = Record<string, string | number | null | undefined>;

// criteres : { mesure, cle, tranche, commune, ensemble, sexe } pour des personnes ; { sens, sans_filtre } : une moitié de la lignée, hors des filtres ; { valeurs: mesure, tri, sexe } pour des valeurs.
export const ecrireListe = (criteres: Criteres) => new URLSearchParams(Object.entries(criteres).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([c, v]) => [c, String(v)])).toString();
export const lireListe = (texte: string | null): Record<string, string> | null => (texte ? Object.fromEntries(new URLSearchParams(texte)) : null);

const NATURES: Record<string, [string, string]> = { prenoms: ['Prénom', 'Prénom connu'], transmis: ['Prénom reçu', 'Prénom reçu d’un parent ou d’un grand-parent'], transmis_de: ['Prénom reçu', 'Prénom reçu'],
  noms: ['Nom de famille', 'Nom connu'], metiers: ['Profession', 'Profession connue'], domaines: ['Professions', 'Profession connue'], activites: ['Domaine d’activité', 'Profession connue'],
  metiers_repris: ['Métier repris', 'Métier repris d’un parent ou d’un grand-parent'], communes_naissance: ['Lieu de naissance', 'Lieu de naissance connu'],
  departements_naissance: ['Lieu de naissance', 'Lieu de naissance connu'], communes_deces: ['Lieu de décès', 'Lieu de décès connu'],
  departements_deces: ['Lieu de décès', 'Lieu de décès connu'], distances: ['Lieu de décès', 'Distance entre naissance et décès connue'], durees: ['Âge au décès', 'Âge au décès connu'],
  mortalite: ['Mortalité avant 5 ans', 'Enfants comptés'],
  mariages: ['Âge au premier mariage', 'Âge au premier mariage connu'], enfants: ['Enfants par couple', 'Couples avec au moins un enfant connu'], freres: ['Fratrie', 'Parents connus'], survivants: ['Fratrie > 5 ans', 'Parents connus'] };
const ENSEMBLES: Record<string, string> = { durees: 'Personnes décédées, sauf avant 5 ans', mortalite: 'Tous les enfants', enfants: 'Tous les couples', freres: 'Personnes, sauf mortes avant 5 ans', survivants: 'Personnes, sauf mortes avant 5 ans', mariages: 'Personnes en couple', metiers_repris: 'Profession connue, ainsi que celle d’un parent ou d’un grand-parent' };
const nature = (mesure: string) => mesure.replace(/_tous$/, '');

// { titre, sousTitre } d'une liste de personnes ; libelle : celui de la valeur, donné par le serveur.
export function titreListe({ mesure, cle, ensemble, sexe, sens }: Record<string, string>, libelle: string) {
  const m = nature(mesure), qui = ({ F: 'femmes', M: 'hommes' } as Record<string, string>)[sexe] ?? '';
  if (sens) return { titre: sens === 'ascendants' ? 'Ascendants' : 'Descendants', sousTitre: '' };
  if (ensemble) return { titre: ENSEMBLES[m] ?? (/deces|distances/.test(m) ? 'Personnes décédées' : /transmis/.test(m) ? 'Parent ou grand-parent connu' : 'Toutes les personnes'), sousTitre: qui };
  return cle === undefined ? { titre: NATURES[m][1], sousTitre: qui } : { titre: enTitre(libelle), sousTitre: [NATURES[m][0], qui].filter(Boolean).join(', ') };
}

// Ce que suivent les périodes d'une mesure.
const ANNEES: Record<string, string> = { mariages: 'du mariage', enfants: 'de l’union, à défaut du premier enfant' };
export const titrePeriodes = (mesure: string) => `Par année ${ANNEES[mesure] ?? (/deces|distances|durees/.test(mesure) ? 'de décès' : 'de naissance')}`;

export const titreValeurs = (mesure: string) => (({ prenoms: 'Tous les prénoms', transmis: 'Prénoms transmis', noms: 'Tous les noms', metiers: 'Toutes les professions', metiers_repris: 'Métiers repris' } as Record<string, string>)[nature(mesure)]
  ?? (/communes/.test(mesure) ? 'Toutes les communes' : 'Tous les départements'));

// Colonnes de l'histogramme, périodes vides comprises. evolution : [[tranche, nombre], …], dans l'ordre.
export function colonnes(evolution: [number, number][]) {
  const connues = new Map(evolution), suite: { tranche: number; n: number }[] = [];
  if (evolution.length) for (let t = evolution[0][0]; t <= evolution.at(-1)![0]; t += ANS_PAR_TRANCHE) suite.push({ tranche: t, n: connues.get(t) ?? 0 });
  return suite;
}
