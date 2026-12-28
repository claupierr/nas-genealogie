// Nom des branches : une par fichier. 0 : descendance commune.
const noms = new Map<number, string>();

export function definirBranches(liste: { id: number; nom: string }[]) {
  noms.clear();
  for (const b of liste) noms.set(b.id, b.nom);
}

export const nomBranche = (id: number) => (id === 0 ? 'Descendance commune' : noms.get(id) ?? 'Fichier retiré');
