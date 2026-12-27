// Cartes de l'écran Statistiques : titre, couverture, vues au choix, lignes.
import { creer } from '../noyau/dom.js';
import { court, nombre } from '../noyau/format.js';
import { picto } from '../noyau/pictos.js';
import { distinguer, mesureDe, periode, phraseMoitie, somme } from '../donnees/statistiques.js';
import { animerHauteur } from './animation.js';
import { ligneBarre, ligneComparee, partMaximale } from './barres.js';

const COURTE = 8;  // lignes avant « Voir plus » ; 5 quand la carte a deux parties
const SEXES = { F: 'Femmes', M: 'Hommes' };

export class Carte {
  // carte : voir donnees/statistiques.js ; ouvrir(criteres) : liste demandée ; surOption() : « Tous les prénoms » basculé
  constructor(carte, { ouvrir, surOption }) {
    Object.assign(this, { carte, ouvrir, vue: carte.vues[0], etendue: false });
    this.phrase = creer('p', { className: 'discret' });
    this.contenu = creer('div', { className: 'blocs' });
    this.choix = carte.vues.length > 1 && creer('div', { className: 'vues', role: 'group', ariaLabel: `${carte.titre} : vues` }, carte.vues.map((v) => creer('button', { type: 'button', textContent: v.nom,
      onclick: () => { Object.assign(this, { vue: v, etendue: false }); this.dessiner(); } })));
    this.option = carte.option && creer('label', { className: 'option' }, creer('input', { type: 'checkbox', onchange: surOption }), 'Compter tous les prénoms, pas seulement le premier');
    this.surCarte = carte.surCarte && creer('a', { textContent: 'Voir sur la carte' });
    this.element = creer('section', { className: 'carte carte-n', ariaLabel: carte.titre },
      creer('div', { className: 'tete' }, creer('span', { className: 'pastille', dataset: { teinte: 'gris' } }, picto(carte.picto)), creer('div', {}, creer('h2', { textContent: carte.titre }), this.phrase)),
      this.choix, this.option, this.contenu, carte.note && creer('p', { className: 'discret', textContent: carte.note }),
      (carte.ecritures || carte.surCarte) && creer('p', { className: 'suite' }, this.surCarte,
        carte.ecritures && creer('a', { href: `regroupements.html?domaine=${carte.ecritures}`, textContent: 'Regrouper des écritures' })));
  }

  // Toutes les mesures de la carte, quelle que soit la vue : en changer n'attend pas le serveur.
  mesures(tousPrenoms) {
    return [...new Set(this.carte.vues.flatMap((v) => v.blocs.map((b) => mesureDe(b.mesure, tousPrenoms))))];
  }

  attendre() { this.element.classList.add('attente-n'); }

  // reponse : celle du serveur ; reglages : { comparer, tousPrenoms, adresseCarte }
  montrer(reponse, reglages) {
    Object.assign(this, { reponse, reglages });
    this.element.classList.remove('attente-n');
    if (this.option) this.option.firstChild.checked = reglages.tousPrenoms;
    if (this.surCarte) this.surCarte.href = reglages.adresseCarte;
    this.dessiner();
  }

  dessiner() {
    const { vue, reponse: { branches, mesures }, reglages: { comparer, tousPrenoms } } = this;
    const donnees = (bloc) => mesures[mesureDe(bloc.mesure, tousPrenoms)];
    if (this.choix) for (const [k, b] of [...this.choix.children].entries()) b.setAttribute('aria-pressed', this.carte.vues[k] === vue);
    const premier = vue.blocs[0], base = mesureDe(premier.mesure, tousPrenoms);
    this.phrase.replaceChildren(...vue.phrase.map((x) => (x.nombre ? this.#nombre(x.nombre, base, donnees(premier)) : x)));
    const parties = vue.blocs.flatMap((bloc) => donnees(bloc).sections.map((s) => ({
      mesure: mesureDe(bloc.mesure, tousPrenoms), forme: bloc.forme, sexe: s.sexe ?? undefined, titre: bloc.titre ?? SEXES[s.sexe], connus: donnees(bloc).connus,
      lignes: distinguer(s[bloc.forme ?? 'lignes']) })));
    const longueur = this.etendue ? Infinity : parties.length > 1 ? 5 : COURTE, fixe = (p) => /^(durees|mariages|enfants|mois|distances|transmis_de|domaines)/.test(p.mesure);
    for (const p of parties) p.visibles = fixe(p) ? p.lignes : p.lignes.slice(0, longueur);
    const taille = (p, l) => (comparer ? partMaximale(l, branches, l.connus ?? p.connus) : somme(l.n));
    const maximum = Math.max(...parties.flatMap((p) => p.visibles.map((l) => taille(p, l)))) || 1;
    const restent = parties.some((p) => p.visibles.length < p.lignes.length), moitie = vue.moitie && phraseMoitie(donnees(premier).moities ?? {}, vue.moitie);
    this.contenu.replaceChildren(...parties.map((p) => creer('div', {}, p.titre && creer('h3', { textContent: p.titre }), creer('ul', {}, p.visibles.map((l) => {
      const detail = p.forme === 'periodes' ? periode(l.tranche) : p.forme === 'anciennete' ? l.depuis && `dès ${court(...l.depuis)}` : l.complement;
      const ouvrir = (plus) => this.ouvrir({ mesure: p.mesure, cle: l.cle, tranche: l.tranche, sexe: p.sexe, ...plus });
      return comparer ? ligneComparee(l, branches, l.connus ?? p.connus, maximum, detail, ouvrir) : ligneBarre(l, branches, maximum, detail, ouvrir);
    })))), ...[parties.every((p) => !p.lignes.length) && creer('p', { className: 'discret', textContent: 'Aucune donnée avec ces filtres.' }),
      (restent || this.etendue) && creer('button', { type: 'button', className: 'lien voir-plus', textContent: this.etendue ? 'Voir moins' : 'Voir plus', onclick: () => animerHauteur(this.element, () => { this.etendue = !this.etendue; this.dessiner(); }) }),
      moitie && creer('p', { textContent: moitie })].filter(Boolean));
  }

  #nombre(nom, mesure, donnees) {
    const n = nom === 'differents' ? donnees.differents : somme(donnees[nom]);
    const criteres = { differents: { valeurs: mesure, tri: this.vue.blocs[0].forme === 'anciennete' ? 'anciennete' : undefined }, connus: { mesure }, base: { mesure, ensemble: 1 } }[nom];
    return creer('button', { type: 'button', className: 'nombre', textContent: nombre(n), onclick: () => this.ouvrir(criteres) });
  }
}
