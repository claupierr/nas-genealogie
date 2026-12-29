// Vue en cours, portée par l'adresse de la page (le bouton Retour la restitue) et transmise d'un écran à l'autre par les onglets. Ce que l'adresse
// ne dit pas à l'ouverture d'un écran vient de la session ; ce qui y change ensuite y est retenu.
import { fermerSession, ouvrirSession, retenir, session } from './session.ts';
import type { ValeursSession } from './session.ts';

export type Changements = Record<string, string | number | null>;
export interface Ici { chemin: string; recherche: string; arrivee: number }  // arrivee : change à chaque arrivée sur un écran, même le même

const COMMUNS = ['personne', 'lien', 'branche', 'de', 'a'];  // les autres paramètres ne concernent qu'un écran
const RETENUS = ['personne', 'sens', 'population', 'branche', 'de', 'a', 'sexe', 'perimetre', 'cousins', 'mode', 'faits', 'prenoms'];  // comme stockage/session.rs

const abonnes = new Set<() => void>();
export function suivreAdresse(surChange: () => void) {
  abonnes.add(surChange);
  return () => { abonnes.delete(surChange); };
}
const publier = () => { for (const surChange of [...abonnes]) surChange(); };

let ici: Ici = { chemin: '', recherche: '', arrivee: 0 };
export const lireIci = () => ici;
function situer(arrivee = false) {
  ici = { chemin: location.pathname, recherche: location.search, arrivee: ici.arrivee + Number(arrivee) };
}

// Réglage encore sous le doigt (la frise) : lu comme s'il était dans l'adresse, sans y entrer. Un geste ne compte ainsi que pour un seul Précédent.
let apercu: Changements = {};
export function apercevoir(changements: Changements | null) {
  apercu = changements ?? {};
  publier();
}

function appliquer(parametres: URLSearchParams, changements: Changements) {
  for (const [cle, valeur] of Object.entries(changements)) {
    if (valeur === null || valeur === '') parametres.delete(cle);
    else parametres.set(cle, String(valeur));
  }
  return parametres;
}

export const lireRetenue = () => new URLSearchParams(location.search);           // sans l'aperçu
export const lireAdresse = () => appliquer(lireRetenue(), apercu);

export const TELEPHONE = matchMedia('(max-width: 759px)');
export const TELEPHONE_DROIT = matchMedia('(max-width: 759px) and (orientation: portrait)');  // comme css/app.css

const composer = (chemin: string, parametres: URLSearchParams) => `${chemin}${parametres.size ? `?${parametres}` : ''}`;

// Adresse d'un autre écran, sans changer de personne ni de filtres.
export function adresseEcran(chemin: string) {
  const actuels = lireRetenue();
  return composer(chemin, new URLSearchParams(COMMUNS.filter((c) => actuels.has(c)).map((c) => [c, actuels.get(c)!])));
}

function garder() {
  const actuels = lireRetenue();
  retenir(Object.fromEntries(RETENUS.map((c) => [c, actuels.get(c)])));
}

// recue : la session du serveur. À appeler à l'arrivée sur un écran à onglets, avant toute lecture de l'adresse.
export function reprendreSession(recue: ValeursSession) {
  ouvrirSession(recue);
  const actuels = lireRetenue();
  changerAdresse(Object.fromEntries(RETENUS.filter((c) => !actuels.has(c)).map((c) => [c, session[c] ?? null])), true);
  garder();
}

// changements : { parametre: valeur, ou null pour le retirer } ; remplacer : Précédent ne revient pas à l'adresse d'avant.
export function changerAdresse(changements: Changements, remplacer = false) {
  const parametres = lireRetenue(), avant = parametres.toString(), oubli = Object.keys(apercu).length > 0;
  apercu = {};
  if (appliquer(parametres, changements).toString() !== avant) {
    history[remplacer ? 'replaceState' : 'pushState'](null, '', composer(location.pathname, parametres));
    situer();
    garder();
  } else if (!oubli) return;
  publier();
}

// Autre écran, ou le même repris depuis le début.
export function allerA(adresse: string, remplacer = false) {
  fermerSession();
  apercu = {};
  history[remplacer ? 'replaceState' : 'pushState'](null, '', adresse);
  situer(true);
  publier();
}

// À appeler une fois, avant le premier affichage : boutons Précédent et Suivant du navigateur.
export function suivreNavigateur() {
  situer();
  addEventListener('popstate', () => {
    const ailleurs = location.pathname !== ici.chemin;
    apercu = {};
    situer(ailleurs);
    if (ailleurs) fermerSession(); else garder();
    publier();
  });
}
