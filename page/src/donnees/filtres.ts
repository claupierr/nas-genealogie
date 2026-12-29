// Filtres communs aux écrans : sens de la lignée, branche et période.
import type { PersonneLiee } from '../noyau/modeles.ts';

export interface Periode { de: number | null; a: number | null }
export interface Filtres extends Periode { branche: number | null }

// Lignée d'une personne : ses ascendants, sauf demande contraire.
export const SENS = ['ascendants', 'descendants'];
export const lireSens = (texte: string | null) => (texte === SENS[1] ? SENS[1] : SENS[0]);
// Personnes que comptent les statistiques : la lignée de la personne choisie, ou tout le monde.
export const POPULATIONS = ['lignee', 'base'];
export const lirePopulation = (texte: string | null) => (texte === POPULATIONS[1] ? POPULATIONS[1] : POPULATIONS[0]);
export const ecrireSens = (sens: string) => (sens === SENS[0] ? null : sens);

// Année ou branche ; null pour « tout », ou rien.
export const lireEntier = (texte: string | number | null | undefined) => (/^\d{1,4}$/.test(String(texte ?? '')) ? Number(texte) : null);

export const ecrireAnnee = (annee: number | null) => (annee === null ? 'tout' : String(annee));

// Filtres tels que l'adresse les donne.
export function lireFiltres({ branche, de, a }: Partial<Record<keyof Filtres, string | null>>): Filtres {
  return { branche: lireEntier(branche), de: lireEntier(de), a: lireEntier(a) };
}

// Fait daté d'une personne de cette branche : la période porte sur l'année du fait.
export const faitRetenu = (branche: number, annee: number, f: Filtres) => (f.branche === null || branche === f.branche) && (f.de === null || annee >= f.de) && (f.a === null || annee <= f.a);

// Période : la personne a vécu au moins un an entre les deux bornes. `fin` : son décès, connu ou estimé, ou l'année en cours. Sans aucune date, elle
// n'est retenue que si la période n'a pas de borne.
export function retenue(p: Pick<PersonneLiee, 'branche' | 'naissance' | 'fin'>, f: Filtres) {
  if (f.branche !== null && p.branche !== f.branche) return false;
  if (f.de === null && f.a === null) return true;
  return p.naissance !== null && (f.a === null || p.naissance <= f.a) && (f.de === null || p.fin >= f.de);
}

export const ecrirePeriode = ({ de, a }: Periode) => ({ de: ecrireAnnee(de), a: ecrireAnnee(a) });
