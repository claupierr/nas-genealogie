// Lien de parenté en toutes lettres : « Cousin germain de Louis Morel », « Conjointe de Paul Blanc, frère de Rose Blanc ».
import type { Parente, Personne } from '../noyau/modeles.ts';
import { lire } from '../noyau/api.ts';
import { nomCourt } from '../noyau/format.ts';

// { etapes, chemin (personnes, de la première à la seconde ; vide sans lien), sang }
export const chargerParente = (un: string, deux: string) => lire<Parente>(`/api/parente?de=${encodeURIComponent(un)}&a=${encodeURIComponent(deux)}`);

export const de = (nom: string) => (/^[aeiouyhàâäéèêëîïôöùûü]/i.test(nom) ? `d’${nom}` : `de ${nom}`);
const majuscule = (texte: string) => texte[0].toUpperCase() + texte.slice(1);

export function phraseDuLien(personne: Pick<Personne, 'sexe'>, { etapes, sang }: Pick<Parente, 'etapes' | 'sang'>) {
  if (!etapes.length) return 'Aucun lien connu dans les fichiers.';
  const phrase = majuscule(etapes.map((e) => `${e.lien} ${de(nomCourt(e.personne))}`).join(', ')).replaceAll("'", '’');
  return sang ? `${phrase}. Aussi parent${personne.sexe === 'F' ? 'e' : ''} par le sang : ${sang.replaceAll("'", '’')}.` : `${phrase}.`;
}
