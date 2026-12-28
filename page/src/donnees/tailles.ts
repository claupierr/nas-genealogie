// Taille des bulles et des traits de la constellation : la surface d'une bulle suit le nombre d'ascendants (ou de descendants) dessinés au-delà d'elle, et
// le trait qui y mène suit la même mesure.
import type { Ciel, PersonneCiel } from './ciel.ts';
import { taille } from '../noyau/calcul.ts';
import { SENS } from './filtres.ts';

// tailles : { bulle: [min, max] (rayon, à l'échelle 1), trait: [min, max] (pixels de l'écran) }. Donne à chaque personne `n`, `r` et `trait`.
export function dimensionner(ciel: Ciel, { bulle, trait }: { bulle: number[]; trait: number[] }) {
  const { personnes, sens } = ciel, suite = sens === SENS[0] ? 'parents' : 'enfants';
  for (const p of personnes) p.n = p.conjoint ? 0 : audela(personnes, p, suite);
  const max = Math.max(1, ...personnes.map((p) => p.n));
  for (const p of personnes) Object.assign(p, { r: taille(bulle, p.n, max), trait: taille(trait, p.n, max) });
}

// Chacun compté une fois, même atteint par plusieurs chemins.
function audela(personnes: PersonneCiel[], depart: PersonneCiel, suite: 'parents' | 'enfants') {
  const vus = new Set([depart.k]);
  for (const k of vus) for (const j of personnes[k][suite]) vus.add(j);  // l'ensemble s'allonge pendant le parcours
  return vus.size - 1;
}
