// Petits éléments que partagent les écrans.
import { creer } from '../noyau/dom.js';

export const bouton = (proprietes, ...contenu) => creer('button', { type: 'button', ...proprietes }, ...contenu);
export const discret = (texte) => creer('p', { className: 'discret', textContent: texte });
export const titreEtDetail = (titre, detail) => creer('span', {}, creer('b', { textContent: titre }), creer('small', { textContent: detail }));

// Ligne d'une liste, à toucher : un titre, et un détail dessous.
export const ligne = (titre, detail, action) => creer('li', {}, bouton({ className: 'proche', onclick: action }, titreEtDetail(titre, detail)));

export const versFiche = (ref, texte) => creer('a', { href: `./?personne=${encodeURIComponent(ref)}&fiche=1`, textContent: texte });
