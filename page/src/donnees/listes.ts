// Listes compactes du serveur : les champs une fois, puis une liste de valeurs par ligne.
import type { PersonneLiee } from '../noyau/modeles.ts';

export type Ligne = unknown[];
export interface PersonnesRecues { champs: string[]; personnes: Ligne[]; parents: (number | null)[][] }

export const objet = <T>(champs: string[], valeurs: Ligne) => Object.fromEntries(champs.map((c, k) => [c, valeurs[k]])) as T;

// Personnes d'une lignée, reliées à leurs parents. parents : [enfant, père, mère], des rangs ; chacun reçoit `parents` ([père, mère], null si inconnu).
export function lirePersonnesLiees({ champs, personnes: lignes, parents }: PersonnesRecues) {
  const personnes = lignes.map((ligne) => objet<PersonneLiee>(champs, ligne));
  for (const [enfant, ...siens] of parents) personnes[enfant!].parents = siens.map((k) => personnes[k!] ?? null);
  return personnes;
}
