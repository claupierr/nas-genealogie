// Noms écrits sur un dessin, sans chevauchement.

// Étiquettes { places: [[x, y], …], l } (centres possibles et largeur, en pixels), de la plus à la moins importante, et bulles { x, y, r } à ne pas
// couvrir. Rend celles qui trouvent une place libre, avec cette place en x, y.
export function sansCollision(etiquettes, bulles, h) {
  const cases = new Map(), cote = 60, gardees = [];
  const touchees = ([x1, x2, y1, y2]) => {
    const cles = [];
    for (let i = Math.floor(x1 / cote); i <= Math.floor(x2 / cote); i++) for (let j = Math.floor(y1 / cote); j <= Math.floor(y2 / cote); j++) cles.push(`${i},${j}`);
    return cles;
  };
  const occuper = (boite) => { for (const c of touchees(boite)) (cases.get(c) ?? cases.set(c, []).get(c)).push(boite); };
  const libre = ([x1, x2, y1, y2]) => !touchees([x1, x2, y1, y2]).some((c) => cases.get(c)?.some((o) => x1 < o[1] && o[0] < x2 && y1 < o[3] && o[2] < y2));
  for (const { x, y, r } of bulles) occuper([x - r, x + r, y - r, y + r]);
  for (const e of etiquettes) {
    for (const [x, y] of e.places) {
      const boite = [x - e.l / 2 - 1, x + e.l / 2 + 1, y - h / 2, y + h / 2];
      if (!libre(boite)) continue;
      occuper(boite);
      gardees.push({ ...e, x, y });
      break;
    }
  }
  return gardees;
}
