// Statistiques sans page : cartes et leurs vues, phrases, listes qu'ouvre un nombre.
import { enTitre } from '../noyau/format.js';

const ANS_PAR_TRANCHE = 25;
export const somme = (n) => n.reduce((a, b) => a + b, 0);
export const periode = (tranche, cetteAnnee = new Date().getFullYear()) => (tranche + ANS_PAR_TRANCHE > cetteAnnee ? `depuis ${tranche}` : `${tranche} – ${tranche + ANS_PAR_TRANCHE - 1}`);

// Une phrase mêle du texte et des nombres à ouvrir : `differents` (toutes les valeurs), `connus` (éléments renseignés), `base` (éléments concernés).
const [DIFFERENTS, CONNUS, BASE] = ['differents', 'connus', 'base'].map((nombre) => ({ nombre }));
const connus = (quoi) => [`${quoi} pour `, CONNUS, ' personnes sur ', BASE];
const varies = (quoi) => [DIFFERENTS, ` différents, ${quoi} pour `, CONNUS, ' personnes sur ', BASE];
const recu = (quoi) => [CONNUS, ' personnes sur ', BASE, ` ont ${quoi} d’un parent ou d’un grand-parent`];

// vue : { nom, phrase, blocs: [{ mesure, titre, forme }] } ; forme : 'periodes' (la première valeur de chaque période), 'anciennete' (première apparition), sinon les plus fréquentes.
export const CARTES = [
  { titre: 'Prénoms', picto: 'prenom', ecritures: 'prenoms', option: true, vues: [
    { nom: 'Les plus portés', phrase: varies('connus'), blocs: [{ mesure: 'prenoms' }] },
    { nom: 'Par période', phrase: varies('connus'), blocs: [{ mesure: 'prenoms', forme: 'periodes' }] },
    { nom: 'Transmis', phrase: recu('le prénom'), blocs: [{ mesure: 'transmis_de', titre: 'Reçu' }, { mesure: 'transmis', titre: 'Les plus transmis' }] }] },
  { titre: 'Noms de famille', picto: 'nom', ecritures: 'noms', vues: [
    { nom: 'Les plus fréquents', phrase: varies('connus'), blocs: [{ mesure: 'noms' }] },
    { nom: 'Les plus anciens', phrase: varies('connus'), blocs: [{ mesure: 'noms', forme: 'anciennete' }] },
    { nom: 'Par période', phrase: varies('connus'), blocs: [{ mesure: 'noms', forme: 'periodes' }] }] },
  { titre: 'Professions', picto: 'metier', ecritures: 'metiers', note: 'Une personne qui a exercé plusieurs métiers compte dans chacun.', vues: [
    { nom: 'Les plus fréquentes', phrase: varies('connus'), blocs: [{ mesure: 'metiers' }] },
    { nom: 'Par domaine', phrase: connus('Profession connue'), blocs: [{ mesure: 'domaines' }] },
    { nom: 'Par période', phrase: varies('connus'), blocs: [{ mesure: 'metiers', forme: 'periodes' }] },
    { nom: 'En famille', phrase: recu('le métier'), blocs: [{ mesure: 'metiers_repris' }] }] },
  { titre: 'Lieux de naissance', picto: 'carte', surCarte: true, vues: [
    { nom: 'Communes', phrase: varies('connus'), blocs: [{ mesure: 'communes_naissance' }] },
    { nom: 'Départements', phrase: varies('connus'), blocs: [{ mesure: 'departements_naissance' }] },
    { nom: 'Par période', phrase: varies('connus'), blocs: [{ mesure: 'communes_naissance', forme: 'periodes' }] }] },
  { titre: 'Lieux de décès', picto: 'deces', surCarte: true, vues: [
    { nom: 'Communes', phrase: varies('connus'), blocs: [{ mesure: 'communes_deces' }] },
    { nom: 'Départements', phrase: varies('connus'), blocs: [{ mesure: 'departements_deces' }] },
    { nom: 'Par période', phrase: varies('connus'), blocs: [{ mesure: 'communes_deces', forme: 'periodes' }] },
    { nom: 'Distance', phrase: connus('Distance entre naissance et décès connue'), blocs: [{ mesure: 'distances' }] }] },
  { titre: 'Durée de vie', picto: 'duree', note: 'Les décès d’enfants sont souvent mal recensés : la part des plus jeunes est sans doute plus grande.', vues: [
    { phrase: connus('Connue'), moitie: { tous: 'ont vécu', suite: 'ans' }, blocs: [{ mesure: 'durees' }] }] },
  { titre: 'Âge au premier mariage', picto: 'mariage', vues: [{ phrase: connus('Connu'), moitie: { tous: 'avaient', suite: 'ans' }, blocs: [{ mesure: 'mariages' }] }] },
  { titre: 'Enfants par couple', picto: 'personnes', note: 'Seuls comptent les enfants présents dans l’arbre.', vues: [
    { phrase: ['Au moins un enfant connu pour ', CONNUS, ' couples sur ', BASE], blocs: [{ mesure: 'enfants' }] }] },
  { titre: 'Mois de naissance', picto: 'calendrier', note: 'Mois du baptême si celui de la naissance est inconnu.', vues: [{ phrase: connus('Connu'), blocs: [{ mesure: 'mois' }] }] },
];

// L'option « Tous les prénoms » a ses propres mesures.
const AVEC_TOUS = new Set(['prenoms', 'transmis', 'transmis_de']);
export const mesureDe = (nom, tousPrenoms) => (tousPrenoms && AVEC_TOUS.has(nom) ? `${nom}_tous` : nom);

// « La moitié des femmes avaient au moins 24 ans, la moitié des hommes au moins 26 ans. »
export function phraseMoitie({ F, M, tous }, { tous: verbe, suite }) {
  if (F !== undefined && M !== undefined) return `La moitié des femmes ${verbe} au moins ${F} ${suite}, la moitié des hommes au moins ${M} ${suite}.`;
  return tous === undefined ? '' : `La moitié ${verbe} au moins ${tous} ${suite}.`;
}

// Deux communes de même nom ne se distinguent que par leur département.
export function distinguer(lignes) {
  const vus = Map.groupBy(lignes, (l) => l.libelle);
  return lignes.map((l) => ({ ...l, complement: vus.get(l.libelle).length > 1 ? l.precision : '' }));
}

// Colonnes de l'évolution, périodes vides comprises. evolution : [[tranche, nombres par branche], …], dans l'ordre.
export function colonnes(evolution) {
  const connues = new Map(evolution), suite = [];
  if (evolution.length) for (let t = evolution[0][0]; t <= evolution.at(-1)[0]; t += ANS_PAR_TRANCHE) suite.push({ tranche: t, n: connues.get(t) ?? [] });
  return suite;
}

// --- Liste ouverte, gardée dans un seul paramètre de l'adresse ---

// criteres : { mesure, cle, tranche, commune, ensemble, sexe, branche } pour des personnes ; { valeurs: mesure, tri, sexe } pour des valeurs.
export const ecrireListe = (criteres) => new URLSearchParams(Object.entries(criteres).filter(([, v]) => v !== undefined && v !== null && v !== '')).toString();
export const lireListe = (texte) => (texte ? Object.fromEntries(new URLSearchParams(texte)) : null);

const NATURES = { prenoms: ['Prénom', 'Prénom connu'], transmis: ['Prénom reçu', 'Prénom reçu d’un parent ou d’un grand-parent'], transmis_de: ['Prénom reçu', 'Prénom reçu'],
  noms: ['Nom de famille', 'Nom connu'], metiers: ['Profession', 'Profession connue'], domaines: ['Professions', 'Profession connue'],
  metiers_repris: ['Métier repris', 'Métier repris d’un parent ou d’un grand-parent'], communes_naissance: ['Lieu de naissance', 'Lieu de naissance connu'],
  departements_naissance: ['Lieu de naissance', 'Lieu de naissance connu'], communes_deces: ['Lieu de décès', 'Lieu de décès connu'],
  departements_deces: ['Lieu de décès', 'Lieu de décès connu'], distances: ['Lieu de décès', 'Distance entre naissance et décès connue'], durees: ['Durée de vie', 'Durée de vie connue'],
  mariages: ['Âge au premier mariage', 'Âge au premier mariage connu'], enfants: ['Enfants par couple', 'Couples avec au moins un enfant connu'], mois: ['Mois de naissance', 'Mois de naissance connu'] };
const ENSEMBLES = { enfants: 'Tous les couples', mariages: 'Personnes en couple', metiers_repris: 'Profession connue, ainsi que celle d’un parent ou d’un grand-parent' };
const nature = (mesure) => mesure.replace(/_tous$/, '');

// { titre, sousTitre } d'une liste de personnes ; libelle : celui de la valeur, donné par le serveur.
export function titreListe({ mesure, cle, ensemble, sexe }, libelle) {
  const m = nature(mesure), qui = { F: ', femmes', M: ', hommes' }[sexe] ?? '';
  if (ensemble) return { titre: ENSEMBLES[m] ?? (/deces|distances|durees/.test(m) ? 'Personnes décédées' : /transmis/.test(m) ? 'Parent ou grand-parent connu' : 'Toutes les personnes'), sousTitre: '' };
  return cle === undefined ? { titre: NATURES[m][1], sousTitre: '' } : { titre: enTitre(libelle), sousTitre: `${NATURES[m][0]}${qui}` };
}

export const titreValeurs = (mesure) => ({ prenoms: 'Tous les prénoms', transmis: 'Prénoms transmis', noms: 'Tous les noms', metiers: 'Toutes les professions', metiers_repris: 'Métiers repris' }[nature(mesure)]
  ?? (/communes/.test(mesure) ? 'Toutes les communes' : 'Tous les départements'));
