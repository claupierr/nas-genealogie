// Statistiques sans page : les cartes, leurs vues, leurs phrases et leurs explications. Les listes qu'ouvre un nombre : donnees/decompte.ts.
import type { NomPicto } from '../noyau/pictos.tsx';
import type { Mots, Point, PointParts } from './evolution.ts';
import { ANS_PAR_TRANCHE, ASSEZ, PAS_GLISSANT } from './evolution.ts';

export interface LigneStat { cle: string; libelle: string; precision: string; n: number; tranche?: number; depuis?: [number, string] | null; complement?: string }
export interface MesureRecue {
  connus: number; base: number; differents: number; lignes: LigneStat[]; periodes?: LigneStat[]; anciennete?: LigneStat[]; evolution: (Point & PointParts)[];
}
type Compteur = 'differents' | 'connus' | 'base';
export interface Bloc { mesure: string; titre?: string; forme?: 'evolution' | 'aires' | 'periodes' | 'anciennete'; mots?: Mots }
type Note = string[] | Record<string, string[]>;
export interface VueStat { groupe?: string; nom?: string; phrase: (string | { nombre: Compteur })[]; note?: Note; blocs: Bloc[] }
export interface CarteStat { titre: string; picto: NomPicto; note?: Note; ecritures?: string; option?: boolean; surCarte?: boolean; vues: VueStat[] }

// Une phrase mêle du texte et des nombres à ouvrir : `differents` (toutes les valeurs), `connus` (éléments renseignés), `base` (éléments concernés).
const [DIFFERENTS, CONNUS, BASE] = (['differents', 'connus', 'base'] as const).map((nombre) => ({ nombre }));
const connus = (quoi: string) => [`${quoi} pour `, CONNUS, ' personnes sur ', BASE];
const varies = (quoi: string) => [DIFFERENTS, ` différents, ${quoi} pour `, CONNUS, ' personnes sur ', BASE];
const COMPTES = [CONNUS, ' enfants comptés'], AU_MOINS_UN = ['Au moins un enfant connu pour ', CONNUS, ' couples sur ', BASE];
const recu = (quoi: string) => [CONNUS, ' personnes sur ', BASE, ` ont ${quoi} d’un parent ou d’un grand-parent`];

const evolue = (mesure: string, mots: Mots): Bloc => ({ mesure, forme: 'evolution', mots });
// Règle du serveur : calculs/survie.rs.
const SANS_AGE = 'Âge au décès inconnu : compté comme mort avant 5 ans, sauf preuve du contraire (union, enfant, métier, dates éloignées).';

// vue : { groupe, nom, phrase, note, blocs: [{ mesure, titre, forme }] } ; forme : 'evolution' (un graphe ; mots : voir donnees/evolution.ts), 'aires' (la part de chaque valeur, période par période), 'periodes' (la première valeur de chaque période), 'anciennete' (première apparition), sinon les plus fréquentes.
// note, d'une carte ou d'une vue : ce qu'elle compte, en phrases courtes, ou par population comptée. groupe : les vues se choisissent alors dans deux menus, le groupe puis le nom.
export const CARTES: CarteStat[] = [
  { titre: 'Âge', picto: 'duree', vues: [
    { nom: 'Au décès', phrase: connus('Connu'), note: ['À partir de 5 ans : plus tôt, un décès compte dans « Mortalité avant 5 ans ».'], blocs: [evolue('durees', { unite: 'an', qui: 'personne' })] },
    { nom: 'Au premier mariage', phrase: connus('Connu'), blocs: [evolue('mariages', { unite: 'an', qui: 'personne' })] }] },
  { titre: 'Mortalité avant 5 ans', picto: 'deces', note: { lignee: ['Un ancêtre n’est jamais mort enfant : on compte donc ses frères et sœurs, et les descendants.', SANS_AGE], base: [SANS_AGE] }, vues: [
    { phrase: COMPTES, blocs: [evolue('mortalite', { qui: 'enfant', taux: 'morts avant 5 ans' })] }] },
  { titre: 'Nombre d’enfants', picto: 'personnes', vues: [
    { nom: 'Par couple', phrase: AU_MOINS_UN, note: ['Seuls comptent les enfants présents dans l’arbre.'], blocs: [evolue('enfants', { unite: 'enfant', qui: 'couple' })] },
    { nom: 'Fratrie', phrase: connus('Parents connus'), note: ['Pour chaque personne : elle, ses frères et ses sœurs, demis compris.', 'Une personne morte avant 5 ans compte dans la fratrie des autres, mais n’a pas la sienne.'],
      blocs: [evolue('freres', { unite: 'enfant', qui: 'personne' })] },
    { nom: 'Fratrie > 5 ans', phrase: connus('Parents connus'), note: ['Ceux de la fratrie qui ont dépassé 5 ans, la personne comprise.', SANS_AGE], blocs: [evolue('survivants', { unite: 'enfant', qui: 'personne' })] }] },
  { titre: 'Domaines d’activité', picto: 'metier', note: ['Chacun compte une fois, pour sa première profession connue, à son année de naissance.'], vues: [
    { phrase: connus('Profession connue'), blocs: [{ mesure: 'activites', forme: 'aires', mots: { qui: 'personne' } }] }] },
  { titre: 'Professions', picto: 'metier', ecritures: 'metiers', note: ['Une personne qui a exercé plusieurs métiers compte dans chacun.'], vues: [
    { nom: 'Les plus fréquentes', phrase: varies('connus'), blocs: [{ mesure: 'metiers' }] },
    { nom: 'Par domaine', phrase: connus('Profession connue'), blocs: [{ mesure: 'domaines' }] },
    { nom: 'Par période', phrase: varies('connus'), blocs: [{ mesure: 'metiers', forme: 'periodes' }] },
    { nom: 'En famille', phrase: recu('le métier'), blocs: [{ mesure: 'metiers_repris' }] }] },
  { titre: 'Lieux de naissance et de décès', picto: 'carte', surCarte: true, vues: [
    { groupe: 'Lieu de naissance', nom: 'Communes', phrase: varies('connus'), blocs: [{ mesure: 'communes_naissance' }] },
    { groupe: 'Lieu de naissance', nom: 'Départements', phrase: varies('connus'), blocs: [{ mesure: 'departements_naissance' }] },
    { groupe: 'Lieu de naissance', nom: 'Par période', phrase: varies('connus'), blocs: [{ mesure: 'communes_naissance', forme: 'periodes' }] },
    { groupe: 'Lieu de décès', nom: 'Communes', phrase: varies('connus'), blocs: [{ mesure: 'communes_deces' }] },
    { groupe: 'Lieu de décès', nom: 'Départements', phrase: varies('connus'), blocs: [{ mesure: 'departements_deces' }] },
    { groupe: 'Lieu de décès', nom: 'Par période', phrase: varies('connus'), blocs: [{ mesure: 'communes_deces', forme: 'periodes' }] },
    { groupe: 'Lieu de décès', nom: 'Distance', phrase: connus('Distance entre naissance et décès connue'), blocs: [{ mesure: 'distances' }] }] },
  { titre: 'Prénoms', picto: 'prenom', ecritures: 'prenoms', option: true, vues: [
    { nom: 'Les plus portés', phrase: varies('connus'), blocs: [{ mesure: 'prenoms' }] },
    { nom: 'Par période', phrase: varies('connus'), blocs: [{ mesure: 'prenoms', forme: 'periodes' }] },
    { nom: 'Transmis', phrase: recu('le prénom'), blocs: [{ mesure: 'transmis_de', titre: 'Reçu' }, { mesure: 'transmis', titre: 'Les plus transmis' }] }] },
  { titre: 'Noms de famille', picto: 'nom', ecritures: 'noms', vues: [
    { nom: 'Les plus fréquents', phrase: varies('connus'), blocs: [{ mesure: 'noms' }] },
    { nom: 'Les plus anciens', phrase: varies('connus'), blocs: [{ mesure: 'noms', forme: 'anciennete' }] },
    { nom: 'Par période', phrase: varies('connus'), blocs: [{ mesure: 'noms', forme: 'periodes' }] }] },
];

// Ce qui explique une vue : les signes de son graphe (dessinés dans css/app.css), puis des phrases.
export interface Explication { reperes: [signe: 'trait' | 'etendue' | 'tirets' | 'voile', texte: string][]; lignes: string[] }
export function expliquer(carte: CarteStat, vue: VueStat, population: string): Explication {
  const graphe = vue.blocs.find((b) => b.mots), note = vue.note ?? carte.note ?? [], notes = Array.isArray(note) ? note : note[population];
  if (!graphe) return { reperes: [], lignes: notes };
  const { taux, qui } = graphe.mots!, peu = `Moins de ${ASSEZ} ${qui}s`;
  const reperes: Explication['reperes'] = graphe.forme === 'aires' ? [['voile', peu]] : taux ? [['trait', `Enfants ${taux}, en %`], ['tirets', peu]]
    : [['trait', 'Médiane : la moitié au-dessus, la moitié en dessous'], ['etendue', 'Les 70 % du milieu'], ['tirets', peu]];
  return { reperes, lignes: [`Calculé sur ${ANS_PAR_TRANCHE} ans, de ${PAS_GLISSANT} ans en ${PAS_GLISSANT} ans.`, ...notes] };
}

// Réglages de la carte qui a `option`, celle des prénoms : tous, et pas seulement le premier ; d'un seul sexe. « Tous les prénoms » a ses propres mesures.
export interface Options { tous: boolean; sexe: string | null }
const AVEC_TOUS = new Set(['prenoms', 'transmis', 'transmis_de']);
export const mesureDe = (nom: string, tousPrenoms: boolean) => (tousPrenoms && AVEC_TOUS.has(nom) ? `${nom}_tous` : nom);

// Toutes les mesures d'une carte, quelle que soit la vue : en changer n'attend pas le serveur.
export const mesuresDe = (carte: CarteStat, tousPrenoms: boolean) => [...new Set(carte.vues.flatMap((v) => v.blocs.map((b) => mesureDe(b.mesure, tousPrenoms))))];

// Vue de ce groupe, au même regroupement si elle existe.
export const vueDuGroupe = (vues: VueStat[], groupe: string | undefined, nom?: string) => vues.find((v) => v.groupe === groupe && v.nom === nom) ?? vues.find((v) => v.groupe === groupe)!;

// Deux communes de même nom ne se distinguent que par leur département.
export function distinguer(lignes: LigneStat[]) {
  const vus = Map.groupBy(lignes, (l) => l.libelle);
  return lignes.map((l) => ({ ...l, complement: vus.get(l.libelle)!.length > 1 ? l.precision : '' }));
}
