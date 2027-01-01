// Mouvement : préférence de l'appareil, et onde au toucher (modèle de tracker). Durées et courbes : css/app.css.
export const calme = matchMedia('(prefers-reduced-motion: reduce)');

// Mêmes éléments que dans css/app.css, qui y rogne l'onde. Pas les cartes de l’arbre : leur repère « ×n » déborde.
const ONDULABLES = 'nav :is(a, button), .rond, .pastille-plan, .choix-plan, .plein, .contour, .segments button, .vues button, .proche, .lieu, .ligne-n, button.jeton, button.pastille, .flottant li button';

// Un cercle s'étend depuis le point d'appui, puis s'efface au relâchement. Un seul écouteur pour toute la page.
export function activerOndulations() {
  document.addEventListener('pointerdown', (e) => {
    const cible = (e.target as Element).closest(ONDULABLES);
    if (e.button || calme.matches || !cible || cible.matches(':disabled')) return;
    const r = cible.getBoundingClientRect(), taille = 2 * Math.hypot(r.width, r.height), onde = document.createElement('span');
    onde.className = 'onde';
    onde.setAttribute('aria-hidden', 'true');
    Object.assign(onde.style, { width: `${taille}px`, height: `${taille}px`, left: `${e.clientX - r.left - taille / 2}px`, top: `${e.clientY - r.top - taille / 2}px` });
    cible.append(onde);
    const effacer = () => {
      for (const fin of ['pointerup', 'pointercancel']) removeEventListener(fin, effacer);
      onde.classList.add('fin');
      setTimeout(() => onde.remove(), 300);
    };
    for (const fin of ['pointerup', 'pointercancel']) addEventListener(fin, effacer);
  }, { capture: true, passive: true });
}
