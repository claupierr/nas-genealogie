// Élan d'une surface lâchée en plein glissé : elle garde sa vitesse, puis ralentit jusqu'à s'arrêter. Calculs seuls, sans page.
const MEMOIRE = 100;            // ms : la vitesse est celle de la fin du geste ; un doigt arrêté avant de se lever ne lance rien
const DUREE_MIN = 8;            // ms : en deçà, la mesure n'a pas de sens
const LENTE = 0.1, VIVE = 3;    // px/ms : trop lente pour lancer ; plafond
const FREIN = 325;              // ms : la vitesse est divisée par e à chaque fois

// traces : [instant, x, y] du geste ; t : instant du lâcher. Renvoie [vx, vy] en px/ms, nulle si le geste était fini.
export function vitesse(traces: number[][], t: number): [number, number] {
  const recentes = traces.filter(([instant]) => t - instant <= MEMOIRE), debut = recentes[0], fin = recentes.at(-1)!;
  if (recentes.length < 2 || t - debut[0] < DUREE_MIN) return [0, 0];
  const v = [1, 2].map((k) => (fin[k] - debut[k]) / (t - debut[0])), norme = Math.hypot(...v);
  return norme < LENTE ? [0, 0] : [v[0] * Math.min(1, VIVE / norme), v[1] * Math.min(1, VIVE / norme)];
}

// Course qui part à la vitesse v : { dx, dy } au bout, a(ms) → part parcourue (0 à 1). `convient(dx, dy)` : faux si on ne peut pas s'arrêter là ;
// la course est alors raccourcie, et freine plus court, sans à-coup. Null s'il n'y a nulle part où aller.
export function course([vx, vy]: number[], convient: (dx: number, dy: number) => boolean) {
  for (let part = 1; part > 0.05; part -= 0.1) {
    const frein = FREIN * part, dx = vx * frein, dy = vy * frein;
    if ((dx || dy) && convient(dx, dy)) return { dx, dy, a: (ms: number) => 1 - Math.exp(-ms / frein) };
  }
  return null;
}
