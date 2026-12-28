// Filtres communs aux écrans : sens de la lignée, branche et période.

// Lignée d'une personne : ses ascendants, sauf demande contraire.
export const SENS = ['ascendants', 'descendants'];
export const lireSens = (adresse) => (adresse.get('sens') === SENS[1] ? SENS[1] : SENS[0]);
export const ecrireSens = (sens) => (sens === SENS[0] ? null : sens);

// Personne dont on montre la lignée : ouvrir la fiche d'une autre ne la change pas.
export const lireFocus = (adresse, centrale) => adresse.get('autour') ?? adresse.get('personne') ?? centrale;

// Année ou branche ; null pour « tout », ou rien.
export const lireEntier = (texte) => (/^\d{1,4}$/.test(texte ?? '') ? Number(texte) : null);

export const ecrireAnnee = (annee) => (annee === null ? 'tout' : String(annee));

export function lireFiltres(adresse) {
  return { branche: lireEntier(adresse.get('branche')), de: lireEntier(adresse.get('de')), a: lireEntier(adresse.get('a')) };
}

// Fait daté d'une personne de cette branche : la période porte sur l'année du fait.
export const faitRetenu = (branche, annee, f) => (f.branche === null || branche === f.branche) && (f.de === null || annee >= f.de) && (f.a === null || annee <= f.a);

// Période : la personne a vécu au moins un an entre les deux bornes. `fin` : son décès, connu ou estimé, ou l'année en cours. Sans aucune date, elle
// n'est retenue que si la période n'a pas de borne.
export function retenue(p, f) {
  if (f.branche !== null && p.branche !== f.branche) return false;
  if (f.de === null && f.a === null) return true;
  return p.naissance !== null && (f.a === null || p.naissance <= f.a) && (f.de === null || p.fin >= f.de);
}
