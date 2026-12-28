// Mouvements du dessin et des panneaux. Tous immédiats si l'appareil demande de réduire les mouvements.
import { TELEPHONE } from '../noyau/adresse.js';
import { limiter } from '../noyau/calcul.js';
import { calme } from '../noyau/mouvement.js';

const REPLI = { duration: 250, easing: 'cubic-bezier(.2, 0, 0, 1)' };      // --moyen et --standard (css/app.css)
const SORTIE = { duration: 250, easing: 'cubic-bezier(.3, 0, .8, .15)' };  // --moyen, accélérée
let image;

// `placer(k)` à chaque image, k allant de 0 à 1 en douceur. Une seule à la fois : la suivante part d'où la précédente s'est arrêtée.
export function animer(placer, duree = 450) {
  cancelAnimationFrame(image);
  if (calme.matches || !duree) { placer(1); return; }
  const debut = performance.now();
  const avancer = (t) => {
    const k = limiter((t - debut) / duree, 0, 1);
    placer(k * k * (3 - 2 * k));
    if (k < 1) image = requestAnimationFrame(avancer);
  };
  placer(0);
  image = requestAnimationFrame(avancer);
}

// Éléments qui quittent un dessin : ils s'effacent sur place, sans plus répondre, puis sont retirés.
export function effacer(elements, duree) {
  const visibles = [];
  for (const e of elements) if (calme.matches || e.matches('.ecartee')) e.remove(); else visibles.push(e);
  const opacites = visibles.map((e) => getComputedStyle(e).opacity);  // toutes lues avant la première écriture : un seul calcul de style
  for (const [k, e] of visibles.entries()) {
    e.classList.remove('en-retrait');  // son opacité, imposée, bloquerait l'effacement
    e.classList.add('partante');
    e.inert = true;
    delete e.dataset.ref;           // une nouvelle carte peut déjà porter cette personne
    e.animate({ opacity: [opacites[k], 0] }, { duration: duree, fill: 'forwards' }).onfinish = () => e.remove();
  }
}

// --- Hauteur : replis et « Voir plus » ---

const replis = new WeakMap();  // élément → { mouvement, ouvrir } en cours

function menerHauteur(element, avant, apres, ouvrir, surFin = () => {}) {
  const mouvement = element.animate({ height: [`${avant}px`, `${apres}px`], overflow: ['clip', 'clip'] }, REPLI);
  replis.set(element, { mouvement, ouvrir });
  mouvement.onfinish = () => { replis.delete(element); surFin(); };
}

// `changer()` modifie le contenu ; la hauteur va de l'ancienne, même en plein mouvement, à la nouvelle.
export function animerHauteur(element, changer) {
  const avant = element.offsetHeight;
  replis.get(element)?.mouvement.cancel();
  changer();
  if (!calme.matches) menerHauteur(element, avant, element.offsetHeight, true);
}

// Tous les <details> de la page, présents ou à venir. Un second appui pendant le mouvement l'inverse. Pas celui de la carte (sources du fond).
export function activerReplis() {
  document.addEventListener('click', (e) => {
    const resume = e.target.closest('summary'), details = resume?.parentElement;
    if (!details || calme.matches || details.closest('.maplibregl-map')) return;
    e.preventDefault();
    const avant = details.offsetHeight, enCours = replis.get(details), ouvrir = enCours ? !enCours.ouvrir : !details.open;
    enCours?.mouvement.cancel();
    details.open = true;  // le contenu reste visible, rogné, jusqu'à la fin de la fermeture
    menerHauteur(details, avant, ouvrir ? details.offsetHeight : resume.offsetHeight, ouvrir, () => { details.open = ouvrir; });
  });
}

// --- Volets (fiche, liste) ---

// Bouton Fermer : au téléphone, le volet redescend avant `action()`, qui le retire. Leur entrée est dans css/app.css.
export async function refermer(volet, action) {
  if (calme.matches || !TELEPHONE.matches) { await action(); return; }
  if (volet.getAnimations().some((a) => a.id === 'sortie')) return;  // second appui pendant la descente
  const sortie = volet.animate({ transform: ['none', 'translateY(100%)'] }, { ...SORTIE, id: 'sortie', fill: 'forwards' });
  await sortie.finished;
  try { await action(); } finally { sortie.cancel(); }
}
