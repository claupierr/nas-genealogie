// Couleurs d'une lignée (donnees/coloration.js) à l'écran : couleur CSS de chaque nom, légende où se choisit la palette, choix de la variable.
import { limiter } from '../noyau/calcul.js';
import { creer } from '../noyau/dom.js';
import { retenir, session } from '../noyau/session.js';
import { RANGS, VARIABLES } from '../donnees/coloration.js';
import { CATEGORIES, DEGRADES, categorie, degrade, enCss } from '../donnees/palettes.js';
import { bouton } from './elements.js';
import { couleur, suivreTheme } from './toile.js';

export const INCONNUE = 'gris';  // traits d'une valeur inconnue ; sa bulle est en creux
const LARGEUR = 260;             // de la boîte des palettes (css/app.css), en pixels

const sombre = () => document.documentElement.dataset.theme === 'sombre';
const choisie = (cle, palettes) => session[cle] ?? palettes[0][0];

// nom : rendu par donnees/coloration.js. Les palettes sont celles de la session, sauf demande contraire.
export function cssDe(nom, { degrade: suite = choisie('degrade', DEGRADES), palette = choisie('palette', CATEGORIES) } = {}) {
  const [, rang] = /^rang-(\d+)$/.exec(nom ?? '') ?? [];
  if (rang !== undefined) return enCss(degrade(suite, rang / RANGS, sombre()));
  const rvb = categorie(palette, nom, sombre());
  return rvb ? enCss(rvb) : couleur(nom ?? INCONNUE) || couleur(INCONNUE);  // plus d'enfants que la palette n'a de couleurs
}

const bande = (gradient, palettes) => creer('span', { className: 'nuancier', style: `background: linear-gradient(90deg, ${gradient.map((nom) => cssDe(nom, palettes)).join()})` });
const puce = (nom, palettes) => creer('span', { className: nom ? 'puce' : 'puce creuse', style: nom ? `background: ${cssDe(nom, palettes)}` : '' });

// Légende d'une coloration. La toucher ouvre les palettes : dégradés pour un nombre, couleurs distinctes pour des catégories. surPalette() : le choix vient de changer.
export class Legende {
  constructor(surPalette) {
    this.surPalette = surPalette;
    this.liste = creer('ul', { className: 'legende' });
    this.boite = creer('div', { className: 'boite palettes', popover: 'auto', role: 'group', ariaLabel: 'Palettes de couleurs' });
    this.boite.addEventListener('beforetoggle', (e) => { if (e.newState === 'open') this.#ouvrir(); });
    this.elements = [this.liste, this.boite];
  }

  // legende : celle de donnees/coloration.js ; nom : de la variable
  montrer(legende, nom) {
    Object.assign(this, { legende, nom });
    const { classes, gradient, graduations, inconnu } = legende;
    if (classes) {
      this.liste.replaceChildren(...classes.map(([c, texte], k) => creer('li', {}, this.#bouton({ tabIndex: k ? -1 : 0 }, puce(c), texte))));
      return;
    }
    const bouts = graduations.length ? ` : de ${graduations[0][1]} à ${graduations.at(-1)[1]}` : '';
    this.liste.replaceChildren(creer('li', {}, this.#bouton({ className: 'degrade', ariaLabel: `${nom}${bouts}. Changer les couleurs` }, bande(gradient),
      graduations.map(([part, texte]) => creer('i', { textContent: texte, style: `left: ${100 * part}%` })))), ...(inconnu ? [creer('li', {}, puce(null), inconnu)] : []));
  }

  #bouton(proprietes, ...contenu) {
    const touche = bouton({ title: 'Changer les couleurs', popoverTargetElement: this.boite, ...proprietes }, ...contenu);
    touche.addEventListener('click', () => { this.touche = touche; });
    return touche;
  }

  // Sous la légende, ou au-dessus si elle est en bas de l'écran.
  #ouvrir() {
    const { classes, gradient } = this.legende, cle = classes ? 'palette' : 'degrade', palettes = classes ? CATEGORIES : DEGRADES, actuelle = choisie(cle, palettes);
    this.boite.replaceChildren(...palettes.map(([valeur, nom], k) => bouton({ ariaPressed: valeur === actuelle, dataset: { palette: valeur },
      onclick: () => { this.boite.hidePopover(); retenir({ [cle]: k ? valeur : null }); this.montrer(this.legende, this.nom); this.surPalette(); } },
      creer('span', {}, nom), classes ? creer('span', { className: 'puces' }, classes.filter(([c]) => c && c !== INCONNUE).map(([c]) => puce(c, { palette: valeur }))) : bande(gradient, { degrade: valeur }))));
    const { left, top, bottom } = this.touche.getBoundingClientRect(), dessous = bottom < innerHeight / 2;
    Object.assign(this.boite.style, { left: `${limiter(left, 8, innerWidth - LARGEUR - 8)}px`, top: dessous ? `${bottom + 8}px` : 'auto', bottom: dessous ? 'auto' : `${innerHeight - top + 8}px` });
  }
}

// Liste des variables et légende, dans `place`. surChoix() : la variable ou la palette vient de changer.
export class ChoixCouleur {
  constructor(place, surChoix) {
    this.legende = new Legende(surChoix);
    this.menu = creer('select', { ariaLabel: 'Colorer selon', onchange: () => { retenir({ coloration: this.menu.value }); surChoix(); } },
      VARIABLES.map(([cle, nom]) => creer('option', { value: cle, textContent: nom })));
    this.menu.value = variable();
    place.replaceChildren(this.menu, ...this.legende.elements);
    suivreTheme(() => { if (this.legende.legende) this.montrer(this.legende.legende); });
  }

  montrer(legende) { this.legende.montrer(legende, this.menu.selectedOptions[0].textContent); }
}

export const variable = () => session.coloration ?? VARIABLES[0][0];
