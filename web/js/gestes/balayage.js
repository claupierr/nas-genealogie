// Balayage au doigt entre les onglets, sur le modèle de tracker : le contenu suit le doigt, puis passe à l'écran voisin au-delà d'un seuil
// de distance ou de vitesse ; aux extrémités, il résiste et revient. Toucher un onglet fait aussi entrer l'écran suivant de son côté.
import { limiter } from '../noyau/calcul.js';
import { $, $$ } from '../noyau/dom.js';
import { calme } from '../noyau/mouvement.js';

const CLE = 'genealogie-balayage';                      // sens du passage, pour l'entrée de l'écran suivant
const SEUIL_DISTANCE = 0.25, SEUIL_VITESSE = 0.45;      // part de la largeur ; px/ms
const LENTEUR = 6;                                      // px avant de décider du sens du geste
const EXCLUS = '#arbre, #ciel, #carte, #frise, input, select, [popover], .flottant, .ouvert';  // glisser y a déjà un rôle, ou un volet est posé dessus

// Résistance aux extrémités : le contenu avance de moins en moins.
const elastique = (d, l) => (1 - 1 / (d * 0.55 / l + 1)) * l;

// Une zone qui défile horizontalement garde le geste.
function defileEnTravers(element) {
  for (let e = element; e && e !== document.body; e = e.parentElement) {
    if (e.scrollWidth > e.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(e).overflowX)) return true;
  }
  return false;
}

export function activerBalayage() {
  const onglets = $$('nav a'), courant = onglets.findIndex((a) => a.hasAttribute('aria-current')), racine = document.documentElement, ecran = $('#ecran');
  const largeur = () => ecran.clientWidth || 1;
  let geste = null, parti = false, clicBloque = 0;

  // Les enfants de l'écran, pas l'écran : un volet, en position fixe, se placerait par rapport à un parent déplacé.
  const animer = (images, options) => [...ecran.children].map((e) => e.animate(images, options));
  const style = (transform, opacity) => { for (const e of ecran.children) Object.assign(e.style, { transform, opacity }); };

  // --- Entrée : jouée par css/app.css quand l'écran apparaît ---
  const sens = Number(sessionStorage.getItem(CLE));
  sessionStorage.removeItem(CLE);
  if (sens) {
    racine.style.setProperty('--sens', sens);
    racine.dataset.entree = '';
    ecran.addEventListener('animationend', (e) => { if (e.animationName === 'entree-ecran') delete racine.dataset.entree; });
  }
  for (const [k, a] of onglets.entries()) {
    a.addEventListener('click', (e) => { if (!(e.ctrlKey || e.metaKey || e.shiftKey)) sessionStorage.setItem(CLE, Math.sign(k - courant)); });
  }
  // Page rendue telle quelle par Précédent : tout remettre en place.
  addEventListener('pageshow', (e) => {
    if (!e.persisted) return;
    for (const enfant of ecran.children) for (const a of enfant.getAnimations()) a.cancel();
    style('', '');
    parti = false;
    sessionStorage.removeItem(CLE);
  });

  // --- Geste ---
  const placer = (dx) => {
    const voisin = onglets[courant + (dx < 0 ? 1 : -1)], t = voisin ? dx : Math.sign(dx) * elastique(Math.abs(dx), largeur());
    const opacite = voisin ? 1 - 0.35 * Math.min(1, Math.abs(t) / largeur()) : 1;
    style(`translateX(${t}px)`, opacite);
    return { t, opacite, voisin };
  };

  const revenir = ({ t, opacite, voisin }) => {
    style('', '');
    if (!calme.matches) {
      animer({ transform: [`translateX(${t}px)`, 'none'], opacity: [opacite, 1] },
        voisin ? { duration: 250, easing: 'cubic-bezier(.2, 0, 0, 1)' } : { duration: 420, easing: 'cubic-bezier(.34, 1.45, .64, 1)' });
    }
  };

  const partir = async ({ t, opacite, voisin }, direction) => {
    parti = true;
    sessionStorage.setItem(CLE, direction);
    if (!calme.matches) {
      const but = -direction * largeur(), duration = limiter(Math.abs(but - t) / largeur() * 260, 90, 200);
      await Promise.all(animer({ transform: [`translateX(${t}px)`, `translateX(${but}px)`], opacity: [opacite, 0] },
        { duration, easing: 'cubic-bezier(.3, 0, .8, .15)', fill: 'forwards' }).map((a) => a.finished));
    }
    location.assign(voisin.href);  // lue maintenant : elle porte la personne et les filtres en cours
  };

  document.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' || !e.isPrimary || parti || ecran.hidden || e.target.closest(EXCLUS) || defileEnTravers(e.target)) return;
    geste = { id: e.pointerId, x0: e.clientX, y0: e.clientY, dx: 0, lance: false, traces: [[e.timeStamp, e.clientX]] };
  });
  document.addEventListener('pointermove', (e) => {
    if (e.pointerId !== geste?.id) return;
    const dx = e.clientX - geste.x0, dy = e.clientY - geste.y0;
    if (!geste.lance) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) < LENTEUR) return;
      if (Math.abs(dy) >= Math.abs(dx)) { geste = null; return; }  // défilement vertical
      geste.lance = true;
      geste.x0 += Math.sign(dx) * LENTEUR;                         // pas de saut au démarrage
      document.body.setPointerCapture(e.pointerId);
    }
    geste.dx = e.clientX - geste.x0;
    geste.traces.push([e.timeStamp, e.clientX]);
    while (geste.traces.length > 2 && e.timeStamp - geste.traces[0][0] > 100) geste.traces.shift();
    placer(geste.dx);
  });
  for (const fin of ['pointerup', 'pointercancel']) {
    document.addEventListener(fin, (e) => {
      if (e.pointerId !== geste?.id) return;
      const { dx, lance, traces } = geste;
      geste = null;
      if (!lance) return;
      clicBloque = performance.now() + 400;  // pas de clic là où le doigt s'est posé
      const [t0, x0] = traces[0], [t1, x1] = traces.at(-1), vitesse = t1 > t0 ? (x1 - x0) / (t1 - t0) : 0, place = placer(dx);
      const franchi = Math.abs(dx) > largeur() * SEUIL_DISTANCE || (Math.abs(vitesse) > SEUIL_VITESSE && Math.sign(vitesse) === Math.sign(dx));
      if (fin === 'pointerup' && place.voisin && franchi) partir(place, dx < 0 ? 1 : -1);
      else revenir(place);
    });
  }
  document.addEventListener('click', (e) => { if (performance.now() < clicBloque) { e.stopPropagation(); e.preventDefault(); } }, true);
}
