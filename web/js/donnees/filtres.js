// Filtres communs aux écrans : branche et période. Une personne écartée reste à sa place, estompée.
export function lireFiltres(adresse) {
  const entier = (cle) => (/^\d{1,4}$/.test(adresse.get(cle) ?? '') ? Number(adresse.get(cle)) : null);
  return { branche: entier('branche'), de: entier('de'), a: entier('a') };
}

// Fait daté d'une personne de cette branche : la période porte sur l'année du fait.
export const faitRetenu = (branche, annee, f) => (f.branche === null || branche === f.branche) && (f.de === null || annee >= f.de) && (f.a === null || annee <= f.a);

// Période : la personne a vécu au moins un an entre les deux bornes. `fin` : son décès, connu ou estimé ; à défaut, sa naissance.
export function retenue(p, f) {
  if (f.branche !== null && p.branche !== f.branche) return false;
  if (f.de === null && f.a === null) return true;
  return p.naissance !== null && (f.a === null || p.naissance <= f.a) && (f.de === null || (p.fin ?? p.deces ?? p.naissance) >= f.de);
}
