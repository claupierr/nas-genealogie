// Lien entre deux personnes, suivi dans l'arbre de la première : ce que le serveur en dit, et les étapes ajoutées au dessin quand l'arbre ne les montre pas.
import { lire } from '../noyau/api.ts';
import type { Fratrie, Noeud, Parente, PersonneLiee } from '../noyau/modeles.ts';
import type { Carte, Disposition, Lien, Mesures } from './disposition.ts';
import { aGauche, cadre } from './disposition.ts';
import type { PersonnesRecues } from './listes.ts';
import { lirePersonnesLiees } from './listes.ts';
import { chargerParente } from './parente.ts';

export const MONTE = 1, DESCEND = -1, UNION = 0;  // comme calculs/parente.rs

export interface Chemin { personnes: PersonneLiee[]; pas: number[] }
type Lignes<P> = [P[], P[]];  // d'un lien de sang : de chacune des deux personnes à l'ancêtre commun

// chemin : le plus court, vide si rien ne les relie ; etapes : ce que la seconde est pour la première ; maries : dans l'ordre des pas ; total : de liens de sang.
// Une personne citée porte `parents` ([père, mère], null si inconnu).
export interface Liaison { chemin: Chemin; maries: boolean[]; etapes: Parente['etapes']; branches: Lignes<PersonneLiee>[]; total: number }
interface LiaisonRecue extends PersonnesRecues { chemin: number[]; pas: number[]; maries: boolean[]; etapes: [string, number][]; branches: Lignes<number>[]; total: number }

export function lireLiaison(recu: LiaisonRecue): Liaison {
  const personnes = lirePersonnesLiees(recu), tous = (rangs: number[]) => rangs.map((k) => personnes[k]);
  return { chemin: { personnes: tous(recu.chemin), pas: recu.pas }, maries: recu.maries, total: recu.total,
    etapes: recu.etapes.map(([lien, k]) => ({ lien, personne: personnes[k] })), branches: recu.branches.map(([un, deux]) => [tous(un), tous(deux)]) };
}

export const chargerLiaison = async (un: string, deux: string) => lireLiaison(await lire<LiaisonRecue>(`/api/liaison?de=${encodeURIComponent(un)}&a=${encodeURIComponent(deux)}`));

// Place que prend une nouvelle personne : celle de la plus proche des deux en parenté. `un`, `deux` : longueur du chemin jusqu'à chacune, 0 si rien ne
// les relie. À égalité, ou sans lien : la seconde, et `proche` est faux.
export const placeLaPlusProche = (un: number, deux: number) => ({ place: un && (!deux || un < deux) ? 0 : 1, proche: un !== deux });

export async function chercherPlace(ref: string, un: string, deux: string) {
  const [versUn, versDeux] = await Promise.all([chargerParente(ref, un), chargerParente(ref, deux)]);
  return placeLaPlusProche(versUn.chemin.length, versDeux.chemin.length);
}

// --- Parcours ---

// D'une branche de sang : on monte à l'ancêtre commun, puis on en descend.
const parBranche = ([un, deux]: Lignes<PersonneLiee>): Chemin => (
  { personnes: [...un, ...deux.slice(0, -1).reverse()], pas: [...Array(un.length - 1).fill(MONTE), ...Array(deux.length - 1).fill(DESCEND)] });

// L'une descend de l'autre : toutes les branches sont dans l'arbre, et se voient ensemble.
export const enLigneDirecte = ({ pas }: Chemin) => pas.length > 0 && pas.every((p) => p !== UNION && p === pas[0]);

// Le chemin le plus court, puis les autres branches, une à la fois.
export function parcours({ chemin, branches }: Liaison): Chemin[] {
  if (!chemin.pas.length || enLigneDirecte(chemin)) return [chemin];
  const cle = (c: Chemin) => c.personnes.map((p) => p.ref).join();
  return [chemin, ...branches.map(parBranche).filter((c) => cle(c) !== cle(chemin))];
}

// Ce que le dessin met en évidence, et garde malgré les filtres : toutes les lignées d'un lien direct, sinon ce parcours.
export const suivies = (liaison: Liaison, chemin: Chemin) => (enLigneDirecte(chemin) ? [chemin, ...liaison.branches.map(parBranche)] : [chemin]);

// Rang de l'ancêtre commun d'un chemin qui monte, puis redescend ; 0 pour tout autre (mariage, ligne directe, parents d'un même enfant).
export function sommetDe({ pas }: Chemin) {
  const s = pas.indexOf(DESCEND);
  return s > 0 && pas.every((p, k) => p === (k < s ? MONTE : DESCEND)) ? s : 0;
}

// Autre parent que les deux lignées partagent au sommet, s'il y en a un.
export function autreCommun(chemin: Chemin) {
  const s = sommetDe(chemin), { personnes } = chemin;
  return s ? personnes[s - 1].parents?.find((p) => p && p !== personnes[s] && personnes[s + 1].parents?.includes(p)) ?? null : null;
}

// Personne centrale avec la branche qui redescend, comme un cousin et ceux qui y mènent : elle prend ainsi les couleurs de son côté.
export function avecBranche(centre: PersonneLiee, chemin: Chemin): PersonneLiee {
  const s = sommetDe(chemin);
  if (!s) return centre;
  let ascendant: PersonneLiee | undefined = centre;
  for (const p of chemin.personnes.slice(1, s)) ascendant = ascendant?.parents?.find((q) => q?.ref === p.ref) ?? undefined;
  if (!ascendant) return centre;
  const membre = chemin.personnes.slice(s + 1).reduceRight<Noeud[]>((enfants, personne) => [{ personne, enfants }], []);
  const fratrie: Fratrie = { ascendant, generation: s - 1, communs: 0, membres: membre };
  return { ...centre, cousins: { nombres: centre.cousins?.nombres ?? [], fratries: [...centre.cousins?.fratries ?? [], fratrie] } };
}

// --- Dessin ---

interface Cellule { personne: PersonneLiee; chemin: boolean }
interface Bloc { y: number; sens: number; premier: number; cellules: Cellule[]; x: number }  // premier : rang, dans le chemin, de sa première étape

/* Arbre de la première personne, où l'on suit `chemin`. Les étapes absentes se posent une à une : sous (ou sur) la précédente si la place est libre jusqu'au
   bout, sinon au bord du dessin, du côté le plus proche ; l'autre parent s'accole. autres : lignées à mettre aussi en évidence, toutes dans l'arbre. */
export function suivre(arbre: Disposition, chemin: Chemin, autres: Chemin[], { carte, pas: hauteur }: { carte: Mesures; pas: number }): Disposition {
  const cartes = arbre.cartes.map((c) => c), liens = [...arbre.liens], couples = [...arbre.couples], evidentes = new Set<Carte>(), suivis = new Set<Lien>();
  const parRef = Map.groupBy(cartes.filter((c) => c.personne && !c.relais), (c) => c.personne!.ref), vers = Map.groupBy(liens, (l) => l.bas);
  const { personnes, pas } = chemin, posees: Carte[] = [cartes.find((c) => c.centrale)!];
  evidentes.add(posees[0]);
  for (let k = 1; k < personnes.length;) {
    const deja = trouver(posees[k - 1], personnes[k], pas[k - 1]);
    if (deja) { posees[k] = deja; joindre(k); k++; continue; }
    let fin = k;
    while (fin + 1 < personnes.length && !parRef.has(personnes[fin + 1].ref)) fin++;
    ajouter(k, fin);
    k = fin + 1;
  }
  for (const c of posees) evidentes.add(c);
  const commun = autreCommun(chemin), sommet = posees[sommetDe(chemin)];
  if (commun) for (const c of parRef.get(commun.ref) ?? []) if (seTouchent(c, sommet)) evidentes.add(c);
  for (const c of autres) reperer(c);
  posees[0].lettre = 'A';
  posees.at(-1)!.lettre = 'B';
  for (const c of evidentes) c.places = parRef.get(c.personne!.ref)!.length;
  return { cartes, liens, couples, cadre: cadre(cartes), proche: cadre([...evidentes]), chemin: { cartes: new Set([...evidentes].map((c) => c.cle)), liens: new Set([...suivis].map((l) => l.cle)), etapes: posees.map((c) => c.cle) } };

  function seTouchent(a: Carte, b: Carte) { return a.y === b.y && Math.abs(Math.abs(a.x - b.x) - (a.l + b.l) / 2) < 1; }

  // Carte de la personne suivante, à sa place par rapport à la précédente ; celle qu'un trait y relie déjà d'abord, sinon la plus proche.
  function trouver(avant: Carte, p: PersonneLiee, sens: number) {
    const possibles = (parRef.get(p.ref) ?? []).filter((c) => (sens === MONTE ? c.y < avant.y : sens === DESCEND ? c.y > avant.y : c.y === avant.y));
    const ecart = (c: Carte) => Math.abs(c.x - avant.x) + (sens !== UNION && !(sens === MONTE ? filiation(c, avant) : filiation(avant, c)) ? 1e6 : 0);
    return possibles.length ? possibles.reduce((a, b) => (ecart(b) < ecart(a) ? b : a)) : undefined;
  }

  // Traits déjà tirés d'un parent, ou de son couple, à un enfant ; plusieurs s'ils traversent des rangées.
  function filiation(parent: Carte, enfant: Carte): Lien[] | null {
    for (const l of vers.get(enfant) ?? []) {
      if (l.haut === parent || couples.some((c) => (c.un === parent && c.deux === l.haut) || (c.deux === parent && c.un === l.haut))) return [l];
      const suite = l.haut.passage && filiation(parent, l.haut);
      if (suite) return [l, ...suite];
    }
    return null;
  }

  function relier(haut: Carte, dx: number, bas: Carte, union = false) {
    const lien: Lien = { cle: `${haut.cle}^${bas.cle}`, haut, dx, bas, de: bas.personne, sautees: 0, union };
    liens.push(lien);
    vers.set(bas, [...vers.get(bas) ?? [], lien]);
    return lien;
  }

  // Trait de l'étape k-1 à l'étape k.
  function joindre(k: number) {
    const [avant, ici] = [posees[k - 1], posees[k]];
    if (pas[k - 1] === UNION) { if (!seTouchent(avant, ici)) suivis.add(relier(avant, 0, ici, true)); return; }
    const [parent, enfant, e] = pas[k - 1] === MONTE ? [ici, avant, personnes[k - 1]] : [avant, ici, personnes[k]];
    for (const l of filiation(parent, enfant) ?? [nouveau(parent, enfant, e)]) suivis.add(l);
  }

  // Du milieu du couple si l'autre parent est accolé.
  function nouveau(parent: Carte, enfant: Carte, e: PersonneLiee) {
    const autre = e.parents?.find((p) => p && p.ref !== parent.personne!.ref), sien = autre && parRef.get(autre.ref)?.find((c) => seTouchent(c, parent));
    if (!sien) return relier(parent, 0, enfant);
    const gauche = sien.x < parent.x ? sien : parent;
    return relier(gauche, gauche.l / 2, enfant);
  }

  // Lignée entièrement dans l'arbre.
  function reperer(c: Chemin) {
    let avant = posees[0];
    for (const [i, sens] of c.pas.entries()) {
      const ici = trouver(avant, c.personnes[i + 1], sens);
      if (!ici) return;
      evidentes.add(ici);
      for (const l of (sens === MONTE ? filiation(ici, avant) : filiation(avant, ici)) ?? []) suivis.add(l);
      avant = ici;
    }
  }

  // --- étapes absentes, de `debut` à `fin` ---
  function ajouter(debut: number, fin: number) {
    const avant = posees[debut - 1], blocs = decouper(debut, fin, avant.y), rangees = Map.groupBy(cartes.filter((c) => !c.relais), (c) => c.y);
    const libre = (decalage: number) => blocs.every((b) => {
      const g = b.x + decalage - carte.l / 2, d = g + b.cellules.length * carte.l, accolee = b.sens === UNION;
      return (rangees.get(b.y) ?? []).every((c) => c.x + c.l / 2 + (accolee && c === avant ? 0 : carte.ecart) <= g + 0.5 || c.x - c.l / 2 - (accolee && c === avant ? 0 : carte.ecart) >= d - 0.5);
    });
    const decalage = placesVoulues(blocs, avant).find(libre) ?? auBord(blocs, avant.x, rangees);
    for (const b of blocs) {
      const siennes = b.cellules.map(({ personne }, i) => poser(personne, b.x + decalage + i * carte.l, b.y, b.cellules.length, i, avant.generation));
      let k = b.premier;
      for (const [i, c] of b.cellules.entries()) if (c.chemin) posees[k++] = siennes[i];
      for (const [i, c] of siennes.entries()) if (i) couples.push({ un: siennes[i - 1], deux: c, nombre: null });
    }
    if (blocs[0].sens === UNION) accoler(avant, posees[debut]);
    for (let k = debut; k <= fin; k++) joindre(k);
  }

  function poser(personne: PersonneLiee, x: number, y: number, n: number, i: number, generation: number) {
    const connues = parRef.get(personne.ref) ?? [], cote = n < 2 ? '' : i === 0 ? 'gauche' : i === n - 1 ? 'droite' : 'milieu';
    const c: Carte = { cle: `${personne.ref}#lien${connues.length}`, personne, generation, rangee: 0, x, y, l: carte.l, h: carte.h, cote, places: 1 };
    cartes.push(c);
    parRef.set(personne.ref, [...connues, c]);
    return c;
  }

  // Un conjoint posé contre une carte forme un couple avec elle.
  function accoler(avant: Carte, conjoint: Carte) {
    couples.push({ un: avant, deux: conjoint, nombre: null });
    if (!seTouchent(avant, conjoint)) return;
    const [gauche, droite] = avant.x < conjoint.x ? [avant, conjoint] : [conjoint, avant];
    gauche.cote = ['droite', 'milieu'].includes(gauche.cote) ? 'milieu' : 'gauche';
    droite.cote = ['gauche', 'milieu'].includes(droite.cote) ? 'milieu' : 'droite';
  }

  // Rangée suivante dans ce sens : celle de l'arbre, ou de ces blocs, s'il y en a une.
  function rangee(y: number, sens: number, blocs: Bloc[]) {
    const ys = [...cartes.filter((c) => !c.relais), ...blocs].filter((c) => (c.y - y) * -sens > 1).map((c) => c.y);
    return ys.length ? ys.reduce((a, b) => (Math.abs(a - y) < Math.abs(b - y) ? a : b)) : y - sens * hauteur;
  }

  // Une rangée par pas qui monte ou descend ; des conjoints qui se suivent partagent la leur. `x` : milieu de la première carte, à un décalage près.
  function decouper(debut: number, fin: number, depart: number) {
    const blocs: Bloc[] = [];
    for (let k = debut; k <= fin; k++) {
      const sens = pas[k - 1], cellule = { personne: personnes[k], chemin: true }, dernier = blocs.at(-1);
      if (sens === UNION && dernier) dernier.cellules.push(cellule);
      else blocs.push({ y: sens === UNION ? depart : rangee(dernier?.y ?? depart, sens, blocs), sens, premier: k, cellules: [cellule], x: 0 });
    }
    let suivi = 0;  // d'où part, ou arrive, le trait de la rangée précédente
    for (const b of blocs) {
      const n = b.cellules.length, dernier = b.premier + n - 1, premier = b.cellules[0].personne;
      const vient = b.sens === MONTE ? autreParent(personnes[b.premier - 1], premier) : null, va = pas[dernier] === DESCEND ? autreParent(personnes[dernier + 1], personnes[dernier]) : null;
      const deux = vient && va && vient !== va, seul = vient ?? va, mari = !deux && n === 1 && seul && !aGauche(premier);
      const gauche = n === 1 && !deux ? (mari ? null : seul) : vient, droite = n === 1 && !deux ? (mari ? seul : null) : va;
      if (gauche) b.cellules.unshift({ personne: gauche, chemin: false });
      if (droite) b.cellules.push({ personne: droite, chemin: false });
      const entree = b.cellules.findIndex((c) => c.chemin), sortie = entree + n - 1, avecVient = vient && (vient === gauche ? -0.5 : 0.5), avecVa = va && (va === gauche ? -0.5 : 0.5);
      b.x = suivi - (entree + (b.sens === MONTE ? avecVient ?? 0 : 0)) * carte.l;
      suivi = b.x + (sortie + (pas[dernier] === DESCEND ? avecVa ?? 0 : 0)) * carte.l;
    }
    ecarter(blocs);
    return blocs;
  }

  // Un chemin qui monte puis redescend repasse par les mêmes rangées : à chaque changement de sens, la suite s'écarte juste assez de ce qui précède.
  function ecarter(blocs: Bloc[]) {
    let sens = blocs[0].sens;
    for (const [i, b] of blocs.entries()) {
      if (b.sens === UNION || b.sens === sens) continue;
      const change = sens !== UNION;
      sens = b.sens;
      if (!change) continue;
      let gauche = 0, droite = 0;
      for (let k = i; blocs[k]?.sens === sens; k++) {
        const suivant = blocs[k];
        for (const pose of blocs.slice(0, i)) {
          if (pose.y !== suivant.y) continue;
          droite = Math.max(droite, pose.x + pose.cellules.length * carte.l + carte.ecart - suivant.x);
          gauche = Math.max(gauche, suivant.x + suivant.cellules.length * carte.l + carte.ecart - pose.x);
        }
      }
      const ecart = droite <= gauche ? droite : -gauche;
      for (const suivant of blocs.slice(i)) suivant.x += ecart;
    }
  }

  function autreParent(enfant: PersonneLiee, parent: PersonneLiee) { return enfant.parents?.find((p) => p && p !== parent) ?? null; }

  // Décalages qui mettent la première rangée à sa place naturelle.
  function placesVoulues([premier]: Bloc[], avant: Carte) {
    if (premier.sens === UNION) {
      const n = premier.cellules.length, droite = avant.x + avant.l / 2 + carte.l / 2, gauche = avant.x - avant.l / 2 - (n - 0.5) * carte.l;
      const possibles = [...['', 'droite'].includes(avant.cote) ? [droite] : [], ...['', 'gauche'].includes(avant.cote) && n === 1 ? [gauche] : []];
      return (aGauche(premier.cellules[0].personne) ? possibles : possibles.reverse()).map((x) => x - premier.x);
    }
    const k = premier.premier, autre = premier.sens === DESCEND ? autreParent(personnes[k], personnes[k - 1]) : null;
    const sien = autre && parRef.get(autre.ref)?.find((c) => seTouchent(c, avant));
    return [sien ? (avant.x * sien.l + sien.x * avant.l) / (avant.l + sien.l) : avant.x];
  }

  // Au-delà de tout ce que comptent ces rangées.
  function auBord(blocs: Bloc[], x: number, rangees: Map<number, Carte[]>) {
    const voisines = blocs.flatMap((b) => rangees.get(b.y) ?? []), debut = Math.min(...blocs.map((b) => b.x - carte.l / 2)), fin = Math.max(...blocs.map((b) => b.x + (b.cellules.length - 0.5) * carte.l));
    const gauche = Math.min(...voisines.map((c) => c.x - c.l / 2)) - 3 * carte.ecart - fin, droite = Math.max(...voisines.map((c) => c.x + c.l / 2)) + 3 * carte.ecart - debut;
    return Math.abs(gauche - x) < Math.abs(droite - x) ? gauche : droite;
  }
}
