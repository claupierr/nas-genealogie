// Vue en cours, portée par l'adresse de la page (le bouton Retour la restitue) et transmise d'un écran à l'autre par les onglets. Ce que l'adresse
// ne dit pas à l'ouverture vient de la session ; ce qui y change ensuite y est retenu.
import { $$ } from './dom.js';
import { ouvrirSession, retenir, session } from './session.js';

const COMMUNS = ['personne', 'lien', 'branche', 'de', 'a'];  // les autres paramètres ne concernent qu'un écran
const RETENUS = ['personne', 'sens', 'branche', 'de', 'a', 'sexe', 'perimetre', 'mode', 'faits', 'prenoms'];  // comme stockage/session.py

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
export const TELEPHONE_DROIT = matchMedia('(max-width: 759px) and (orientation: portrait)');  // comme css/app.css
export const lirePerimetre = () => lireAdresse().get('perimetre') ?? (TELEPHONE.matches ? 'directe' : 'famille');

// Les liens <a data-page="…"> mènent à un autre écran sans changer de personne ni de filtres.
function actualiserLiens() {
  const actuels = lireAdresse(), parametres = new URLSearchParams(COMMUNS.filter((c) => actuels.has(c)).map((c) => [c, actuels.get(c)]));
  for (const a of $$('a[data-page]')) a.href = `${a.dataset.page}${parametres.size ? `?${parametres}` : ''}`;
}

function suivre() {
  const actuels = lireAdresse();
  actualiserLiens();
  retenir(Object.fromEntries(RETENUS.map((c) => [c, actuels.get(c)])));
}

// recue : la session du serveur. À appeler avant toute lecture de l'adresse.
export function reprendreSession(recue, signalerErreur) {
  ouvrirSession(recue, signalerErreur);
  const actuels = lireAdresse();
  changerAdresse(Object.fromEntries(RETENUS.filter((c) => !actuels.has(c)).map((c) => [c, session[c] ?? null])), true);
  suivre();
}

// changements : { parametre: valeur, ou null pour le retirer } ; remplacer : Précédent ne revient pas à l'adresse d'avant.
export function changerAdresse(changements, remplacer = false) {
  apercevoir(null);
  const parametres = lireAdresse(), avant = parametres.toString();
  appliquer(parametres, changements);
  if (parametres.toString() === avant) return;
  history[remplacer ? 'replaceState' : 'pushState'](null, '', parametres.size ? `?${parametres}` : location.pathname);
  suivre();
}

// surRetour() : boutons Précédent et Suivant du navigateur.
export function suivreRetour(surRetour) {
  window.addEventListener('popstate', () => { apercevoir(null); suivre(); surRetour(); });
  actualiserLiens();
}
