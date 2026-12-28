// Outils DOM des dessins, hors de React. Tout texte venu des fichiers passe par `creer` (textContent) : jamais de HTML assemblé.
export const $ = <E extends HTMLElement = HTMLElement>(s: string, el: ParentNode = document) => el.querySelector<E>(s);
export const $$ = <E extends HTMLElement = HTMLElement>(s: string, el: ParentNode = document) => [...el.querySelectorAll<E>(s)];

type Proprietes<B extends keyof HTMLElementTagNameMap> = Partial<Omit<HTMLElementTagNameMap[B], 'dataset' | 'style'>> & { dataset?: Record<string, string> };

// Élément avec ses propriétés (className, type, onclick…), ses attributs `data-*` (dataset) et ses enfants.
export function creer<B extends keyof HTMLElementTagNameMap>(balise: B, { dataset = {}, ...proprietes }: Proprietes<B> = {}, ...enfants: (Node | string)[]) {
  const e = Object.assign(document.createElement(balise), proprietes);
  Object.assign(e.dataset, dataset);
  e.append(...enfants);
  return e;
}
