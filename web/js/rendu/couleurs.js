// Couleurs d'une lignée (donnees/coloration.js) à l'écran : couleur CSS de chaque nom, légende, choix de la variable.
import { creer } from '../noyau/dom.js';
import { retenir, session } from '../noyau/session.js';
import { RANGS, VARIABLES } from '../donnees/coloration.js';
import { enCss, jet } from '../donnees/jet.js';
import { couleur, suivreTheme } from './toile.js';

export const INCONNUE = 'gris';  // traits d'une valeur inconnue ; sa bulle est en creux

const sombre = () => document.documentElement.dataset.theme === 'sombre';

// nom : rendu par donnees/coloration.js.
export function cssDe(nom) {
  const [, rang] = /^jet-(\d+)$/.exec(nom ?? '') ?? [];
  return rang === undefined ? couleur(nom ?? INCONNUE) : enCss(jet(rang / RANGS, sombre()));
}

const puce = (nom, texte) => creer('li', {}, creer('span', { className: nom ? 'puce' : 'puce creuse', style: nom ? `background: ${cssDe(nom)}` : '' }), texte);

function lignes({ classes, gradient, graduations, inconnu }, nom) {
  if (classes) return classes.map(([c, texte]) => puce(c, texte));
  const bouts = graduations.length ? ` : de ${graduations[0][1]} à ${graduations.at(-1)[1]}` : '';
  const echelle = creer('span', { className: 'degrade', role: 'img', ariaLabel: nom + bouts }, creer('span', { style: `background: linear-gradient(90deg, ${gradient.map(cssDe).join()})` }),
    graduations.map(([part, texte]) => creer('i', { textContent: texte, style: `left: ${100 * part}%` })));
  return [creer('li', {}, echelle), ...(inconnu ? [puce(null, inconnu)] : [])];
}

// Liste des variables et légende, dans `place`. surChoix() : la variable vient de changer, `variable()` la donne.
export class ChoixCouleur {
  constructor(place, surChoix) {
    this.liste = creer('ul', { className: 'legende' });
    this.menu = creer('select', { ariaLabel: 'Colorer selon', onchange: () => { retenir({ coloration: this.menu.value }); surChoix(); } },
      VARIABLES.map(([cle, nom]) => creer('option', { value: cle, textContent: nom })));
    this.menu.value = variable();
    place.replaceChildren(this.menu, this.liste);
    suivreTheme(() => { if (this.legende) this.montrer(this.legende); });
  }

  montrer(legende) {
    this.legende = legende;
    this.liste.replaceChildren(...lignes(legende, this.menu.selectedOptions[0].textContent));
  }
}

export const variable = () => session.coloration ?? VARIABLES[0][0];
