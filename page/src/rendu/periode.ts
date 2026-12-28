// Filtres de l'adresse vus des dessins : ceux qui sont retenus, et ceux que montre déjà un geste sur la frise.
import { useMemo } from 'react';
import { useParametre } from '../noyau/crochets.ts';
import type { Filtres } from '../donnees/filtres.ts';
import { lireFiltres } from '../donnees/filtres.ts';

function useFiltresLus(apercu: boolean): Filtres {
  const [branche, de, a] = [useParametre('branche', apercu), useParametre('de', apercu), useParametre('a', apercu)];
  return useMemo(() => lireFiltres({ branche, de, a }), [branche, de, a]);
}

// montres : à dessiner tout de suite ; retenus : ceux de l'adresse, les mêmes hors d'un geste
export function useFiltres() {
  const retenus = useFiltresLus(false), montres = useFiltresLus(true), enGeste = retenus.de !== montres.de || retenus.a !== montres.a;
  return { retenus, montres: enGeste ? montres : retenus, enGeste };
}
