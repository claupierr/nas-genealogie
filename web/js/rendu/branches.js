// Couleur et nom des branches : une couleur garde le même sens sur tous les écrans. 0 : descendance commune, toujours en vert.
import { creer } from '../noyau/dom.js';

const branches = new Map();

export function definirBranches(liste) {
  branches.clear();
  for (const b of liste) branches.set(b.id, b);
}

export const teinte = (id) => (id === 0 ? 'vert' : branches.get(id)?.teinte ?? 'gris');
export const nomBranche = (id) => (id === 0 ? 'Descendance commune' : branches.get(id)?.nom ?? 'Fichier retiré');

// courte : le seul nom, pour une ligne au-dessus d'un dessin.
export function legende(jonction, courte = false) {
  const ids = [...branches.keys(), ...(jonction ? [0] : [])];
  return creer('ul', { className: 'legende' }, ids.map((id) => creer('li', { dataset: { teinte: teinte(id) } },
    creer('span', { className: 'puce' }), courte ? (id ? nomBranche(id) : 'Commune') : id ? `Branche ${nomBranche(id)}` : nomBranche(0))));
}
