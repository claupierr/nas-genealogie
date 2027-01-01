// Message passager en bas de l'écran, au premier plan (aussi par-dessus une fenêtre ouverte).
let minuterie: ReturnType<typeof setTimeout> | undefined;

export function signaler(texte: string, erreur = false) {
  const boite = document.getElementById('message')!;
  boite.textContent = texte;
  boite.classList.toggle('erreur', erreur);
  if (boite.matches(':popover-open')) boite.hidePopover();
  boite.showPopover();
  clearTimeout(minuterie);
  minuterie = setTimeout(() => boite.hidePopover(), erreur ? 9000 : 5000);
}

// Fait cette action ; si elle échoue, dit pourquoi à l'écran, puis appelle surEchec. Rend vrai si elle a abouti.
export async function tenter(action: () => unknown, surEchec?: (erreur: Error) => void) {
  try {
    await action();
    return true;
  } catch (erreur) {
    signaler((erreur as Error).message, true);
    surEchec?.(erreur as Error);
    return false;
  }
}
