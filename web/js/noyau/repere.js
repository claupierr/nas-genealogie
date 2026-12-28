// Passage entre l'écran et une surface déplacée, agrandie et tournée : son origine est en (x, y) dans le cadre, à cette échelle et à cet angle (radians).
export const tourner = (x, y, angle) => [x * Math.cos(angle) - y * Math.sin(angle), x * Math.sin(angle) + y * Math.cos(angle)];

export function versEcran({ x, y, echelle, angle }, px, py) {
  const [dx, dy] = tourner(px, py, angle);
  return [x + dx * echelle, y + dy * echelle];
}

export const versSurface = ({ x, y, echelle, angle }, ex, ey) => tourner((ex - x) / echelle, (ey - y) / echelle, -angle);

// Vue qui met le point (px, py) de la surface en (ex, ey) à l'écran.
export function vueSur([px, py], [ex, ey], echelle, angle) {
  const [dx, dy] = tourner(px, py, angle);
  return { x: ex - dx * echelle, y: ey - dy * echelle, echelle, angle };
}

// Où se trouve un pointeur dans un cadre de la page.
export function placeDans(cadre, { clientX, clientY }) {
  const { left, top } = cadre.getBoundingClientRect();
  return [clientX - left, clientY - top];
}

export const DOIGT = 14;  // pixels autour d'un cercle qui répondent encore à l'appui

// Cercle { x, y, r } le plus proche du point, à `tolerance` près autour de lui, ou null.
export function cercleSous(cercles, x, y, tolerance) {
  let choisi = null, mieux = tolerance;
  for (const c of cercles) {
    const ecart = Math.hypot(c.x - x, c.y - y) - c.r;
    if (ecart < mieux) { mieux = ecart; choisi = c; }
  }
  return choisi;
}

// Le même angle, entre -π et π : le plus court chemin d'un angle à l'autre.
export const auPlusCourt = (angle) => Math.atan2(Math.sin(angle), Math.cos(angle));
