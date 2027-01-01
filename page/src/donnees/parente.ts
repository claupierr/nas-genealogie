// Lien de parenté en toutes lettres : « Cousin de Louis Morel », « Femme de Paul Blanc, cousin de Rose Blanc ».
import type { Branche, Consanguinite, Parente, Personne } from '../noyau/modeles.ts';
import { lire } from '../noyau/api.ts';
import { nombre, nomCourt, pluriel, prenom } from '../noyau/format.ts';

// { etapes, chemin (personnes, de la première à la seconde ; vide sans lien), sang, branches (tous leurs liens de sang, du plus proche au plus lointain), total }
export const chargerParente = (un: string, deux: string) => lire<Parente>(`/api/parente?de=${encodeURIComponent(un)}&a=${encodeURIComponent(deux)}`);

export const chargerConsanguinite = (ref: string) => lire<Consanguinite>(`/api/consanguinite/${encodeURIComponent(ref)}`);

export const de = (nom: string) => (/^[aeiouyhàâäéèêëîïôöùûü]/i.test(nom) ? `d’${nom}` : `de ${nom}`);
const majuscule = (texte: string) => texte[0].toUpperCase() + texte.slice(1);

const LIENS_DITS = 3;  // différents, dans une phrase
const parBranches = (n: number) => (n > 1 ? ` (${n} branches)` : '');

// « cousin », « cousin (2 branches) et cousin au 4e degré » : tous les liens de sang, du plus proche au plus lointain.
export function direBranches(branches: Branche[], total = branches.length) {
  const liens = [...Map.groupBy(branches, (b) => b.lien)].map(([lien, siennes]) => ({ texte: lien.replaceAll("'", '’') + parBranches(siennes.length), n: siennes.length }));
  const dits = liens.slice(0, LIENS_DITS), reste = total - dits.reduce((somme, l) => somme + l.n, 0), textes = [...dits.map((l) => l.texte), ...(reste ? [reste > 1 ? `${nombre(reste)} autres liens` : '1 autre lien'] : [])];
  return textes.length > 1 ? `${textes.slice(0, -1).join(', ')} et ${textes.at(-1)}` : textes[0] ?? '';
}

// Branches réunies par ancêtre, ou couple, commun ; montees, descentes : du plus petit au plus grand nombre de générations.
export interface AncetresCommuns { ancetres: Personne[]; montees: [number, number]; descentes: [number, number]; n: number }
export function reunirAncetres(branches: Branche[]): AncetresCommuns[] {
  const etendue = (valeurs: number[]): [number, number] => [Math.min(...valeurs), Math.max(...valeurs)];
  return [...Map.groupBy(branches, (b) => b.ancetres.map((p) => p.ref).sort().join()).values()].map((siennes) => (
    { ancetres: siennes[0].ancetres, montees: etendue(siennes.map((b) => b.montees)), descentes: etendue(siennes.map((b) => b.descentes)), n: siennes.length }));
}

// « 3 générations au-dessus du père », « 3 à 5 générations au-dessus de la mère » ; aucune : c'est ce parent, l'ancêtre commun.
export function generations([min, max]: [number, number], qui: 'du père' | 'de la mère') {
  if (!max) return qui === 'du père' ? 'le père lui-même' : 'la mère elle-même';
  return `${min === max ? pluriel(max, 'génération') : `${min} à ${max} générations`} au-dessus ${qui}`;
}

const suiteDe = (etapes: Parente['etapes']) => etapes.map((e) => `${e.lien} ${de(nomCourt(e.personne))}`).join(', ').replaceAll("'", '’');

// « Marie est la femme de Paul Blanc, cousin de Rose Blanc ». etapes : ce que cette personne est pour l'autre.
export function direLien(personne: Pick<Personne, 'sexe' | 'prenoms' | 'nom'>, { etapes }: Pick<Parente, 'etapes'>) {
  const suite = suiteDe(etapes), article = /^[aeiouyéèê]/i.test(suite) ? 'l’' : personne.sexe === 'F' ? 'la ' : 'le ';
  return `${prenom(personne)} est ${article}${suite}`;
}

export function phraseDuLien(personne: Pick<Personne, 'sexe'>, { etapes, sang, branches = [], total = 0 }: Pick<Parente, 'etapes' | 'sang'> & Partial<Pick<Parente, 'branches' | 'total'>>) {
  if (!etapes.length) return 'Aucun lien connu dans les fichiers.';
  const phrase = majuscule(suiteDe(etapes));
  if (sang) return `${phrase}. Aussi parent${personne.sexe === 'F' ? 'e' : ''} par le sang : ${branches.length ? direBranches(branches, total) : sang.replaceAll("'", '’')}.`;
  if (total < 2 || etapes.length > 1) return `${phrase}.`;
  // le premier lien vient d'être dit : combien de branches le portent, puis les autres
  const memes = branches.filter((b) => b.lien === branches[0].lien), autres = branches.filter((b) => b.lien !== branches[0].lien), reste = total - memes.length;
  return `${phrase}${memes.length > 1 ? `, par ${memes.length} branches` : ''}.${reste ? ` Aussi ${direBranches(autres, reste)}.` : ''}`;
}
