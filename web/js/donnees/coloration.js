// Coloration des personnes d'une lignée selon une variable, sans page. Une couleur est un nom : une teinte de css/app.css, `jet` suivi d'un rang pour un
// nombre (donnees/jet.js), ou null si la valeur est inconnue.
import { prenom } from '../noyau/format.js';
import { SENS } from './filtres.js';

export const VARIABLES = [['branche', 'Branche familiale'], ['generation', 'Écart de génération'], ['domaine', 'Domaine d’activité'], ['duree', 'Durée de vie'],
  ['mariage', 'Âge au premier mariage'], ['enfants', 'Enfants par couple']];
export const RANGS = 100;     // couleurs distinctes d'un gradient : l'œil n'en sépare pas davantage, et le dessin les trace par groupes
const EXTREMES = 0.02;        // part des valeurs les plus basses, et les plus hautes, réunies au bout du gradient : une seule valeur folle l'écraserait
const NEUTRE = 'gris';

// Par nombre de générations depuis le centre. Côté du père : bleus et vert ; côté de la mère : magenta, rose et orange.
const LIGNEES = [['pere', 'Père'], ['mere', 'Mère'], ['branche-1', 'Grand-père paternel'], ['branche-2', 'Grand-mère paternelle'], ['branche-3', 'Grand-père maternel'], ['branche-4', 'Grand-mère maternelle']];
// Domaines de referentiels/domaines.json, réunis en sept : au-delà, les couleurs ne se distinguent plus.
const DOMAINES = [['Terre et élevage', ['Terre et élevage']], ['Artisanat, industrie', ['Artisanat', 'Industrie et technique']],
  ['Commerce, transport', ['Commerce et auberge', 'Transport']], ['Mer et pêche', ['Mer, sel et pêche']], ['Service', ['Domestiques et service']],
  ['Administration, école, santé', ['Justice et administration', 'Église, école et santé']], ['Armée', ['Armée']]];
const NOMBRES = { duree: { unite: 'ans', inconnu: 'Inconnue' }, mariage: { unite: 'ans', inconnu: 'Inconnu' }, enfants: { unite: 'enfants', inconnu: 'Aucun connu' } };

/* lignee : { centre } (donnees/sablier.js) ou { bouts: [un, deux] } (donnees/liaison.js), entière : les couleurs ne dépendent pas des filtres.
   sens : 'ascendants' ou 'descendants', celui que les branches distinguent ; sans lui, les ascendants, sauf s'ils manquent. Rend { de(p) → couleur, legende } ; legende :
   { classes: [[couleur, texte], …] } ou { gradient: [couleur, …], graduations: [[part, texte], …], inconnu } */
export function colorer(variable, lignee, sens = null) {
  const { bouts, centre } = lignee, haut = (bouts ?? [centre]).map(remonter), bas = bouts ? new Map() : descendre(centre);
  if (variable === 'domaine') return parDomaine();
  if (variable === 'generation') {
    const crans = new Map();
    for (const vus of [bas, ...haut]) for (const [ref, { cran }] of vus) crans.set(ref, Math.min(cran, crans.get(ref) ?? Infinity));
    return graduer((p) => crans.get(p.ref) ?? 0, [0, Math.max(1, ...crans.values())], { unite: '' });
  }
  if (variable in NOMBRES) {
    const connus = [...new Map([bas, ...haut].flatMap((vus) => [...vus])).values()].map(({ p }) => p[variable]).filter((v) => v !== null && v !== undefined);
    return graduer((p) => p[variable] ?? null, etendue(connus), NOMBRES[variable]);
  }
  if (bouts) return parCote(haut);
  const remonte = sens ? sens === SENS[0] : [...haut[0].values()].some(({ cran }) => cran > 1);
  return remonte ? parGrandParent(haut[0]) : parEnfant(centre, bas);
}

const classes = (de, siennes) => ({ de, legende: { classes: siennes } });

function parDomaine() {
  const de = ({ domaine }) => {
    const k = DOMAINES.findIndex(([, reunis]) => reunis.includes(domaine));
    return k >= 0 ? `domaine-${k + 1}` : domaine ? NEUTRE : null;
  };
  return classes(de, [...DOMAINES.map(([nom], k) => [`domaine-${k + 1}`, nom]), [NEUTRE, 'Autre'], [null, 'Inconnu']]);
}

function parGrandParent(haut) {
  const rang = (p) => { const voie = haut.get(p.ref)?.voie; return !voie?.length ? null : voie.length === 1 ? voie[0] : 2 + 2 * voie[0] + voie[1]; };
  const presents = new Set([...haut.values()].map(({ p }) => rang(p)));
  return classes((p) => (rang(p) === null ? NEUTRE : LIGNEES[rang(p)][0]),
    [...LIGNEES.filter((_, k) => presents.has(k)), [NEUTRE, 'Proches']]);
}

function parEnfant(centre, bas) {
  const enfants = enfantsDe(centre), rang = (p) => bas.get(p.ref)?.voie[0] ?? Infinity;
  return classes((p) => (rang(p) < DOMAINES.length ? `domaine-${rang(p) + 1}` : NEUTRE),
    [...enfants.slice(0, DOMAINES.length).map((e, k) => [`domaine-${k + 1}`, prenom(e)]), [NEUTRE, enfants.length > DOMAINES.length ? 'Autres enfants et proches' : 'Proches']]);
}

function parCote([un, deux]) {
  const de = (p) => (un.has(p.ref) === deux.has(p.ref) ? NEUTRE : un.has(p.ref) ? 'pere' : 'mere');
  return classes(de, [['pere', 'Côté de la personne 1'], ['mere', 'Côté de la personne 2'], [NEUTRE, 'Ancêtres communs, conjoints']]);
}

// --- Nombres ---

function graduer(valeur, [min, max], { unite, inconnu }) {
  const part = (v) => Math.max(0, Math.min(1, (v - min) / (max - min))), pas = [1, 2, 5, 10, 20, 25, 50, 100].find((x) => (max - min) / x <= 5) ?? max - min;
  const graduations = [];
  for (let v = Math.ceil(min / pas) * pas; v <= max; v += pas) graduations.push([part(v), String(v)]);
  if (unite) graduations.at(-1)[1] += ` ${unite}`;
  return { de: (p) => { const v = valeur(p); return v === null ? null : `jet-${Math.round(part(v) * RANGS)}`; },
    legende: { gradient: Array.from({ length: 25 }, (_, k) => `jet-${Math.round(k / 24 * RANGS)}`), graduations, inconnu } };
}

function etendue(connus) {
  const v = connus.sort((a, b) => a - b), a = v[Math.floor(EXTREMES * v.length)] ?? 0, b = v[Math.ceil((1 - EXTREMES) * v.length) - 1] ?? 1;
  return [a, Math.max(a + 1, b)];
}

// --- Parcours en largeur : chacun une fois, par le chemin le plus court. Référence → { p, cran (générations), voie (premiers pas du chemin) } ---

const enfantsDe = (p) => [...new Set((p.couples ?? []).flatMap((c) => c.enfants))];

function remonter(depart) {
  const vus = new Map([[depart.ref, { p: depart, cran: 0, voie: [] }]]);
  for (const { p, cran, voie } of vus.values()) {  // la liste s'allonge pendant le parcours
    for (const [k, q] of (p.parents ?? []).entries()) if (q && !vus.has(q.ref)) vus.set(q.ref, { p: q, cran: cran + 1, voie: cran < 2 ? [...voie, k] : voie });
  }
  return vus;
}

function descendre(depart) {
  const vus = new Map([[depart.ref, { p: depart, cran: 0, voie: [] }]]);
  for (const { p, cran, voie, conjoint } of vus.values()) {
    if (conjoint) continue;
    for (const [k, e] of enfantsDe(p).entries()) if (!vus.has(e.ref)) vus.set(e.ref, { p: e, cran: cran + 1, voie: cran ? voie : [k] });
    for (const { conjoint: c } of p.couples ?? []) if (c && !vus.has(c.ref)) vus.set(c.ref, { p: c, cran, voie, conjoint: true });
  }
  return vus;
}
