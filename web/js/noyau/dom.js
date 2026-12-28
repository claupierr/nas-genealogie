// Outils DOM. Tout texte venu des fichiers passe par `creer` (textContent) : jamais de HTML assemblé.
export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];

// Boutons d'un même choix, marqués `data-<cle>="valeur"` : surAppui(cle, action) les branche, enfoncer(cle, actif) montre ceux dont actif(valeur) est vrai.
export const surAppui = (cle, action) => { for (const b of $$(`[data-${cle}]`)) b.onclick = () => action(b.dataset[cle]); };
export const enfoncer = (cle, actif) => { for (const b of $$(`[data-${cle}]`)) b.setAttribute('aria-pressed', actif(b.dataset[cle])); };

// Élément avec ses propriétés (className, type, onclick…), ses attributs `data-*` (dataset) et ses enfants (null ignorés).
export function creer(balise, { dataset = {}, ...proprietes } = {}, ...enfants) {
  const e = Object.assign(document.createElement(balise), proprietes);
  Object.assign(e.dataset, dataset);
  e.append(...enfants.flat().filter((x) => x !== null && x !== undefined && x !== false));
  return e;
}

const SVG = 'http://www.w3.org/2000/svg';

export function creerSvg(balise, attributs = {}, ...enfants) {
  const e = document.createElementNS(SVG, balise);
  for (const [cle, valeur] of Object.entries(attributs)) e.setAttribute(cle, valeur);
  e.append(...enfants);
  return e;
}
