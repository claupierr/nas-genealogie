// Coloration des personnes d'une lignée selon une variable, sans page. Une couleur est un nom : une teinte de css/app.css ou d'une palette choisie,
// `rang` et un numéro pour un nombre (donnees/palettes.ts), ou null si la valeur est inconnue.
import type { Noeud, PersonneLiee } from '../noyau/modeles.ts';
import { limiter } from '../noyau/calcul.ts';
import { nomConnu, nombre, pourCent, prenom } from '../noyau/format.ts';
import { SENS } from './filtres.ts';
import { ENFANTS } from './palettes.ts';

export interface Legende { classes?: [string | null, string][]; gradient?: string[]; graduations?: [number, string][] }
// couple : la valeur que deux conjoints ont en commun, à écrire une seule fois ; null : chacun la sienne. nombre : de leurs enfants ensemble, null s'il n'est pas connu
export interface Coloration {
  de: (p: PersonneLiee) => string | null; dire?: (p: PersonneLiee) => string | null; couple?: (un: PersonneLiee, deux: PersonneLiee, nombre: number | null) => Valeur | null; legende: Legende;
}  // dire : le nombre qui colore, sans son unité, que la légende donne ; null s'il est inconnu ; absent si ce n'est pas un nombre
export interface Lignee { centre: PersonneLiee }
export interface Valeur { couleur: string | null; texte: string | null }
interface Atteinte { p: PersonneLiee; cran: number; voie: number[]; conjoint?: boolean }
type Atteintes = Map<string, Atteinte>;
type Nombre = 'duree' | 'mariage' | 'enfants' | 'freres' | 'survivants' | 'consanguinite' | 'transmise';

// clé, nom, nom court
export const VARIABLES = [['branche', 'Branche familiale', 'Branche'], ['generation', 'Écart de génération', 'Génération'], ['domaine', 'Domaine d’activité', 'Activité'], ['duree', 'Durée de vie', 'Durée de vie'],
  ['mariage', 'Âge au premier mariage', 'Âge au mariage'], ['enfants', 'Enfants par couple', 'Enfants'], ['freres', 'Fratrie', 'Fratrie'], ['survivants', 'Fratrie > 5 ans', 'Fratrie > 5 ans'],
  ['consanguinite', 'Consanguinité', 'Consanguinité'], ['transmise', 'Consanguinité transmise', 'Cons. transmise']];
export const RANGS = 100;     // couleurs distinctes d'un gradient : l'œil n'en sépare pas davantage, et le dessin les trace par groupes
const EXTREMES = 0.02;        // part des valeurs les plus basses, et les plus hautes, réunies au bout du gradient : une seule valeur folle l'écraserait
const GENERATIONS = 5;        // écart que couvre au moins l'échelle des générations : deux voisines ne prennent pas les couleurs extrêmes
const NEUTRE = 'gris';

// lire : ce qui se place sur l'échelle ; dire : une graduation.
interface Echelle { unite: string; lire?: (v: number) => number; dire?: (v: number) => string }

// Père, mère, puis leurs parents, chacun avec les siens. Une couleur est celle d'un nom de famille : le père a celle de son père, la mère aussi.
const LIGNEES = [['pere', 'Père'], ['mere', 'Mère'], ['pere', 'Père du père'], ['branche-1', 'Mère du père'], ['mere', 'Père de la mère'], ['branche-2', 'Mère de la mère']];
// Domaines d'activité, dans l'ordre et sous les noms du serveur (ACTIVITES, calculs/mesures.rs). Au-delà de sept, les couleurs ne se distinguent plus.
const DOMAINES = ['Terre et élevage', 'Artisanat, industrie', 'Commerce, transport', 'Mer et pêche', 'Service', 'Administration, école, santé', 'Armée'];
// Un coefficient divisé par deux à chaque génération se lit en puissances de deux : à échelle égale, un seul mariage proche écraserait tous les autres.
const COEFFICIENT: Echelle = { unite: '%', lire: Math.log2, dire: (v) => pourCent(2 ** v) };
const NOMBRES: Record<Nombre, Echelle> = { consanguinite: COEFFICIENT, transmise: COEFFICIENT,
  duree: { unite: 'ans' }, mariage: { unite: 'ans' }, enfants: { unite: 'enfants' }, freres: { unite: '' }, survivants: { unite: '' } };

/* lignee : { centre } (donnees/sablier.ts), entière : les couleurs ne dépendent pas des filtres.
   montree(p) : faux hors de la période et de la branche choisies ; seule l'échelle des générations s'y resserre, pour qu'une fenêtre étroite garde des contrastes.
   sens : 'ascendants' ou 'descendants', celui que les branches distinguent ; sans lui, les deux. Rend { de(p) → couleur, dire(p) → nombre, couple, legende } ; legende :
   { classes: [[couleur, texte], …] }, celles que quelqu'un porte, ou { gradient: [couleur, …], graduations: [[part, texte], …] } */
export function colorer(variable: string, lignee: Lignee, sens: string | null = null, montree: (p: PersonneLiee) => boolean = () => true): Coloration {
  const { centre } = lignee, haut = remonter(centre), bas = descendre(centre), cotes = avecCousins(centre, haut);
  const tous = [bas, haut, cotes], dessines = sens === SENS[0] ? [haut] : sens === SENS[1] ? [bas] : tous;
  const proches = new Map([...dessines.flatMap((vus) => [...vus.values()]).map(({ p }) => p), ...(sens ? [] : centre.fratrie ?? [])].map((p) => [p.ref, p]));
  if (variable === 'domaine') return presentes(parDomaine(), [...proches.values()]);
  if (variable === 'generation') {
    const crans = new Map<string, number>(), montres: number[] = [];
    for (const vus of tous) for (const [ref, { cran }] of vus) crans.set(ref, Math.min(Math.abs(cran), crans.get(ref) ?? Infinity));
    for (const vus of dessines) for (const { p } of vus.values()) if (montree(p)) montres.push(crans.get(p.ref)!);
    const cran = (p: PersonneLiee) => crans.get(p.ref) ?? 0;
    return parEgalite({ ...graduer(cran, etendueGenerations(montres, [...crans.values()].reduce((a, b) => Math.max(a, b))), { unite: '' }).coloration, dire: (p) => (cran(p) ? nombre(cran(p)) : null) });
  }
  if (variable in NOMBRES) {
    const echelle = NOMBRES[variable as Nombre], lire = echelle.lire ?? ((v: number) => v), valeur = (p: PersonneLiee) => { const v = p[variable as Nombre] ?? null; return v === null ? null : lire(v); };
    const connus = [...new Map([bas, haut].flatMap((vus) => [...vus])).values()].map(({ p }) => valeur(p)).filter((v) => v !== null);
    if (echelle.lire && !connus.length) return classes(() => null, []);  // rien à graduer
    const { coloration, teinter, ecrire } = graduer(valeur, etendue(connus), echelle);
    if (variable === 'transmise') return parEgalite(coloration);
    return variable === 'enfants' ? { ...coloration, couple: (un, deux, n) => (n === null ? egales(coloration, un, deux) : { couleur: teinter(n || null), texte: ecrire(n || null) }) } : coloration;
  }
  return presentes(parFamille(centre, sens === SENS[1] ? new Map() : cotes, sens === SENS[0] ? new Map() : bas), [...proches.values()].filter((p) => p !== centre));
}

const classes = (de: Coloration['de'], siennes: [string | null, string][]): Coloration => ({ de, legende: { classes: siennes } });

// Légende réduite aux couleurs que ces personnes portent.
function presentes(coloration: Coloration, personnes: PersonneLiee[]): Coloration {
  const portees = new Set(personnes.map(coloration.de));
  return { ...coloration, legende: { classes: coloration.legende.classes!.filter(([couleur]) => couleur && portees.has(couleur)) } };
}

// Une seule valeur pour deux conjoints qui ont la même.
function egales({ de, dire }: Coloration, un: PersonneLiee, deux: PersonneLiee): Valeur | null {
  const texte = dire!(un);
  return texte !== null && texte === dire!(deux) ? { couleur: de(un), texte } : null;
}
const parEgalite = (coloration: Coloration): Coloration => ({ ...coloration, couple: (un, deux) => egales(coloration, un, deux) });

export function couleurDomaine(domaine: string | null) {
  const k = DOMAINES.indexOf(domaine!);
  return k >= 0 ? `domaine-${k + 1}` : domaine ? NEUTRE : null;
}

const parDomaine = () => classes(({ domaine }) => couleurDomaine(domaine), [...DOMAINES.map((nom): [string | null, string] => [couleurDomaine(nom), nom]), [NEUTRE, 'Autre']]);

// Au-dessus du centre, la couleur d'un grand-parent est celle de toute son ascendance ; au-dessous, une par enfant, celle de ses descendants et de leurs conjoints.
function parFamille(centre: PersonneLiee, haut: Atteintes, bas: Atteintes) {
  const enfants = bas.size ? enfantsDe(centre) : [], n = Math.min(enfants.length, ENFANTS), nomEnfant = (k: number) => (k < n ? `enfant-${k + 1}-${n}` : NEUTRE);
  const aine = (p: PersonneLiee) => { const voie = haut.get(p.ref)?.voie; return !voie?.length ? null : voie.length === 1 ? voie[0] : 2 + 2 * voie[0] + voie[1]; };
  return classes((p) => (aine(p) === null ? nomEnfant(bas.get(p.ref)?.voie[0] ?? Infinity) : LIGNEES[aine(p)!][0]),
    [...nommer(centre, new Set([...haut.values()].map(({ p }) => aine(p)))), ...enfants.slice(0, n).map((e, k): [string, string] => [nomEnfant(k), prenom(e)]), [NEUTRE, enfants.length > n ? 'Autres enfants et proches' : 'Proches']]);
}

// Couleurs des branches présentes, chacune avec son nom de famille ; à défaut, ce qu'est au centre celui qui la porte. Deux branches du même nom disent aussi cela.
// presents : rangs de LIGNEES.
function nommer(centre: PersonneLiee, presents: Set<number | null>) {
  const parents = [0, 1].map((k) => centre.parents?.[k]), ascendants = [...parents, ...parents.flatMap((p) => [0, 1].map((k) => p?.parents?.[k]))];
  const branches = new Map<string, { role: string; nom: string | null }>();
  for (const [k, [couleur, role]] of LIGNEES.entries()) {
    if (presents.has(k)) branches.set(couleur, { role: branches.get(couleur)?.role ?? role, nom: branches.get(couleur)?.nom ?? (ascendants[k] ? nomConnu(ascendants[k]) : null) });
  }
  const noms = [...branches.values()].map(({ nom }) => nom), seul = (nom: string) => noms.indexOf(nom) === noms.lastIndexOf(nom);
  return [...branches].map(([couleur, { role, nom }]): [string, string] => [couleur, nom === null ? role : seul(nom) ? nom : `${nom}, ${role.toLowerCase()}`]);
}

// --- Nombres ---

function graduer(valeur: (p: PersonneLiee) => number | null, [min, max]: number[], { unite, lire, dire = String }: Echelle) {
  const part = (v: number) => limiter((v - min) / (max - min), 0, 1), ecart = max - min;
  const pas = lire ? Math.ceil(ecart / 2.5) : [1, 2, 5, 10, 20, 25, 50, 100].find((x) => ecart / x <= 5) ?? ecart;  // en puissances : deux ou trois graduations, leurs textes sont longs
  const graduations: [number, string][] = [];
  for (let v = Math.ceil(min / pas) * pas; v <= max; v += pas) {
    if (graduations.at(-1)?.[1] === dire(v)) graduations.pop();  // « < 0,01 » : la dernière suffit
    graduations.push([part(v), dire(v)]);
  }
  if (unite) graduations.at(-1)![1] += ` ${unite}`;
  const teinter = (v: number | null) => (v === null ? null : `rang-${Math.round(part(v) * RANGS)}`), ecrire = (v: number | null) => (v === null ? null : lire ? dire(v) : nombre(v));
  const coloration: Coloration = { de: (p) => teinter(valeur(p)), dire: (p) => ecrire(valeur(p)),
    legende: { gradient: Array.from({ length: 25 }, (_, k) => `rang-${Math.round(k / 24 * RANGS)}`), graduations } };
  return { coloration, teinter, ecrire };
}

// Des plus proches aux plus lointaines ; élargie vers le haut si l'écart est trop petit, puis vers le bas une fois la dernière génération atteinte.
function etendueGenerations(montres: number[], derniere: number) {
  const [min, max] = montres.length ? [montres.reduce((a, b) => Math.min(a, b)), montres.reduce((a, b) => Math.max(a, b))] : [0, 0];
  if (max - min >= GENERATIONS) return [min, max];
  const haut = Math.max(max, Math.min(min + GENERATIONS, derniere), GENERATIONS);
  return [haut - GENERATIONS, haut];
}

function etendue(connus: number[]) {
  const v = connus.sort((a, b) => a - b), a = v[Math.floor(EXTREMES * v.length)] ?? 0, b = v[Math.ceil((1 - EXTREMES) * v.length) - 1] ?? 1;
  return [a, Math.max(a + 1, b)];
}

// --- Parcours en largeur : chacun une fois, par le chemin le plus court. Référence → { p, cran (générations), voie (premiers pas du chemin) } ---

const enfantsDe = (p: PersonneLiee) => [...new Set((p.couples ?? []).flatMap((c) => c.enfants))];

function remonter(depart: PersonneLiee): Atteintes {
  const vus: Atteintes = new Map([[depart.ref, { p: depart, cran: 0, voie: [] }]]);
  for (const { p, cran, voie } of vus.values()) {  // la liste s'allonge pendant le parcours
    for (const [k, q] of (p.parents ?? []).entries()) if (q && !vus.has(q.ref)) vus.set(q.ref, { p: q, cran: cran + 1, voie: cran < 2 ? [...voie, k] : voie });
  }
  return vus;
}

// Avec les cousins, et les oncles et tantes qui y mènent : chacun à sa génération, du côté de l'ascendant dont l'oncle est le frère.
function avecCousins(centre: PersonneLiee, haut: Atteintes): Atteintes {
  const vus = new Map(haut);
  for (const { ascendant, generation, membres } of centre.cousins?.fratries ?? []) {
    const { voie } = haut.get(ascendant.ref)!;
    const suivre = ({ personne: p, enfants }: Noeud, cran: number) => {
      if (!vus.has(p.ref)) vus.set(p.ref, { p, cran, voie });
      for (const e of enfants) suivre(e, cran - 1);
    };
    for (const n of membres) suivre(n, generation);
  }
  return vus;
}

function descendre(depart: PersonneLiee): Atteintes {
  const vus: Atteintes = new Map([[depart.ref, { p: depart, cran: 0, voie: [] }]]);
  for (const { p, cran, voie, conjoint } of vus.values()) {
    if (conjoint) continue;
    for (const [k, e] of enfantsDe(p).entries()) if (!vus.has(e.ref)) vus.set(e.ref, { p: e, cran: cran + 1, voie: cran ? voie : [k] });
    for (const { conjoint: c } of p.couples ?? []) if (c && !vus.has(c.ref)) vus.set(c.ref, { p: c, cran, voie, conjoint: true });
  }
  return vus;
}
