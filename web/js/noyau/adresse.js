// Vue en cours, portée par l'adresse de la page (le bouton Retour la restitue) et transmise d'un écran à l'autre par les onglets.
import { $$ } from './dom.js';

const COMMUNS = ['personne', 'lien', 'branche', 'de', 'a'];  // les autres paramètres ne concernent qu'un écran

// Réglage encore sous le doigt (la frise) : lu comme s'il était dans l'adresse, sans y entrer. Un geste ne compte ainsi que pour un seul Précédent.
let apercu = {};
export const apercevoir = (changements) => { apercu = changements ?? {}; };

function appliquer(parametres, changements) {
  for (const [cle, valeur] of Object.entries(changements)) {
    if (valeur === null || valeur === '') parametres.delete(cle);
    else parametres.set(cle, valeur);
  }
  return parametres;
}

export const lireAdresse = () => appliquer(new URLSearchParams(location.search), apercu);

// Personnes montrées : celles demandées, sinon la lignée directe sur téléphone et toute la famille sur ordinateur.
export const TELEPHONE = matchMedia('(max-width: 759px)');
export const lirePerimetre = () => lireAdresse().get('perimetre') ?? (TELEPHONE.matches ? 'directe' : 'famille');

// Les liens <a data-page="…"> mènent à un autre écran sans changer de personne ni de filtres.
function actualiserLiens() {
  const actuels = lireAdresse(), parametres = new URLSearchParams(COMMUNS.filter((c) => actuels.has(c)).map((c) => [c, actuels.get(c)]));
  for (const a of $$('a[data-page]')) a.href = `${a.dataset.page}${parametres.size ? `?${parametres}` : ''}`;
}

// changements : { parametre: valeur, ou null pour le retirer }
export function changerAdresse(changements) {
  apercevoir(null);
  const parametres = lireAdresse(), avant = parametres.toString();
  appliquer(parametres, changements);
  if (parametres.toString() === avant) return;
  history.pushState(null, '', parametres.size ? `?${parametres}` : location.pathname);
  actualiserLiens();
}

// surRetour() : boutons Précédent et Suivant du navigateur.
export function suivreRetour(surRetour) {
  window.addEventListener('popstate', () => { apercevoir(null); actualiserLiens(); surRetour(); });
  actualiserLiens();
}
