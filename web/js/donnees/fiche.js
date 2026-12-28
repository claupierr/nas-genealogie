// Fiche complète d'une personne, demandée au serveur.
import { lire } from '../noyau/api.js';

export const chargerFiche = (ref) => lire(`/api/personnes/${encodeURIComponent(ref)}`);
