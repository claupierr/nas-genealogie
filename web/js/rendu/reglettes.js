// Réglettes d'une boîte de réglages, retenues dans la session : le plus petit et le plus grand d'une taille, ou une seule valeur.
import { creer } from '../noyau/dom.js';
import { retenir, session } from '../noyau/session.js';

// reglages : [{ nom, cles: [min, max], bornes: [[bas, haut], [bas, haut]], pas, defaut: [min, max] }, …], ou un seul élément dans chaque liste
export const etendue = ({ cles, defaut }) => cles.map((cle, k) => session[cle] ?? defaut[k]);

// surChange() : une valeur vient de changer, `etendue` la donne déjà. Une taille minimale poussée au-delà de la maximale l'emmène avec elle, et inversement.
export function poserReglettes(place, reglages, surChange) {
  place.replaceChildren(...reglages.map((r) => {
    const champs = r.cles.map((cle, k) => creer('input', { type: 'range', min: r.bornes[k][0], max: r.bornes[k][1], step: r.pas, ariaLabel: r.cles.length > 1 ? `${r.nom}, ${k ? 'maximum' : 'minimum'}` : r.nom }));
    const lue = creer('output'), montrer = () => {
      const valeurs = etendue(r);
      champs.forEach((c, k) => { c.value = valeurs[k]; });
      lue.textContent = `${valeurs.map((v) => v.toLocaleString('fr-FR')).join(' à ')}`;
    };
    champs.forEach((champ, k) => {
      champ.oninput = () => {
        const valeurs = etendue(r);
        valeurs[k] = Number(champ.value);
        if (valeurs[0] > valeurs[1]) valeurs[1 - k] = valeurs[k];  // faux s'il n'y en a qu'une
        retenir(Object.fromEntries(r.cles.map((cle, i) => [cle, valeurs[i]])));
        montrer();
        surChange();
      };
    });
    montrer();
    return creer('fieldset', { className: 'reglettes' }, creer('legend', {}, r.nom, ' ', lue), champs.map((c, k) => (champs.length > 1 ? creer('label', {}, k ? 'Max' : 'Min', c) : c)));
  }));
}
