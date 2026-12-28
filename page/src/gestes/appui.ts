// Double appui du doigt. Le premier est retenu le temps de savoir si un second le suit : sinon il agirait (choisir une personne) avant le zoom.
// La souris n'attend pas : elle a la molette.
const DELAI = 250;  // ms entre les deux appuis
const ECART = 40;   // px : un doigt ne retombe pas exactement au même endroit

export class DoubleAppui {
  selecteur: string;
  doigt = false;
  retenu: { x: number; y: number; minuterie?: ReturnType<typeof setTimeout> } | null = null;

  // selecteur : ce qui répond au double appui ; ailleurs (boutons posés sur la surface), un appui agit aussitôt
  constructor(selecteur: string) {
    this.selecteur = selecteur;
  }

  // À chaque doigt posé : vrai s'il suit de près un appui, qui est alors abandonné.
  suit(e: PointerEvent) {
    this.doigt = e.pointerType !== 'mouse';
    const { retenu } = this;
    if (!retenu || !(e.target as Element).closest(this.selecteur) || Math.hypot(e.clientX - retenu.x, e.clientY - retenu.y) > ECART) return false;
    clearTimeout(retenu.minuterie);
    this.retenu = null;
    return true;
  }

  // Clic du doigt : rejoué après le délai, par un clic de script, que la vue laisse passer.
  retenir(e: MouseEvent) {
    if (!this.doigt || !(e.target as Element).closest(this.selecteur)) return;
    e.stopPropagation();
    e.preventDefault();
    const { target, clientX, clientY } = e, retenu: NonNullable<DoubleAppui['retenu']> = { x: clientX, y: clientY };
    retenu.minuterie = setTimeout(() => {
      if (this.retenu === retenu) this.retenu = null;
      target!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX, clientY }));
    }, DELAI);
    this.retenu = retenu;
  }
}
