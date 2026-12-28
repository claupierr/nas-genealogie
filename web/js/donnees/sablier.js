// Arbre sablier reçu du serveur : tous les ascendants directs et tous les descendants, liés entre eux.
import { lire } from '../noyau/api.js';
import { lirePersonnesLiees } from './listes.js';

/* Renvoie la personne centrale. Chaque personne porte, si elle est sur la lignée, `parents` ([père, mère], null si inconnu) ou `couples`
   ([{ conjoint, enfants }]) ; la personne centrale porte aussi `fratrie`. */
export function lireSablier(recu) {
  const personnes = lirePersonnesLiees(recu);
  for (const [p, conjoint, enfants] of recu.couples) {
    (personnes[p].couples ??= []).push({ conjoint: personnes[conjoint] ?? null, enfants: enfants.map((k) => personnes[k]) });
  }
  personnes[0].fratrie = recu.fratrie.map((k) => personnes[k]);
  return personnes[0];
}

export const charger = async (ref) => lireSablier(await lire(`/api/arbre/${encodeURIComponent(ref)}`));
