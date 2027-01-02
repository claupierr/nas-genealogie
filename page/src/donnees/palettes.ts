// Palettes au choix, sans page : un dégradé pour les nombres, des couleurs distinctes pour les catégories. Celles qui se perdraient sur le fond, clair ou
// sombre, sont écartées (bout pâle ou sombre d'un dégradé) ou bien foncées, ou éclaircies, juste assez pour s'en détacher. Une couleur : [rouge, vert, bleu], de 0 à 1.
import { limiter } from '../noyau/calcul.ts';

type Rvb = number[];
type Suite = 'ylorrd' | 'pubu' | 'ylgn' | 'oranges' | 'paired' | 'set1';

const FONDS = { clair: [255, 255, 255], sombre: [30, 32, 36] };  // --surface (css/app.css)
const CONTRASTE = { jet: 2, autres: 1.4 };  // au moins, avec le fond ; davantage effacerait les jaunes, qui font ces palettes
const borner = (v: number) => limiter(v, 0, 1);
const lire = (suite: string) => suite.split(' ').map((hexa) => [0, 2, 4].map((k) => parseInt(hexa.slice(k, k + 2), 16) / 255));

// ColorBrewer (Cynthia Brewer, licence Apache 2.0), comme dans matplotlib ; « jet » se calcule.
const SUITES: Record<Suite, Rvb[]> = {
  ylorrd: lire('ffffcc ffeda0 fed976 feb24c fd8d3c fc4e2a e31a1c bd0026 800026'),
  pubu: lire('fff7fb ece7f2 d0d1e6 a6bddb 74a9cf 3690c0 0570b0 045a8d 023858'),
  ylgn: lire('ffffe5 f7fcb9 d9f0a3 addd8e 78c679 41ab5d 238443 006837 004529'),
  oranges: lire('fff5eb fee6ce fdd0a2 fdae6b fd8d3c f16913 d94801 a63603 7f2704'),
  paired: lire('a6cee3 1f78b4 b2df8a 33a02c fb9a99 e31a1c fdbf6f ff7f00 cab2d6 6a3d9a ffff99 b15928'),
  set1: lire('e41a1c 377eb8 4daf4a 984ea3 ff7f00 ffff33 a65628 f781bf 999999') };

// Celles de l'application, en clair puis en sombre ; distinctes pour les daltoniens.
const ORIGINE: Record<string, Rvb[]> = {
  pere: lire('0b55c8 3a74ff'), mere: lire('a0007a d024b0'), 'branche-1': lire('25bdf0 4fd0fa'), 'branche-2': lire('fc8ab8 fea3b8'),
  'domaine-1': lire('257de0 338ced'), 'domaine-2': lire('f47230 e76624'), 'domaine-3': lire('00b894 00a888'), 'domaine-4': lire('f2a600 d28e05'),
  'domaine-5': lire('ee7fac e24d8b'), 'domaine-6': lire('008a17 0aac23'), 'domaine-7': lire('6a4ce2 9887ef') };

// Clé (stockage/session.rs) et nom. La première est celle d'origine.
export const DEGRADES = [['ylorrd', 'YlOrRd'], ['jet', 'Jet'], ['pubu', 'PuBu'], ['ylgn', 'YlGn'], ['oranges', 'Oranges']];
export const CATEGORIES = [['origine', 'D’origine'], ['jet', 'Jet'], ['paired', 'Paired'], ['set1', 'Set1']];

// Place de chaque catégorie (donnees/coloration.ts) dans une palette. Branches : tons froids du côté du père, chauds du côté de la mère, comme les couleurs d'origine.
const DOMAINES = Array.from({ length: 7 }, (_, k) => `domaine-${k + 1}`), BRANCHES = ['pere', 'branche-1', 'branche-2', 'mere'];
// Paired : les six foncées avant les claires, qui en reprennent la teinte. Set1 : sans son gris, déjà pris par les proches.
const ORDRE: Record<'paired' | 'set1', number[]> = { paired: [1, 3, 5, 7, 9, 11, 0, 2, 4, 6, 8, 10], set1: [0, 1, 2, 3, 4, 5, 6, 7] };
const placer = (noms: string[], rangs: number[]) => noms.map((nom, k): [string, number] => [nom, rangs[k]]);
const PLACES: Record<string, Map<string, number>> = { paired: new Map([...placer(DOMAINES, ORDRE.paired), ...placer(BRANCHES, [1, 0, 4, 5])]), set1: new Map([...placer(DOMAINES, ORDRE.set1), ...placer(BRANCHES, [1, 2, 7, 0])]) };
export const ENFANTS = ORDRE.paired.length;  // au plus, chacun sa couleur : « enfant-<rang>-<nombre d'enfants> »

// --- Contraste avec le fond ---

const luminance = (rvb: Rvb) => rvb.map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
const LUMINANCES = Object.fromEntries(Object.entries(FONDS).map(([nom, rvb]) => [nom, luminance(rvb.map((v) => v / 255))]));

export function contraste(rvb: Rvb, sombre: boolean) {
  const [a, b] = [luminance(rvb), LUMINANCES[sombre ? 'sombre' : 'clair']].sort((x, y) => y - x);
  return (a + 0.05) / (b + 0.05);
}

// Encre qui se lit sur cette couleur : blanche jusqu'à l'orange (contraste d'au moins 3,5), pour ne pas alterner entre deux rouges voisins.
export const encreSur = (rvb: Rvb) => (luminance(rvb) > 0.25 ? '#131417' : '#ffffff');

// Premier k, de 0 à 1, pour lequel couleur(k) se détache assez du fond.
function premier(couleur: (k: number) => Rvb, sombre: boolean, assez: number) {
  if (contraste(couleur(0), sombre) >= assez) return 0;
  let [trop, bon] = [0, 1];
  for (let i = 0; i < 12; i++) {
    const milieu = (trop + bon) / 2;
    if (contraste(couleur(milieu), sombre) >= assez) bon = milieu; else trop = milieu;
  }
  return bon;
}

const meler = (a: Rvb, b: Rvb, k: number) => a.map((v, i) => v + (b[i] - v) * k);

function detacher(rvb: Rvb, sombre: boolean, assez: number) {
  const vers = (k: number) => meler(rvb, sombre ? [1, 1, 1] : [0, 0, 0], k);
  return vers(premier(vers, sombre, assez));
}

// --- Couleurs ---

const jet = (part: number, sombre: boolean) => detacher([3, 2, 1].map((c) => borner(1.5 - Math.abs(4 * borner(part) - c))), sombre, CONTRASTE.jet);

function lireSuite(suite: Rvb[], part: number) {
  const x = borner(part) * (suite.length - 1), k = Math.min(suite.length - 2, Math.floor(x));
  return meler(suite[k], suite[k + 1], x - k);
}

// Couleur d'un nombre ; part : de 0 (le plus petit) à 1. Du plus pâle au plus foncé : seul un bout peut se perdre, et l'autre reste en place.
export function degrade(nom: string, part: number, sombre: boolean) {
  if (nom === 'jet') return jet(part, sombre);
  const suite = SUITES[nom as Suite], bout = sombre ? 1 : 0, perdu = premier((k) => lireSuite(suite, Math.abs(bout - k)), sombre, CONTRASTE.autres);
  return lireSuite(suite, sombre ? borner(part) * (1 - perdu) : perdu + borner(part) * (1 - perdu));
}

const etaler = (k: number, n: number) => 0.06 + 0.88 * k / Math.max(1, n - 1);  // sur « jet », sans ses bouts trop sombres

// Un enfant, ses descendants et leurs conjoints : Paired, sauf autre choix ; null au-delà des couleurs de la palette.
function enfant(palette: string, k: number, n: number, sombre: boolean) {
  if (palette === 'jet') return jet(etaler(k, n), sombre);
  const suite = palette === 'set1' ? 'set1' : 'paired', place = ORDRE[suite][k];
  return place === undefined ? null : detacher(SUITES[suite][place], sombre, CONTRASTE.autres);
}

// Couleur d'une catégorie, ou null si la palette n'en a pas pour elle.
export function categorie(palette: string, nom: string | null, sombre: boolean) {
  const [, rang, enfants] = /^enfant-(\d+)-(\d+)$/.exec(nom ?? '') ?? [];
  if (rang) return enfant(palette, Number(rang) - 1, Number(enfants), sombre);
  if (palette === 'jet') {
    const noms = BRANCHES.includes(nom!) ? BRANCHES : DOMAINES, k = noms.indexOf(nom!);
    return k < 0 ? null : jet(etaler(k, noms.length), sombre);
  }
  if (palette === CATEGORIES[0][0]) return ORIGINE[nom!]?.[sombre ? 1 : 0] ?? null;
  const place = PLACES[palette]?.get(nom!);
  return place === undefined ? null : detacher(SUITES[palette as Suite][place], sombre, CONTRASTE.autres);
}

export const enCss = (rvb: Rvb) => `rgb(${rvb.map((v) => Math.round(v * 255)).join(' ')})`;
