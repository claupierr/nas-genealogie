// Piste de la frise : glisser à la souris ou au doigt, et clavier. Ne connaît ni années ni période : la frise (rendu/frise.js) les en déduit.
const PAS = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -10, PageUp: 10, Home: -Infinity, End: Infinity };
const EN_COLONNE = { ArrowDown: 1, ArrowUp: -1, PageDown: 10, PageUp: -10 };  // le plus ancien est en haut : la touche suit la poignée

// enColonne() : la piste est verticale ; viser(x) : partie saisie à cet endroit de la piste ; surPrise() ; surGlisse(partie, dx) : depuis la prise ;
// surTouche(partie, ecart) : années demandées au clavier ; surFin(abouti) : geste ou touche relâchés, faux s'il est interrompu.
export function suivrePiste(piste, { enColonne, viser, surPrise, surGlisse, surTouche, surFin }) {
  let geste = null, touche = false;
  const place = (e) => { const b = piste.getBoundingClientRect(); return enColonne() ? e.clientY - b.top : e.clientX - b.left; };

  piste.addEventListener('pointerdown', (e) => {
    if (e.button || !e.isPrimary || geste) return;
    const x = place(e), partie = viser(x);
    geste = { id: e.pointerId, partie, x };
    piste.setPointerCapture(e.pointerId);
    piste.querySelector(`[data-partie="${partie}"]`)?.focus({ preventScroll: true });  // les flèches prennent la suite
    surPrise();
  });
  piste.addEventListener('pointermove', (e) => { if (e.pointerId === geste?.id) surGlisse(geste.partie, place(e) - geste.x); });
  for (const fin of ['pointerup', 'pointercancel']) {
    piste.addEventListener(fin, (e) => {
      if (e.pointerId !== geste?.id) return;
      geste = null;
      surFin(fin === 'pointerup');
    });
  }

  const relacher = () => { if (touche) { touche = false; surFin(true); } };
  piste.addEventListener('keydown', (e) => {
    const { partie } = e.target.dataset;
    if (geste || !partie || !(e.key in PAS) || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    touche = true;
    surTouche(partie, (enColonne() && EN_COLONNE[e.key]) || PAS[e.key]);
  });
  piste.addEventListener('keyup', relacher);
  piste.addEventListener('focusout', relacher);
}
