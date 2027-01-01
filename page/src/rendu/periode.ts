// Filtres de l'adresse vus des dessins : ceux qui sont retenus, et ceux que montre déjà un geste sur la frise. L'arbre et la constellation ne suivent que
// la période ; la carte, aussi la branche du fichier.
import { useMemo } from 'react';
import { useParametre } from '../noyau/crochets.ts';
import type { Filtres } from '../donnees/filtres.ts';
import { lireFiltres } from '../donnees/filtres.ts';

function useFiltresLus(apercu: boolean, avecBranche: boolean): Filtres {
  const parBranche = useParametre('branche', apercu), branche = avecBranche ? parBranche : null, [de, a] = [useParametre('de', apercu), useParametre('a', apercu)];
  return useMemo(() => lireFiltres({ branche, de, a }), [branche, de, a]);
}

// montres : à dessiner tout de suite ; retenus : ceux de l'adresse, les mêmes hors d'un geste
export function useFiltres(avecBranche = true) {
  const retenus = useFiltresLus(false, avecBranche), montres = useFiltresLus(true, avecBranche), enGeste = retenus.de !== montres.de || retenus.a !== montres.a;
  return { retenus, montres: enGeste ? montres : retenus, enGeste };
}
export const usePeriode = () => useFiltres(false);
