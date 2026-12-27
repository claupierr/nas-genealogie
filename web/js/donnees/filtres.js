// Filtres communs aux écrans : sens de la lignée, branche et période.

// Lignée d'une personne : ses ascendants, sauf demande contraire.
export const SENS = ['ascendants', 'descendants'];
export const lireSens = (adresse) => (adresse.get('sens') === SENS[1] ? SENS[1] : SENS[0]);

const entier = (texte) => (/^\d{1,4}$/.test(texte ?? '') ? Number(texte) : null);

// Année dans l'adresse ou la session : « tout » s'il n'y a pas de limite.
export const lireAnnee = entier;
export const ecrireAnnee = (annee) => (annee === null ? 'tout' : String(annee));

export function lireFiltres(adresse) {
  return { branche: entier(adresse.get('branche')), de: lireAnnee(adresse.get('de')), a: lireAnnee(adresse.get('a')) };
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
