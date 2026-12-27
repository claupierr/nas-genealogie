// Bouton « lien » de l'arbre et pastille des deux places. Montre l'état du mode et rapporte les appuis ; les choix se font dans pages/arbre.js.
import { $ } from '../noyau/dom.js';

const DUREE_ANNONCE = 5000;

export class PastilleLien {
  #fin;

  // surBouton() : ouvrir ou quitter ; surPlace(k) : place 1 ou 2 touchée ; surRecherche() : choisir par la recherche ;
  // surPoubelle() : vider la place à remplir
  constructor({ surBouton, surPlace, surRecherche, surPoubelle }) {
    $('#lier').onclick = surBouton;
    $('#chercher-place').onclick = surRecherche;
    $('#vider-place').onclick = surPoubelle;
    for (const k of [1, 2]) $(`#place-${k}`).onclick = () => surPlace(k);
  }

  // noms : [{ prenom, complet } ou null, …] ; active : place à remplir par la prochaine personne choisie, ou null
  montrer({ ouvert, noms, active }) {
    const bouton = $('#lier');
    this.#effacerAnnonce();
    $('#places').hidden = !ouvert;
    $('#lien-deux').classList.toggle('ouvert', ouvert);
    bouton.setAttribute('aria-pressed', ouvert);
    bouton.title = ouvert ? 'Quitter le lien' : 'Lien entre deux personnes';
    bouton.setAttribute('aria-label', bouton.title);
    if (!ouvert) return;
    for (const [i, nom] of noms.entries()) {
      const place = $(`#place-${i + 1}`);
      place.setAttribute('aria-pressed', active === i + 1);
      place.title = nom ? `Personne ${i + 1} : ${nom.complet}. Toucher pour la changer` : `Personne ${i + 1} : à choisir`;
      place.setAttribute('aria-label', place.title);
      $('b', place).textContent = nom ? nom.prenom : 'à choisir';
    }
    const poubelle = $('#vider-place');
    poubelle.title = active && noms.every(Boolean) ? `Retirer ${noms[active - 1].complet}` : 'Quitter le lien';
    poubelle.setAttribute('aria-label', poubelle.title);
    this.#consigner(active ? 'Touchez quelqu’un, ou' : '', !!active);
  }

  // La place k vient de changer ; `texte` dit pourquoi, s'il y a lieu.
  annoncer(k, texte) {
    $(`#place-${k}`).classList.add('changee');
    this.#consigner(texte, false);
    this.#fin = setTimeout(() => this.#effacerAnnonce(), DUREE_ANNONCE);
  }

  // choix : une personne est attendue ; la recherche et la poubelle sont proposées
  #consigner(texte, choix) {
    $('#consigne > span').textContent = texte;
    for (const bouton of ['#chercher-place', '#vider-place']) $(bouton).hidden = !choix;
    $('#consigne').hidden = !texte;
  }

  #effacerAnnonce() {
    clearTimeout(this.#fin);
    for (const k of [1, 2]) $(`#place-${k}`).classList.remove('changee');
    this.#consigner('', false);
  }
}
