// Frise de la période, toujours visible : une ligne en bas de l'écran (année de début, piste à deux poignées, année de fin), ou, au téléphone tenu
// droit, une colonne à gauche où les années s'écrivent dans les poignées, la plus ancienne en haut. Rien au-dessus. Le bouton règle ce que couvre la barre.
import { $, creer } from '../noyau/dom.js';
import { TELEPHONE_DROIT } from '../noyau/adresse.js';
import { picto } from '../noyau/pictos.js';
import { choixBarre, deplacer, ecrire, etendue, libelle, lireEchelle, part, premiereRonde, restreindre, viser } from '../donnees/periode.js';
import { suivrePiste } from '../gestes/frise.js';
import { bouton } from './elements.js';

const MARGE = 14;                            // pixels de la plage qui reviennent encore aux poignées
const SANS_DATES = { premiere: 1500, debut: 1500 };

export class Frise {
  #periode = { de: null, a: null };
  #depart = null;   // période au début du geste
  #image = null;    // aperçu demandé pour la prochaine image

  // annees : { premiere, debut } (/api/etat) ; barre : { de, a }, voir donnees/periode.js ; surApercu(periode) : pendant le geste, null s'il est
  // abandonné ; surPeriode(periode) : au relâchement ; surBarre(barre).
  constructor(element, { annees, barre, surApercu, surPeriode, surBarre }) {
    const { premiere, debut } = annees ?? SANS_DATES, derniere = new Date().getFullYear();
    Object.assign(this, { element, barre, surApercu, surPeriode, surBarre, annees: { ancienne: premiereRonde(debut, derniere), derniere } });
    const champ = (partie, titre, placeholder) => creer('input', { type: 'number', id: `filtre-${partie}`, min: 0, max: 2100, placeholder, title: titre, ariaLabel: titre,
      onchange: ({ target }) => this.#finir(ecrire(partie, target.value === '' ? null : Math.round(Number(target.value)), this.#periode, this.echelle)) });
    const poignee = (partie, titre) => creer('span', { className: partie, tabIndex: 0, role: 'slider', ariaLabel: titre, dataset: { partie } });
    this.champs = { de: champ('de', 'À partir de l’année', premiere), a: champ('a', 'Jusqu’à l’année', derniere) };
    this.poignees = { plage: poignee('plage', 'Déplacer la période'), de: poignee('de', 'Début de la période'), a: poignee('a', 'Fin de la période') };
    this.piste = creer('div', { className: 'piste' }, ...Object.values(this.poignees));
    element.replaceChildren(...this.#bornes(), this.champs.de, this.piste, this.champs.a);
    this.#regler();
    this.#ranger();
    this.#suivre();
    this.#placer();
  }

  // Période de l'adresse, ramenée dans la barre : elle est rendue telle qu'elle s'applique.
  montrer(periode) {
    this.#depart = null;
    this.#periode = restreindre(periode, this.echelle);
    this.#placer();
    return this.#periode;
  }

  #placer() {
    const p = this.#periode, [debut, fin] = etendue(p, this.echelle), texte = libelle(p);
    this.piste.style.setProperty('--de', part(debut, this.echelle));
    this.piste.style.setProperty('--a', part(fin, this.echelle));
    this.element.classList.toggle('active', p.de !== null || p.a !== null);
    for (const c of ['de', 'a']) this.champs[c].value = p[c] ?? '';
    for (const [c, annee] of [['de', debut], ['a', fin]]) Object.assign(this.poignees[c], { textContent: annee, ariaValueNow: annee });
    Object.assign(this.poignees.plage, { ariaValueNow: debut, ariaValueText: texte });
  }

  // --- Ce que couvre la barre ---

  #bornes() {
    const menu = (partie, titre) => creer('select', { ariaLabel: titre, dataset: { barre: partie }, onchange: ({ target }) => {
      this.barre = { ...this.barre, [partie]: target.value === '' ? null : Number(target.value) };
      this.#regler();
      this.surBarre(this.barre);
      this.#finir(this.#periode);
    } });
    this.menus = { de: menu('de', 'Début de la barre'), a: menu('a', 'Fin de la barre') };
    const boite = creer('div', { className: 'boite', id: 'bornes', popover: 'auto', ariaLabel: 'Étendue de la barre' }, 'Barre de ', this.menus.de, ' à ', this.menus.a);
    const regler = bouton({ className: 'rond', id: 'regler-frise', title: 'Début et fin de la barre', ariaLabel: 'Début et fin de la barre', popoverTargetElement: boite }, picto('bornes'));
    return [regler, boite];
  }

  #regler() {
    this.echelle = lireEchelle(this.barre, this.annees);
    for (const p of Object.values(this.poignees)) [p.ariaValueMin, p.ariaValueMax] = [this.echelle.min, this.echelle.max];
    for (const [partie, choix] of Object.entries(choixBarre(this.barre, this.annees))) {
      this.menus[partie].replaceChildren(...choix.map(([annee, texte]) => creer('option', { value: annee ?? '', textContent: texte })));
      this.menus[partie].value = this.barre[partie] ?? '';
    }
  }

  // En colonne, elle quitte sa ligne pour prendre toute la hauteur de l'écran.
  #ranger() {
    const place = document.createComment('frise'), ecran = $('#ecran');
    this.element.before(place);
    const ranger = () => {
      this.element.classList.toggle('verticale', TELEPHONE_DROIT.matches);
      if (TELEPHONE_DROIT.matches) ecran.prepend(this.element); else place.after(this.element);
    };
    TELEPHONE_DROIT.addEventListener('change', ranger);
    ranger();
  }

  // --- Gestes ---

  #suivre() {
    const enColonne = () => TELEPHONE_DROIT.matches;
    const mesures = () => { const bout = parseFloat(getComputedStyle(this.piste).getPropertyValue('--bout')); return { bout, longueur: (enColonne() ? this.piste.clientHeight : this.piste.clientWidth) - 2 * bout }; };
    const bouger = (partie, ecart) => {
      this.#periode = deplacer(partie, this.#depart ??= this.#periode, ecart, this.echelle);
      this.#placer();
      this.#image ??= requestAnimationFrame(() => { this.#image = null; this.surApercu(this.#periode); });
    };
    suivrePiste(this.piste, {
      enColonne,
      viser: (x) => {
        const { bout, longueur } = mesures(), [debut, fin] = etendue(this.#periode, this.echelle).map((a) => bout + part(a, this.echelle) * longueur);
        return viser(x, debut, fin, MARGE);
      },
      surPrise: () => this.piste.classList.add('tenue'),
      surGlisse: (partie, dx) => bouger(partie, Math.round(dx / mesures().longueur * (this.echelle.max - this.echelle.min))),
      surTouche: (partie, ecart) => {
        const depart = this.#depart ?? this.#periode;
        this.#depart = null;  // chaque appui part de la période déjà déplacée
        bouger(partie, ecart);
        this.#depart = depart;
      },
      surFin: (abouti) => {
        this.piste.classList.remove('tenue');
        if (!this.#depart) return;
        if (abouti) this.#finir(this.#periode);
        else {
          this.#oublierImage();
          this.montrer(this.#depart);
          this.surApercu(null);
        }
      },
    });
  }

  #oublierImage() {
    cancelAnimationFrame(this.#image);
    this.#image = null;
  }

  #finir(periode) {
    this.#oublierImage();
    this.surPeriode(this.montrer(periode));
  }
}
