// Textes écrits sur un dessin, sans chevauchement.

// Étiquettes { versions: [{ places: [[x, y], …], l, h, … }, …] } (centres possibles, largeur et hauteur, en pixels ; de la plus complète à la plus courte), de
// la plus à la moins importante, et bulles { x, y, r } à ne pas couvrir. Rend la première version de chacune qui trouve une place libre, avec cette
// place en x, y.
export function sansCollision(etiquettes, bulles) {
  const cases = new Map(), cote = 60, gardees = [];
  const touchees = ([x1, x2, y1, y2]) => {
    const cles = [];
    for (let i = Math.floor(x1 / cote); i <= Math.floor(x2 / cote); i++) for (let j = Math.floor(y1 / cote); j <= Math.floor(y2 / cote); j++) cles.push(`${i},${j}`);
    return cles;
  };
  const occuper = (boite) => { for (const c of touchees(boite)) (cases.get(c) ?? cases.set(c, []).get(c)).push(boite); };
  const libre = (boite) => !touchees(boite).some((c) => cases.get(c)?.some((o) => boite[0] < o[1] && o[0] < boite[1] && boite[2] < o[3] && o[2] < boite[3]));
  const placer = (version) => {
    for (const [x, y] of version.places) {
      const boite = [x - version.l / 2 - 1, x + version.l / 2 + 1, y - version.h / 2, y + version.h / 2];
      if (!libre(boite)) continue;
      occuper(boite);
      gardees.push({ ...version, x, y });
      return true;
    }
    return false;
  };
  for (const { x, y, r } of bulles) occuper([x - r, x + r, y - r, y + r]);
  for (const { versions } of etiquettes) versions.some(placer);
  return gardees;
}
