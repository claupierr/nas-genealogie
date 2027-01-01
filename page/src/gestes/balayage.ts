// Balayage au doigt entre les onglets, sur le modèle de tracker : le contenu suit le doigt, puis passe à l'écran voisin au-delà d'un seuil
// de distance ou de vitesse ; aux extrémités, il résiste et revient. Toucher un onglet fait aussi entrer l'écran suivant de son côté.
import { limiter } from '../noyau/calcul.ts';
import { $ } from '../noyau/dom.ts';
import { calme } from '../noyau/mouvement.ts';

const SEUIL_DISTANCE = 0.25, SEUIL_VITESSE = 0.45;      // part de la largeur ; px/ms
const LENTEUR = 6;                                      // px avant de décider du sens du geste
const EXCLUS = '.page-plan #ecran, #carte, #frise, input, select, [popover], .flottant, .ouvert';  // glisser y a déjà un rôle, ou un volet est posé dessus

interface Place { t: number; opacite: number; voisin: boolean }

// Résistance aux extrémités : le contenu avance de moins en moins.
const elastique = (d: number, l: number) => (1 - 1 / (d * 0.55 / l + 1)) * l;

// Une zone qui défile horizontalement garde le geste.
function defileEnTravers(element: Element | null) {
  for (let e = element; e && e !== document.body; e = e.parentElement) {
    if (e.scrollWidth > e.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(e).overflowX)) return true;
  }
  return false;
}

// --- Entrée : jouée par css/app.css quand l'écran apparaît ---
let sens = 0;  // du passage en cours, pour l'entrée de l'écran suivant
export const annoncerPassage = (direction: number) => { sens = direction; };

export function entrer() {
  const racine = document.documentElement;
  if (sens) {
    racine.style.setProperty('--sens', String(sens));
    racine.dataset.entree = '';
  } else delete racine.dataset.entree;
  sens = 0;
}

// --- Geste ---
// estVoisin(direction) : il y a un écran de ce côté (1 : le suivant, -1 : le précédent) ; passer(direction) : y aller. Rend de quoi ne plus suivre le doigt.
export function activerBalayage(estVoisin: (direction: number) => boolean, passer: (direction: number) => void) {
  const fermeture = new AbortController(), { signal } = fermeture, enfants = () => ([...($('#ecran')?.children ?? [])] as HTMLElement[]).flatMap((e) => (e.matches('.colonne-plan') ? [...e.children] as HTMLElement[] : [e]));
  const largeur = () => $('#ecran')?.clientWidth || 1;
  let geste: { id: number; x0: number; y0: number; dx: number; lance: boolean; traces: [number, number][] } | null = null, parti = false, clicBloque = 0;

  // Les enfants de l'écran, pas l'écran : un volet, en position fixe, se placerait par rapport à un parent déplacé.
  const animer = (images: PropertyIndexedKeyframes, options: KeyframeAnimationOptions) => enfants().map((e) => e.animate(images, options));
  const style = (transform: string, opacity: string) => { for (const e of enfants()) Object.assign(e.style, { transform, opacity }); };

  const placer = (dx: number): Place => {
    const voisin = estVoisin(dx < 0 ? 1 : -1), t = voisin ? dx : Math.sign(dx) * elastique(Math.abs(dx), largeur());
    const opacite = voisin ? 1 - 0.35 * Math.min(1, Math.abs(t) / largeur()) : 1;
    style(`translateX(${t}px)`, String(opacite));
    return { t, opacite, voisin };
  };

  const revenir = ({ t, opacite, voisin }: Place) => {
    style('', '');
    if (!calme.matches) {
      animer({ transform: [`translateX(${t}px)`, 'none'], opacity: [String(opacite), '1'] },
        voisin ? { duration: 250, easing: 'cubic-bezier(.2, 0, 0, 1)' } : { duration: 420, easing: 'cubic-bezier(.34, 1.45, .64, 1)' });
    }
  };

  const partir = async ({ t, opacite }: Place, direction: number) => {
    parti = true;
    if (!calme.matches) {
      const but = -direction * largeur(), duration = limiter(Math.abs(but - t) / largeur() * 260, 90, 200);
      await Promise.all(animer({ transform: [`translateX(${t}px)`, `translateX(${but}px)`], opacity: [String(opacite), '0'] },
        { duration, easing: 'cubic-bezier(.3, 0, .8, .15)', fill: 'forwards' }).map((a) => a.finished));
    }
    if (signal.aborted) return;  // un autre écran a été ouvert entre-temps
    annoncerPassage(direction);
    passer(direction);
  };

  document.addEventListener('pointerdown', (e) => {
    const cible = e.target as Element;
    if (e.pointerType === 'mouse' || !e.isPrimary || parti || !$('#ecran') || cible.closest(EXCLUS) || defileEnTravers(cible)) return;
    geste = { id: e.pointerId, x0: e.clientX, y0: e.clientY, dx: 0, lance: false, traces: [[e.timeStamp, e.clientX]] };
  }, { signal });
  document.addEventListener('pointermove', (e) => {
    if (!geste || e.pointerId !== geste.id) return;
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
  }, { signal });
  for (const fin of ['pointerup', 'pointercancel'] as const) {
    document.addEventListener(fin, (e) => {
      if (!geste || e.pointerId !== geste.id) return;
      const { dx, lance, traces } = geste;
      geste = null;
      if (!lance) return;
      clicBloque = performance.now() + 400;  // pas de clic là où le doigt s'est posé
      const [t0, x0] = traces[0], [t1, x1] = traces.at(-1)!, vitesse = t1 > t0 ? (x1 - x0) / (t1 - t0) : 0, place = placer(dx);
      const franchi = Math.abs(dx) > largeur() * SEUIL_DISTANCE || (Math.abs(vitesse) > SEUIL_VITESSE && Math.sign(vitesse) === Math.sign(dx));
      if (fin === 'pointerup' && place.voisin && franchi) void partir(place, dx < 0 ? 1 : -1);
      else revenir(place);
    }, { signal });
  }
  document.addEventListener('click', (e) => { if (performance.now() < clicBloque) { e.stopPropagation(); e.preventDefault(); } }, { capture: true, signal });
  document.addEventListener('animationend', (e) => { if (e.animationName === 'entree-ecran') delete document.documentElement.dataset.entree; }, { signal });
  return () => fermeture.abort();
}
