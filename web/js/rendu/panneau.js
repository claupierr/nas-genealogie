// Panneau de la personne choisie, le même sur chaque écran : résumé ou fiche complète, lien de parenté, actions.
import { $, creer } from '../noyau/dom.js';
import { envoyer, lire } from '../noyau/api.js';
import { signaler } from '../noyau/message.js';
import { changerAdresse, lireAdresse } from '../noyau/adresse.js';
import { nomComplet, nomCourt } from '../noyau/format.js';
import { phraseDuLien } from '../donnees/parente.js';
import { refermer } from './animation.js';
import { chercherPersonne } from './entete.js';
import { ficheComplete, resume, tete } from './fiche.js';

export class Panneau {
  // etat : celui du serveur ; surChoix(ref) ; surChemin(personnes) : chemin du lien demandé, ou null ; surCentrale() : autre personne par défaut ;
  // surLien() : l'autre personne du lien vient de changer dans l'adresse
  constructor(etat, { surChoix, surChemin = () => {}, surCentrale = () => {}, surLien = () => this.montrer(this.fiche) }) {
    Object.assign(this, { etat, surChoix, surChemin, surLien });
    $('#voir-fiche').onclick = () => { changerAdresse({ fiche: 1 }); this.montrer(this.fiche); };
    $('#fermer-fiche').onclick = () => refermer($('#panneau'), () => { changerAdresse({ fiche: null }); this.montrer(this.fiche); });
    $('#centrale').onclick = async ({ currentTarget: bouton }) => {
      bouton.disabled = true;
      try {
        await envoyer('PUT', '/api/centrale', { ref: this.fiche.ref });
        etat.centrale = this.fiche.ref;
        this.montrer(this.fiche);
        signaler(`${nomComplet(this.fiche)} est la personne centrale par défaut`);
        surCentrale();
      } catch (erreur) { signaler(erreur.message, true); } finally { bouton.disabled = false; }
    };
  }

  montrer(fiche) {
    const ouverte = lireAdresse().has('fiche');
    this.fiche = fiche;
    $('#panneau').classList.toggle('ouvert', ouverte);
    $('#identite').replaceChildren(tete(fiche));
    $('#contenu').replaceChildren(ouverte ? ficheComplete(fiche, { surChoix: this.surChoix, surValeur: (c, f) => this.#retenir(c, f) }) : resume(fiche, this.surChoix));
    $('#contenu').scrollTop = 0;
    $('#voir-fiche').hidden = ouverte;
    $('#fermer-fiche').hidden = !ouverte;
    if ($('#place-legende')) $('#place-legende').hidden = ouverte;
    $('#centrale').hidden = !ouverte || fiche.ref === this.etat.centrale;
    this.#montrerLien();
  }

  async #retenir(champ, fichier) {
    const { ref } = this.fiche;
    try {
      await envoyer('PUT', `/api/personnes/${encodeURIComponent(ref)}/valeurs`, { champ, fichier });
      this.surChoix(ref, true);
    } catch (erreur) { signaler(erreur.message, true); this.montrer(this.fiche); }
  }

  // Lien avec la personne demandée (paramètre `lien`), sinon avec la personne centrale par défaut.
  async #montrerLien() {
    const { fiche } = this, demandee = lireAdresse().get('lien'), autre = demandee ?? this.etat.centrale, bloc = $('#parente');
    const choisir = creer('button', { type: 'button', className: 'lien', textContent: demandee ? 'Changer' : 'Lien avec une autre personne',
      onclick: () => chercherPersonne((ref) => { changerAdresse({ lien: ref }); this.surLien(); }) });
    const effacer = demandee && creer('button', { type: 'button', className: 'lien', textContent: 'Effacer', onclick: () => { changerAdresse({ lien: null }); this.surLien(); } });
    const actions = creer('p', { className: 'choix-lien' }, choisir, effacer);
    if (!demandee) this.surChemin(null);
    if (autre === fiche.ref) { bloc.replaceChildren(actions); this.surChemin(null); return; }
    try {
      const lien = await lire(`/api/parente?de=${encodeURIComponent(fiche.ref)}&a=${encodeURIComponent(autre)}`);
      if (fiche !== this.fiche || demandee !== lireAdresse().get('lien')) return;  // une autre personne a été choisie entre-temps
      const cible = lien.chemin.at(-1);
      bloc.replaceChildren(creer('p', { className: 'discret', textContent: cible ? `Lien avec ${nomCourt(cible)}` : 'Lien de parenté' }),
        creer('p', { id: 'phrase', textContent: phraseDuLien(fiche, lien) }), actions);
      if (demandee) this.surChemin(lien.chemin);
    } catch (erreur) { signaler(erreur.message, true); }
  }
}
