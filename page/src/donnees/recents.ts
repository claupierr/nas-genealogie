// Personnes vues depuis l'ouverture de la page : la recherche propose les dernières, et un nom déjà lu n'est pas redemandé.
import type { Personne } from '../noyau/modeles.ts';
import { chargerFiche } from './fiche.ts';

const GARDEES = 4;  // celle que l'on regarde n'est pas proposée
const connues = new Map<string, Personne>();
let dernieres: string[] = [];

export const connaitre = (p: Personne) => { connues.set(p.ref, p); };
export const connue = (ref: string | null) => (ref === null ? null : connues.get(ref) ?? null);

// Elle vient d'être choisie.
export function voir(p: Personne) {
  connaitre(p);
  dernieres = [p.ref, ...dernieres.filter((r) => r !== p.ref)].slice(0, GARDEES);
}
export const recentes = () => dernieres.map((r) => connues.get(r)!);

export async function nommer(ref: string) {
  if (!connues.has(ref)) connaitre(await chargerFiche(ref));
}
