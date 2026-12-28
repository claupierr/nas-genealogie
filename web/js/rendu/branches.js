// Nom des branches : une par fichier. 0 : descendance commune.
const noms = new Map();

export function definirBranches(liste) {
  noms.clear();
  for (const b of liste) noms.set(b.id, b.nom);
}

export const nomBranche = (id) => (id === 0 ? 'Descendance commune' : noms.get(id) ?? 'Fichier retiré');
