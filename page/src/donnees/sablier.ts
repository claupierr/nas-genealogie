// Arbre sablier reçu du serveur : tous les ascendants directs et tous les descendants, liés entre eux.
import { lire } from '../noyau/api.ts';
import type { Noeud, PersonneLiee } from '../noyau/modeles.ts';
import type { PersonnesRecues } from './listes.ts';
import { lirePersonnesLiees } from './listes.ts';

interface SablierRecu extends PersonnesRecues { portees: number[]; couples: [number, number | null, number[]][]; fratrie: number[]; cousins?: { nombres: number[]; fratries: [number, number, number, BrancheRecue[]][] } }
type BrancheRecue = [number, BrancheRecue[]];

/* Renvoie la personne centrale. Chaque personne porte, si elle est sur la lignée, `parents` ([père, mère], null si inconnu) ou `couples`
   ([{ conjoint, enfants }]) ; la personne centrale porte aussi `fratrie` et `cousins`. */
export function lireSablier(recu: SablierRecu) {
  const personnes = lirePersonnesLiees(recu);
  for (const [k, [enfant]] of recu.parents.entries()) personnes[enfant!].portee = recu.portees[k];
  for (const [p, conjoint, enfants] of recu.couples) {
    (personnes[p].couples ??= []).push({ conjoint: personnes[conjoint!] ?? null, enfants: enfants.map((k) => personnes[k]), nombre: enfants.length });
  }
  personnes[0].fratrie = recu.fratrie.map((k) => personnes[k]);
  const noeud = ([k, enfants]: BrancheRecue): Noeud => ({ personne: personnes[k], enfants: enfants.map(noeud) });
  const { nombres, fratries } = recu.cousins ?? { nombres: [], fratries: [] };
  personnes[0].cousins = { nombres, fratries: fratries.map(([p, generation, communs, membres]) => ({ ascendant: personnes[p], generation, communs, membres: membres.map(noeud) })) };
  return personnes[0];
}

// cousins : jusqu'à quel degré les joindre ; sans lui, seulement leurs nombres.
export const charger = async (ref: string, cousins: string | null = null): Promise<PersonneLiee> => lireSablier(await lire<SablierRecu>(`/api/arbre/${encodeURIComponent(ref)}${cousins ? `?cousins=${cousins}` : ''}`));
