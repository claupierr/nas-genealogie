// Lien de parenté en toutes lettres : « Cousin germain de Louis Morel », « Conjointe de Paul Blanc, frère de Rose Blanc ».
import { lire } from '../noyau/api.js';
import { nomCourt } from '../noyau/format.js';

// { etapes, chemin (personnes, de la première à la seconde ; vide sans lien), sang }
export const chargerParente = (un, deux) => lire(`/api/parente?de=${encodeURIComponent(un)}&a=${encodeURIComponent(deux)}`);

export const de = (nom) => (/^[aeiouyhàâäéèêëîïôöùûü]/i.test(nom) ? `d’${nom}` : `de ${nom}`);
const majuscule = (texte) => texte[0].toUpperCase() + texte.slice(1);

export function phraseDuLien(personne, { etapes, sang }) {
  if (!etapes.length) return 'Aucun lien connu dans les fichiers.';
  const phrase = majuscule(etapes.map((e) => `${e.lien} ${de(nomCourt(e.personne))}`).join(', ')).replaceAll("'", '’');
  return sang ? `${phrase}. Aussi parent${personne.sexe === 'F' ? 'e' : ''} par le sang : ${sang.replaceAll("'", '’')}.` : `${phrase}.`;
}
