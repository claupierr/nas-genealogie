// Arbre sablier reçu du serveur : tous les ascendants directs et tous les descendants, liés entre eux.
import { lire } from '../noyau/api.ts';
import type { PersonnesRecues } from './listes.ts';
import { lirePersonnesLiees } from './listes.ts';

interface SablierRecu extends PersonnesRecues { couples: [number, number | null, number[]][]; fratrie: number[] }

/* Renvoie la personne centrale. Chaque personne porte, si elle est sur la lignée, `parents` ([père, mère], null si inconnu) ou `couples`
   ([{ conjoint, enfants }]) ; la personne centrale porte aussi `fratrie`. */
export function lireSablier(recu: SablierRecu) {
  const personnes = lirePersonnesLiees(recu);
  for (const [p, conjoint, enfants] of recu.couples) {
    (personnes[p].couples ??= []).push({ conjoint: personnes[conjoint!] ?? null, enfants: enfants.map((k) => personnes[k]) });
  }
  personnes[0].fratrie = recu.fratrie.map((k) => personnes[k]);
  return personnes[0];
}

export const charger = async (ref: string) => lireSablier(await lire<SablierRecu>(`/api/arbre/${encodeURIComponent(ref)}`));
