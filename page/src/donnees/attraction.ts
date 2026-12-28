// Forces qui donnent sa forme à la constellation : les personnes liées s'attirent, toutes se repoussent, la personne du centre ne bouge pas.
// Le hasard de d3 est fixe : mêmes données, même dessin, quel que soit le découpage du calcul.
import { forceCollide, forceLink, forceManyBody, forceSimulation } from 'd3-force';
import type { Simulation } from 'd3-force';
import type { Ciel, PersonneCiel } from './ciel.ts';

const PASSES = 80, SERREES = 15;  // les dernières écartent aussi les bulles qui se touchent : trop lent pour toutes
const AUTOUR = 4, HALO = 14;        // place libre autour d'une bulle ; le centre a un double anneau (rendu/ciel.ts)

export class Attraction {
  passes = 0;
  simulation: Simulation<PersonneCiel, undefined>;

  constructor({ personnes, couples }: Pick<Ciel, 'personnes' | 'couples'>) {
    const lien = (a: number, b: number, ecart: number) => ({ source: a, target: b, distance: personnes[a].r + personnes[b].r + ecart });
    const liens = couples.flatMap(({ parents, enfants, sautees }) => [...(parents.length > 1 ? [lien(parents[0], parents[1], 6)] : []),
      ...parents.flatMap((p) => enfants.map((e, i) => lien(p, e, 14 + Math.min(40, 10 * sautees[i]))))]);
    Object.assign(personnes[0], { fx: 0, fy: 0 });
    this.simulation = forceSimulation(personnes).stop().alphaDecay(1 - 0.002 ** (1 / PASSES)).velocityDecay(0.35)
      .force('liens', forceLink(liens).distance((l) => l.distance))
      .force('charge', forceManyBody<PersonneCiel>().strength((p) => -3 * p.r).theta(1.5));
  }

  // Avance pendant `ms` ; vrai tant que le dessin n'a pas pris sa forme.
  avancer(ms: number) {
    const fin = performance.now() + ms;
    while (this.passes < PASSES) {
      if (this.passes === PASSES - SERREES) this.simulation.force('collision', forceCollide((p) => p.r + (p.k ? AUTOUR : HALO)));
      this.simulation.tick();
      this.passes++;
      if (performance.now() >= fin) break;
    }
    return this.passes < PASSES;
  }
}
