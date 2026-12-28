// Listes compactes du serveur : les champs une fois, puis une liste de valeurs par ligne.
export const objet = (champs, valeurs) => Object.fromEntries(champs.map((c, k) => [c, valeurs[k]]));

// Personnes d'une lignée, reliées à leurs parents. parents : [enfant, père, mère], des rangs ; chacun reçoit `parents` ([père, mère], null si inconnu).
export function lirePersonnesLiees({ champs, personnes: lignes, parents }) {
  const personnes = lignes.map((ligne) => objet(champs, ligne));
  for (const [enfant, ...siens] of parents) personnes[enfant].parents = siens.map((k) => personnes[k] ?? null);
  return personnes;
}
