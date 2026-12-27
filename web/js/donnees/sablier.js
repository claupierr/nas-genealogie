// Arbre sablier reçu du serveur : tous les ascendants directs et tous les descendants, liés entre eux.
import { lire } from '../noyau/api.js';

/* Renvoie la personne centrale. Chaque personne porte, si elle est sur la lignée, `parents` ([père, mère], null si inconnu) ou `couples`
   ([{ conjoint, enfants }]) ; la personne centrale porte aussi `fratrie`. */
export function lireSablier({ champs, personnes: lignes, parents, couples, fratrie }) {
  const personnes = lignes.map((ligne) => Object.fromEntries(champs.map((c, k) => [c, ligne[k]])));
  for (const [enfant, ...siens] of parents) personnes[enfant].parents = siens.map((k) => personnes[k] ?? null);
  for (const [p, conjoint, enfants] of couples) {
    (personnes[p].couples ??= []).push({ conjoint: personnes[conjoint] ?? null, enfants: enfants.map((k) => personnes[k]) });
  }
  personnes[0].fratrie = fratrie.map((k) => personnes[k]);
  return personnes[0];
}

export const charger = async (ref) => lireSablier(await lire(`/api/arbre/${encodeURIComponent(ref)}`));
