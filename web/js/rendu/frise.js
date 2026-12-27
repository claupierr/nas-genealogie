// Frise de la période, en bas des quatre écrans, sur une seule ligne : année de début, piste à deux poignées, année de fin. Rien au-dessus.
// Repliée, elle devient une pastille qui dit la période.
import { creer } from '../noyau/dom.js';
import { TELEPHONE } from '../noyau/adresse.js';
import { picto } from '../noyau/pictos.js';
import { deplacer, ecrire, etendue, libelle, part, viser } from '../donnees/periode.js';
import { suivrePiste } from '../gestes/frise.js';

const CLE = 'genealogie-frise';              // ouverte ou repliée, propre au navigateur, commune aux écrans
const MARGE = 14;                            // pixels de la plage qui reviennent encore aux poignées
const SANS_DATES = { premiere: 1500, debut: 1500 };

export class Frise {
  #periode = { de: null, a: null };
  #depart = null;   // période au début du geste
  #image = null;    // aperçu demandé pour la prochaine image

  // annees : { premiere, debut } (/api/etat) ; surApercu(periode) : pendant le geste, null s'il est abandonné ; surPeriode(periode) : au
  // relâchement.
  constructor(element, { annees, surApercu, surPeriode }) {
    const { premiere, debut } = annees ?? SANS_DATES, derniere = new Date().getFullYear();
    Object.assign(this, { element, surApercu, surPeriode, echelle: [Math.min(debut, derniere - 1), derniere] });
    const champ = (partie, titre, placeholder) => creer('input', { type: 'number', id: `filtre-${partie}`, min: 0, max: 2100, placeholder, title: titre, ariaLabel: titre,
      onchange: ({ target }) => this.#finir(ecrire(partie, target.value === '' ? null : Math.max(0, Math.min(2100, Math.round(Number(target.value)))), this.#periode)) });
    const poignee = (partie, titre) => {
      const e = creer('span', { className: partie, tabIndex: 0, role: 'slider', ariaLabel: titre, dataset: { partie } });
      [e.ariaValueMin, e.ariaValueMax] = this.echelle;
      return e;
    };
    this.champs = { de: champ('de', 'À partir de l’année', premiere), a: champ('a', 'Jusqu’à l’année', derniere) };
    this.poignees = { plage: poignee('plage', 'Déplacer la période'), de: poignee('de', 'Début de la période'),
      a: poignee('a', 'Fin de la période') };
    this.piste = creer('div', { className: 'piste' }, ...Object.values(this.poignees));
    element.replaceChildren(this.champs.de, this.piste, this.champs.a);
    this.#rendreRepliable();
    this.#suivre();
    this.#placer();
  }

  // Période de l'adresse.
  montrer(periode) {
    this.#depart = null;
    this.#periode = periode;
    this.#placer();
  }

  #placer() {
    const p = this.#periode, [debut, fin] = etendue(p, this.echelle), texte = libelle(p), pleine = p.de === null && p.a === null;
    this.piste.style.setProperty('--de', part(debut, this.echelle));
    this.piste.style.setProperty('--a', part(fin, this.echelle));
    this.element.classList.toggle('active', !pleine);
    for (const c of ['de', 'a']) this.champs[c].value = p[c] ?? '';
    this.poignees.de.ariaValueNow = debut;
    this.poignees.a.ariaValueNow = fin;
    Object.assign(this.poignees.plage, { ariaValueNow: debut, ariaValueText: texte });
    this.pastille.lastChild.textContent = texte;
  }

  // --- Gestes ---

  #suivre() {
    const mesures = () => { const bout = parseFloat(getComputedStyle(this.piste).getPropertyValue('--bout')); return { bout, largeur: this.piste.clientWidth - 2 * bout }; };
    const bouger = (partie, ecart) => {
      this.#periode = deplacer(partie, this.#depart ??= this.#periode, ecart, this.echelle);
      this.#placer();
      this.#image ??= requestAnimationFrame(() => { this.#image = null; this.surApercu(this.#periode); });
    };
    suivrePiste(this.piste, {
      viser: (x) => {
        const { bout, largeur } = mesures(), [debut, fin] = etendue(this.#periode, this.echelle).map((a) => bout + part(a, this.echelle) * largeur);
        return viser(x, debut, fin, MARGE);
      },
      surPrise: () => this.piste.classList.add('tenue'),
      surGlisse: (partie, dx) => {
        const [min, max] = this.echelle;
        bouger(partie, Math.round(dx / mesures().largeur * (max - min)));
      },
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
    this.montrer(periode);
    this.surPeriode(periode);
  }

  // --- Repli ---

  #rendreRepliable() {
    this.pastille = creer('button', { type: 'button', className: 'contour', id: 'deplier-frise', title: 'Choisir la période', onclick: () => this.#plier(false, true) }, picto('calendrier'), creer('span'));
    this.replier = creer('button', { type: 'button', className: 'rond', id: 'replier-frise', title: 'Replier la frise', ariaLabel: 'Replier la frise', onclick: () => this.#plier(true, true) }, picto('replier'));
    this.element.append(this.replier, this.pastille);
    const choix = localStorage.getItem(CLE);
    this.#plier(choix ? choix === 'repliee' : TELEPHONE.matches);
  }

  #plier(repliee, choisi = false) {
    this.element.classList.toggle('repliee', repliee);
    if (!choisi) return;
    localStorage.setItem(CLE, repliee ? 'repliee' : 'ouverte');
    (repliee ? this.pastille : this.replier).focus({ preventScroll: true });
  }
}
