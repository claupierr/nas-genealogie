// Fiche complète d'une personne, demandée au serveur, et ce qu'elle dit de la fratrie.
import type { Fiche, Frere } from '../noyau/modeles.ts';
import { lire } from '../noyau/api.ts';

export const chargerFiche = (ref: string) => lire<Fiche>(`/api/personnes/${encodeURIComponent(ref)}`);

// « 7, dont 4 ont dépassé 5 ans ». n : au moins un.
export function direFratrie(n: number, survivants: number) {
  if (survivants === n) return n > 1 ? `${n}, tous ont dépassé 5 ans` : '1, a dépassé 5 ans';
  if (!survivants) return n > 1 ? `${n}, aucun n’a dépassé 5 ans` : '1, n’a pas dépassé 5 ans';
  return `${n}, dont ${survivants} ${survivants > 1 ? 'ont' : 'a'} dépassé 5 ans`;
}

// Rien pour un frère de mêmes parents.
export function direDemi({ sexe, communs }: Pick<Frere, 'sexe' | 'communs'>) {
  return communs ? `${sexe === 'F' ? 'demi-sœur' : sexe === 'M' ? 'demi-frère' : 'demi-frère ou demi-sœur'} par ${communs === 1 ? 'le père' : 'la mère'}` : '';
}
