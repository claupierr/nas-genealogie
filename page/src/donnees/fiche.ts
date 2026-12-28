// Fiche complète d'une personne, demandée au serveur.
import type { Fiche } from '../noyau/modeles.ts';
import { lire } from '../noyau/api.ts';

export const chargerFiche = (ref: string) => lire<Fiche>(`/api/personnes/${encodeURIComponent(ref)}`);
