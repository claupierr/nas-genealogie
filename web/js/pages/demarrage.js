// Ouverture des écrans : ce qu'ils ont en commun.
import { $ } from '../noyau/dom.js';
import { lire } from '../noyau/api.js';
import { tenter } from '../noyau/message.js';
import { activerOndulations } from '../noyau/mouvement.js';
import { poserPictos } from '../noyau/pictos.js';
import { reprendreSession } from '../noyau/adresse.js';
import { activerBalayage } from '../gestes/balayage.js';
import { activerReplis } from '../rendu/animation.js';
import { definirBranches } from '../rendu/branches.js';
import { montrerEtat, preparerRecherche } from '../rendu/entete.js';

export function preparer() {
  poserPictos();
  activerOndulations();
  activerReplis();
}

// Écran à onglets. surPersonne(ref), pourQui() : voir rendu/entete.js, preparerRecherche ; ouvrir(etat) : dessine l'écran, s'il y a des données.
export async function demarrer({ surPersonne, pourQui, ouvrir }) {
  preparer();
  activerBalayage();
  preparerRecherche(surPersonne, pourQui);
  await tenter(async () => {
    const etat = await lire('/api/etat');
    reprendreSession(etat.session);
    montrerEtat(etat);
    $(etat.base ? '#ecran' : '#sans-donnees').hidden = false;
    if (!etat.base) return;
    definirBranches(etat.branches);
    await ouvrir(etat);
  });
}
