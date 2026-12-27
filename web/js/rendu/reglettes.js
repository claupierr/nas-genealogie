// Réglettes « de … à … » d'une boîte de réglages : le plus petit et le plus grand d'une taille, retenus dans la session.
import { creer } from '../noyau/dom.js';
import { retenir, session } from '../noyau/session.js';

// reglages : [{ nom, cles: [min, max], bornes: [[bas, haut], [bas, haut]], pas, defaut: [min, max] }, …]
export const etendue = ({ cles, defaut }) => cles.map((cle, k) => session[cle] ?? defaut[k]);

// surChange() : une valeur vient de changer, `etendue` la donne déjà. Une taille minimale poussée au-delà de la maximale l'emmène avec elle, et inversement.
export function poserReglettes(place, reglages, surChange) {
  place.replaceChildren(...reglages.map((r) => {
    const champs = r.cles.map((cle, k) => creer('input', { type: 'range', min: r.bornes[k][0], max: r.bornes[k][1], step: r.pas, ariaLabel: `${r.nom}, ${k ? 'maximum' : 'minimum'}` }));
    const lue = creer('output'), montrer = () => {
      const valeurs = etendue(r);
      champs.forEach((c, k) => { c.value = valeurs[k]; });
      lue.textContent = `${valeurs.map((v) => v.toLocaleString('fr-FR')).join(' à ')}`;
    };
    champs.forEach((champ, k) => {
      champ.oninput = () => {
        const valeurs = etendue(r);
        valeurs[k] = Number(champ.value);
        if (valeurs[0] > valeurs[1]) valeurs[1 - k] = valeurs[k];
        retenir(Object.fromEntries(r.cles.map((cle, i) => [cle, valeurs[i]])));
        montrer();
        surChange();
      };
    });
    montrer();
    return creer('fieldset', { className: 'reglettes' }, creer('legend', {}, r.nom, ' ', lue), creer('label', {}, 'Min', champs[0]), creer('label', {}, 'Max', champs[1]));
  }));
}
