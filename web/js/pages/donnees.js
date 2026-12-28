// Écran Gestion des données : enchaîne ses blocs et suit le calcul en cours.
import { $ } from '../noyau/dom.js';
import { envoyer, lire } from '../noyau/api.js';
import { signaler, tenter } from '../noyau/message.js';
import { definirBranches } from '../rendu/branches.js';
import { montrerEtat } from '../rendu/entete.js';
import { afficherFichiers, afficherSuivi } from './donnees/fichiers.js';
import { afficherCommuns } from './donnees/communs.js';
import { afficherRapport } from './donnees/rapport.js';
import { preparer } from './demarrage.js';

const INTERVALLE = 1000;  // ms entre deux relevés pendant un calcul
let suivi;

// Relit tout ce que la page montre. Pendant un calcul, seul l'état est relu.
async function actualiser() {
  clearTimeout(suivi);
  try {
    const etat = await lire('/api/etat');
    definirBranches(etat.branches);
    montrerEtat(etat);
    afficherSuivi(etat, actualiser);
    $('#seuil').value = etat.reglages.seuil_vivant;
    if (etat.tache.phase === 'construction') { suivi = setTimeout(actualiser, INTERVALLE); return; }
    await afficherFichiers(etat, actualiser);
    for (const bloc of ['communs', 'orphelins', 'rapport']) $(`#${bloc}`).hidden = true;
    if (etat.base) await Promise.all([afficherCommuns(etat, actualiser), afficherRapport()]);
  } catch (erreur) {
    signaler(erreur.message, true);
    suivi = setTimeout(actualiser, 5 * INTERVALLE);
  }
}

$('#seuil').onchange = (e) => tenter(async () => {
  await envoyer('PATCH', '/api/reglages', { seuil_vivant: Number(e.target.value) });
  signaler('Seuil enregistré');
});

preparer();
actualiser();
