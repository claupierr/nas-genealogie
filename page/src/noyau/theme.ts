// Mode clair ou sombre : posé sur <html> par public/theme.js, avant le premier affichage. Ici, le lire, le suivre et en changer.
export const estSombre = () => document.documentElement.dataset.theme === 'sombre';

// Couleur du thème, par son nom dans css/app.css.
export const couleur = (nom: string) => getComputedStyle(document.documentElement).getPropertyValue(`--${nom}`).trim();

// surTheme() : le thème vient de changer. Rend de quoi ne plus le suivre.
export function suivreTheme(surTheme: () => void) {
  const guet = new MutationObserver(surTheme);
  guet.observe(document.documentElement, { attributeFilter: ['data-theme'] });
  return () => guet.disconnect();
}

export const basculerTheme = () => dispatchEvent(new Event('basculer-theme'));
