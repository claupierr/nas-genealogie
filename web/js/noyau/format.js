// Noms, années et dates en français. Une année non sûre est toujours marquée : « ~ » sur les cartes, en toutes lettres ailleurs.

// « SAINT-ÉLOI » → « Saint-Éloi » ; un mot déjà en minuscules (« de ») est gardé.
export function nomPropre(nom) {
  return nom.replace(/\p{L}+/gu, (mot) => (mot.length > 1 && mot === mot.toUpperCase() ? mot[0] + mot.slice(1).toLowerCase() : mot));
}

// « LEFEBVRE » → « Lefebvre », « maçon » → « Maçon » : une valeur en tête de ligne.
export const enTitre = (texte) => { const dit = nomPropre(texte); return dit.charAt(0).toUpperCase() + dit.slice(1); };

const connu = (texte) => /\p{L}/u.test(texte);
export const nom = (p) => (connu(p.nom) ? nomPropre(p.nom) : 'Nom inconnu');
export const prenom = (p) => (connu(p.prenoms) ? p.prenoms.split(' ')[0] : 'Prénom inconnu');
export const nomComplet = (p) => `${connu(p.prenoms) ? p.prenoms : 'Prénom inconnu'} ${nom(p)}`;
export const nomCourt = (p) => `${prenom(p)} ${nom(p)}`;
export const initiales = (p) => (connu(p.prenoms) ? p.prenoms[0] : '?') + (connu(p.nom) ? p.nom.match(/\p{Lu}/u)?.[0] ?? p.nom[0] : '?');

const MARQUES = { '': '', av: '<', ap: '>' };  // sinon « ~ » : vers, baptême, inhumation, estimation
export const court = (annee, signe) => (annee === null ? '?' : `${MARQUES[signe] ?? '~'}${annee}`);

// Années d'une carte : « 1888 – 1961 », « n. 1948 », « ~1698 – ? ».
export function annees(p) {
  if (p.vivant) return `n. ${court(p.naissance, p.signe_naissance)}`;
  if (p.naissance === null && p.deces === null) return p.deces_connu ? '†' : '';
  return `${court(p.naissance, p.signe_naissance)} – ${court(p.deces, p.signe_deces)}`;
}

const accord = (p, mot) => (p.sexe === 'F' ? `${mot}e` : p.sexe === 'M' ? mot : `${mot}(e)`);
const QUAND = { '': 'en', v: 'vers', av: 'avant', ap: 'après' };

// « née vers 1750 à Lyon », « baptisé en 1698 », « naissance estimée vers 1650 ».
export function naissance(p) {
  if (p.naissance === null) return p.lieu_naissance ? `${accord(p, 'né')} à ${p.lieu_naissance}` : 'naissance inconnue';
  const lieu = p.lieu_naissance ? ` à ${p.lieu_naissance}` : '';
  if (p.signe_naissance === 'est') return `naissance estimée vers ${p.naissance}${lieu}`;
  if (p.signe_naissance === 'b') return `${accord(p, 'baptisé')} en ${p.naissance}${lieu}`;
  return `${accord(p, 'né')} ${QUAND[p.signe_naissance]} ${p.naissance}${lieu}`;
}

export function deces(p) {
  if (p.deces === null) return p.vivant ? '' : 'date de décès inconnue';
  if (p.signe_deces === 'i') return `${accord(p, 'inhumé')} en ${p.deces}`;
  return `${accord(p, 'mort')} ${QUAND[p.signe_deces]} ${p.deces}`;
}

// Sous un nom, en peu de mots : « 1888 – 1961 », « née en 1948 », ou rien.
export function dates(p) {
  if (p.naissance === null) return p.deces === null ? '' : deces(p);
  return p.deces === null ? naissance({ ...p, lieu_naissance: '' }) : annees(p);
}

export const vie = (p) => [naissance(p), deces(p)].filter(Boolean).join(', ');

export const nombre = (n) => n.toLocaleString('fr-FR');
export const pluriel = (n, mot) => `${nombre(n)} ${mot}${n > 1 ? 's' : ''}`;
export const dateHeure = (iso) => new Date(iso).toLocaleString('fr-FR', { dateStyle: 'long', timeStyle: 'short' });
