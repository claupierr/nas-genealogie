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

// Âge au décès, ou l'âge actuel d'une personne présumée vivante. Null si l'on ne sait pas. Sans le jour des deux dates, à un an près : « env. ».
const JOUR = /^\d{1,2}(er)? \p{L}+ \d{4}$/u;
export function direAge({ naissance, signe_naissance, deces, signe_deces, vivant, evenements }: Fiche, aujourdhui = new Date().toISOString().slice(0, 10)) {
  const fin = vivant ? Number(aujourdhui.slice(0, 4)) : deces;
  if (naissance === null || fin === null || [signe_naissance, signe_deces].some((s) => ['av', 'ap', 'est'].includes(s))) return null;
  const jour = (type: string, annee: number) => evenements.find((e) => e.type === type && JOUR.test(e.date) && e.ordre.startsWith(String(annee)))?.ordre ?? null;
  const ne = signe_naissance ? null : jour('BIRT', naissance), mort = vivant ? aujourdhui : signe_deces ? null : jour('DEAT', fin);
  const ans = (n: number) => (n > 1 ? `${n} ans` : n === 1 ? '1 an' : 'moins d’un an');
  return ne && mort ? ans(fin - naissance - (mort.slice(5) < ne.slice(5) ? 1 : 0)) : `env. ${ans(fin - naissance)}`;
}
