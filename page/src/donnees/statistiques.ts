// Statistiques sans page : cartes et leurs vues, phrases, listes qu'ouvre un nombre.
import { enTitre } from '../noyau/format.ts';
import type { NomPicto } from '../noyau/pictos.tsx';
import type { Mots, Point, PointParts } from './evolution.ts';
import { ANS_PAR_TRANCHE, ASSEZ, PAS_GLISSANT } from './evolution.ts';

export interface LigneStat { cle: string; libelle: string; precision: string; n: number; tranche?: number; depuis?: [number, string] | null; complement?: string }
interface Section { sexe: string | null; lignes: LigneStat[]; periodes?: LigneStat[]; anciennete?: LigneStat[] }
export interface MesureRecue {
  connus: number; base: number; differents: number; sections: Section[]; moities?: { F?: number; M?: number; tous?: number }; evolution: (Point & PointParts)[];
}
type Compteur = 'differents' | 'connus' | 'base';
export interface Bloc { mesure: string; titre?: string; forme?: 'evolution' | 'aires' | 'periodes' | 'anciennete'; mots?: Mots }
export interface VueStat { nom?: string; phrase: (string | { nombre: Compteur })[]; moitie?: { tous: string; suite: string }; blocs: Bloc[] }
export interface CarteStat { titre: string; picto: NomPicto; note?: string[] | Record<string, string[]>; ecritures?: string; option?: boolean; surCarte?: boolean; vues: VueStat[] }
export type Criteres = Record<string, string | number | null | undefined>;

export const periode = (tranche: number, cetteAnnee = new Date().getFullYear()) => (tranche + ANS_PAR_TRANCHE > cetteAnnee ? `depuis ${tranche}` : `${tranche} – ${tranche + ANS_PAR_TRANCHE - 1}`);

// Une phrase mêle du texte et des nombres à ouvrir : `differents` (toutes les valeurs), `connus` (éléments renseignés), `base` (éléments concernés).
const [DIFFERENTS, CONNUS, BASE] = (['differents', 'connus', 'base'] as const).map((nombre) => ({ nombre }));
const connus = (quoi: string) => [`${quoi} pour `, CONNUS, ' personnes sur ', BASE];
const varies = (quoi: string) => [DIFFERENTS, ` différents, ${quoi} pour `, CONNUS, ' personnes sur ', BASE];
const COMPTES = [CONNUS, ' enfants comptés'], AU_MOINS_UN = ['Au moins un enfant connu pour ', CONNUS, ' couples sur ', BASE];
const recu = (quoi: string) => [CONNUS, ' personnes sur ', BASE, ` ont ${quoi} d’un parent ou d’un grand-parent`];

const evolue = (mesure: string, mots: Mots): Bloc => ({ mesure, forme: 'evolution', mots });
// Règle du serveur : calculs/survie.rs.
const SANS_AGE = 'Âge au décès inconnu : compté comme mort avant 5 ans, sauf preuve du contraire (union, enfant, métier, dates éloignées).';

// vue : { nom, phrase, blocs: [{ mesure, titre, forme }] } ; forme : 'evolution' (un graphe ; mots : voir donnees/evolution.ts), 'aires' (la part de chaque valeur, période par période), 'periodes' (la première valeur de chaque période), 'anciennete' (première apparition), sinon les plus fréquentes.
// note : ce que la carte compte, en phrases courtes, ou par population comptée.
export const CARTES: CarteStat[] = [
  { titre: 'Âge au décès', picto: 'duree', note: ['À partir de 5 ans : plus tôt, un décès compte dans « Mortalité avant 5 ans ».'], vues: [
    { nom: 'Évolution', phrase: connus('Connu'), blocs: [evolue('durees', { unite: 'an', qui: 'personne' })] },
    { nom: 'Répartition', phrase: connus('Connu'), moitie: { tous: 'ont vécu', suite: 'ans' }, blocs: [{ mesure: 'durees' }] }] },
  { titre: 'Mortalité avant 5 ans', picto: 'deces', note: { lignee: ['Un ancêtre n’est jamais mort enfant : on compte donc ses frères et sœurs, et les descendants.', SANS_AGE], base: [SANS_AGE] }, vues: [
    { nom: 'Évolution', phrase: COMPTES, blocs: [evolue('mortalite', { qui: 'enfant', taux: 'morts avant 5 ans' })] },
    { nom: 'Répartition', phrase: COMPTES, blocs: [{ mesure: 'mortalite' }] }] },
  { titre: 'Âge au premier mariage', picto: 'mariage', vues: [
    { nom: 'Évolution', phrase: connus('Connu'), blocs: [evolue('mariages', { unite: 'an', qui: 'personne' })] },
    { nom: 'Répartition', phrase: connus('Connu'), moitie: { tous: 'avaient', suite: 'ans' }, blocs: [{ mesure: 'mariages' }] }] },
  { titre: 'Enfants par couple', picto: 'personnes', note: ['Seuls comptent les enfants présents dans l’arbre.'], vues: [
    { nom: 'Évolution', phrase: AU_MOINS_UN, blocs: [evolue('enfants', { unite: 'enfant', qui: 'couple' })] },
    { nom: 'Répartition', phrase: AU_MOINS_UN, blocs: [{ mesure: 'enfants' }] }] },
  { titre: 'Fratrie', picto: 'personnes', note: ['Pour chaque personne : elle, ses frères et ses sœurs, demis compris.', 'Une personne morte avant 5 ans compte dans la fratrie des autres, mais n’a pas la sienne.'], vues: [
    { nom: 'Évolution', phrase: connus('Parents connus'), blocs: [evolue('freres', { unite: 'enfant', qui: 'personne' })] },
    { nom: 'Répartition', phrase: connus('Parents connus'), blocs: [{ mesure: 'freres' }] }] },
  { titre: 'Fratrie > 5 ans', picto: 'personnes', note: ['Ceux de la fratrie qui ont dépassé 5 ans, la personne comprise.', SANS_AGE], vues: [
    { nom: 'Évolution', phrase: connus('Parents connus'), blocs: [evolue('survivants', { unite: 'enfant', qui: 'personne' })] },
    { nom: 'Répartition', phrase: connus('Parents connus'), blocs: [{ mesure: 'survivants' }] }] },
  { titre: 'Domaines d’activité', picto: 'metier', note: ['Chacun compte une fois, pour sa première profession connue, à son année de naissance.'], vues: [
    { phrase: connus('Profession connue'), blocs: [{ mesure: 'activites', forme: 'aires', mots: { qui: 'personne' } }] }] },
  { titre: 'Prénoms', picto: 'prenom', ecritures: 'prenoms', option: true, vues: [
    { nom: 'Les plus portés', phrase: varies('connus'), blocs: [{ mesure: 'prenoms' }] },
    { nom: 'Par période', phrase: varies('connus'), blocs: [{ mesure: 'prenoms', forme: 'periodes' }] },
    { nom: 'Transmis', phrase: recu('le prénom'), blocs: [{ mesure: 'transmis_de', titre: 'Reçu' }, { mesure: 'transmis', titre: 'Les plus transmis' }] }] },
  { titre: 'Noms de famille', picto: 'nom', ecritures: 'noms', vues: [
    { nom: 'Les plus fréquents', phrase: varies('connus'), blocs: [{ mesure: 'noms' }] },
    { nom: 'Les plus anciens', phrase: varies('connus'), blocs: [{ mesure: 'noms', forme: 'anciennete' }] },
    { nom: 'Par période', phrase: varies('connus'), blocs: [{ mesure: 'noms', forme: 'periodes' }] }] },
  { titre: 'Professions', picto: 'metier', ecritures: 'metiers', note: ['Une personne qui a exercé plusieurs métiers compte dans chacun.'], vues: [
    { nom: 'Les plus fréquentes', phrase: varies('connus'), blocs: [{ mesure: 'metiers' }] },
    { nom: 'Par domaine', phrase: connus('Profession connue'), blocs: [{ mesure: 'domaines' }] },
    { nom: 'Par période', phrase: varies('connus'), blocs: [{ mesure: 'metiers', forme: 'periodes' }] },
    { nom: 'En famille', phrase: recu('le métier'), blocs: [{ mesure: 'metiers_repris' }] }] },
  { titre: 'Lieux de décès', picto: 'deces', surCarte: true, vues: [
    { nom: 'Communes', phrase: varies('connus'), blocs: [{ mesure: 'communes_deces' }] },
    { nom: 'Départements', phrase: varies('connus'), blocs: [{ mesure: 'departements_deces' }] },
    { nom: 'Par période', phrase: varies('connus'), blocs: [{ mesure: 'communes_deces', forme: 'periodes' }] },
    { nom: 'Distance', phrase: connus('Distance entre naissance et décès connue'), blocs: [{ mesure: 'distances' }] }] },
];

// Ce qui explique une carte : les signes de son graphe (dessinés dans css/app.css), puis des phrases. Le même dans toutes ses vues.
export interface Explication { reperes: [signe: 'trait' | 'etendue' | 'tirets' | 'voile', texte: string][]; lignes: string[] }
export function expliquer({ note = [], vues }: CarteStat, population: string): Explication {
  const graphe = vues.flatMap((v) => v.blocs).find((b) => b.mots), notes = Array.isArray(note) ? note : note[population];
  if (!graphe) return { reperes: [], lignes: notes };
  const { taux, qui } = graphe.mots!, peu = `Moins de ${ASSEZ} ${qui}s`;
  const reperes: Explication['reperes'] = graphe.forme === 'aires' ? [['voile', peu]] : taux ? [['trait', `Enfants ${taux}, en %`], ['tirets', peu]]
    : [['trait', 'Médiane : la moitié au-dessus, la moitié en dessous'], ['etendue', 'Les 70 % du milieu'], ['tirets', peu]];
  return { reperes, lignes: [`Calculé sur ${ANS_PAR_TRANCHE} ans, de ${PAS_GLISSANT} ans en ${PAS_GLISSANT} ans.`, ...notes] };
}

// L'option « Tous les prénoms » a ses propres mesures.
const AVEC_TOUS = new Set(['prenoms', 'transmis', 'transmis_de']);
export const mesureDe = (nom: string, tousPrenoms: boolean) => (tousPrenoms && AVEC_TOUS.has(nom) ? `${nom}_tous` : nom);

// « La moitié des femmes avaient au moins 24 ans, la moitié des hommes au moins 26 ans. »
export function phraseMoitie({ F, M, tous }: { F?: number; M?: number; tous?: number }, { tous: verbe, suite }: { tous: string; suite: string }) {
  if (F !== undefined && M !== undefined) return `La moitié des femmes ${verbe} au moins ${F} ${suite}, la moitié des hommes au moins ${M} ${suite}.`;
  return tous === undefined ? '' : `La moitié ${verbe} au moins ${tous} ${suite}.`;
}

// Deux communes de même nom ne se distinguent que par leur département.
export function distinguer(lignes: LigneStat[]) {
  const vus = Map.groupBy(lignes, (l) => l.libelle);
  return lignes.map((l) => ({ ...l, complement: vus.get(l.libelle)!.length > 1 ? l.precision : '' }));
}

// Colonnes de l'histogramme, périodes vides comprises. evolution : [[tranche, nombre], …], dans l'ordre.
export function colonnes(evolution: [number, number][]) {
  const connues = new Map(evolution), suite: { tranche: number; n: number }[] = [];
  if (evolution.length) for (let t = evolution[0][0]; t <= evolution.at(-1)![0]; t += ANS_PAR_TRANCHE) suite.push({ tranche: t, n: connues.get(t) ?? 0 });
  return suite;
}

// --- Liste ouverte, gardée dans un seul paramètre de l'adresse ---

// criteres : { mesure, cle, tranche, commune, ensemble, sexe } pour des personnes ; { sens, sans_filtre } : une moitié de la lignée, hors des filtres ; { valeurs: mesure, tri, sexe } pour des valeurs.
export const ecrireListe = (criteres: Criteres) => new URLSearchParams(Object.entries(criteres).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([c, v]) => [c, String(v)])).toString();
export const lireListe = (texte: string | null): Record<string, string> | null => (texte ? Object.fromEntries(new URLSearchParams(texte)) : null);

const NATURES: Record<string, [string, string]> = { prenoms: ['Prénom', 'Prénom connu'], transmis: ['Prénom reçu', 'Prénom reçu d’un parent ou d’un grand-parent'], transmis_de: ['Prénom reçu', 'Prénom reçu'],
  noms: ['Nom de famille', 'Nom connu'], metiers: ['Profession', 'Profession connue'], domaines: ['Professions', 'Profession connue'], activites: ['Domaine d’activité', 'Profession connue'],
  metiers_repris: ['Métier repris', 'Métier repris d’un parent ou d’un grand-parent'], communes_naissance: ['Lieu de naissance', 'Lieu de naissance connu'],
  communes_deces: ['Lieu de décès', 'Lieu de décès connu'],
  departements_deces: ['Lieu de décès', 'Lieu de décès connu'], distances: ['Lieu de décès', 'Distance entre naissance et décès connue'], durees: ['Âge au décès', 'Âge au décès connu'],
  mortalite: ['Mortalité avant 5 ans', 'Enfants comptés'],
  mariages: ['Âge au premier mariage', 'Âge au premier mariage connu'], enfants: ['Enfants par couple', 'Couples avec au moins un enfant connu'], freres: ['Fratrie', 'Parents connus'], survivants: ['Fratrie > 5 ans', 'Parents connus'] };
const ENSEMBLES: Record<string, string> = { durees: 'Personnes décédées, sauf avant 5 ans', mortalite: 'Tous les enfants', enfants: 'Tous les couples', freres: 'Personnes, sauf mortes avant 5 ans', survivants: 'Personnes, sauf mortes avant 5 ans', mariages: 'Personnes en couple', metiers_repris: 'Profession connue, ainsi que celle d’un parent ou d’un grand-parent' };
const nature = (mesure: string) => mesure.replace(/_tous$/, '');

// { titre, sousTitre } d'une liste de personnes ; libelle : celui de la valeur, donné par le serveur.
export function titreListe({ mesure, cle, ensemble, sexe, sens }: Record<string, string>, libelle: string) {
  const m = nature(mesure), qui = ({ F: ', femmes', M: ', hommes' } as Record<string, string>)[sexe] ?? '';
  if (sens) return { titre: sens === 'ascendants' ? 'Ascendants' : 'Descendants', sousTitre: '' };
  if (ensemble) return { titre: ENSEMBLES[m] ?? (/deces|distances/.test(m) ? 'Personnes décédées' : /transmis/.test(m) ? 'Parent ou grand-parent connu' : 'Toutes les personnes'), sousTitre: '' };
  return cle === undefined ? { titre: NATURES[m][1], sousTitre: '' } : { titre: enTitre(libelle), sousTitre: `${NATURES[m][0]}${qui}` };
}

// Ce que suivent les périodes d'une mesure.
const ANNEES: Record<string, string> = { mariages: 'du mariage', enfants: 'de l’union, à défaut du premier enfant' };
export const titrePeriodes = (mesure: string) => `Par année ${ANNEES[mesure] ?? (/deces|distances|durees/.test(mesure) ? 'de décès' : 'de naissance')}`;

export const titreValeurs = (mesure: string) => (({ prenoms: 'Tous les prénoms', transmis: 'Prénoms transmis', noms: 'Tous les noms', metiers: 'Toutes les professions', metiers_repris: 'Métiers repris' } as Record<string, string>)[nature(mesure)]
  ?? (/communes/.test(mesure) ? 'Toutes les communes' : 'Tous les départements'));
