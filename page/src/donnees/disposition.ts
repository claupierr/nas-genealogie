// Géométrie de l'arbre sablier, sans dessin : place chaque carte et chaque lien. La personne centrale est à l'origine (0, 0).
// Un couple forme un bloc : cartes accolées, le père à gauche, la mère à droite. Chaque génération est une rangée où l'ordre de gauche à
// droite est gardé, et où chaque bloc se tient au plus près de la personne à laquelle il se rattache : l'arbre reste serré près du centre.
// Un ascendant atteint par plusieurs branches n'a qu'une carte, au-dessus de tous ses descendants (donnees/ascendance.ts) : un lien part vers chaque enfant.
// Une génération dont personne n'est montré ne prend pas de hauteur.

import type { Fratrie, Noeud, PersonneLiee } from '../noyau/modeles.ts';
import type { Ascendant, Cellule, Famille, Union } from './ascendance.ts';
import { ranger as conjoints, reunirAscendance } from './ascendance.ts';

export interface Cadre { x1: number; x2: number; y1: number; y2: number }
export interface Mesures { l: number; h: number; ecart: number }
export interface Options { garde?: (p: PersonneLiee) => boolean; conjoints: boolean; fratries: boolean; carte: Mesures & { centrale: number }; pas: number; proches: number[] }
export interface Carte {
  cle: string; personne: PersonneLiee | null; generation: number; rangee: number; x: number; y: number; l: number; h: number; cote: string; role?: string; places: number;
  suite?: Carte; centrale?: boolean; accolee?: boolean; lettre?: string;  // A ou B, aux deux bouts d'un lien
  collateral?: boolean;  // un cousin, ou qui mène à lui
  relais?: boolean; depart?: Depart; sautees?: number;  // un relais n'est jamais dessiné
  passage?: boolean;     // un relais que le lien traverse de haut en bas, entre deux cartes de la rangée
}
interface Depart { haut: Carte; dx: number }
export interface Lien { cle: string; haut: Carte; dx: number; bas: Carte; de: PersonneLiee | null; sautees: number; union?: boolean }  // union : deux conjoints que leurs cartes ne montrent pas côte à côte
export interface Couple { un: Carte; deux: Carte; nombre: number | null }  // nombre : d'enfants qu'ils ont eus ensemble, null s'il n'est pas connu ici
export interface Disposition { cartes: Carte[]; liens: Lien[]; couples: Couple[]; cadre: Cadre; proche: Cadre; chemin?: Chemin }
export interface Chemin { cartes: Set<string>; liens: Set<string>; etapes: string[] }  // un lien à suivre (donnees/itineraire.ts) : des clés
interface Groupe extends Depart { enfants: PersonneLiee[] }
interface Bloc { cartes: Carte[]; attaches: Groupe[] }
interface Fil { enfant: Ascendant; famille: Famille; carte: Carte }  // d'un enfant (sa carte, ou le dernier passage) vers ses parents
interface Range { cible: number; cibles?: number[]; x: number; largeur: number; fil?: Fil; siens?: Fil[]; cellules?: Cellule[]; c?: Collateral }
interface Collateral { noeud: Noeud; parent: Collateral | null; fratrie: Fratrie; carte?: Carte }

// Une personne : { ref, sexe, parents: [père, mère] | absent, couples: [{ conjoint, enfants }] | absent, fratrie | absent } ; voir donnees/sablier.ts
// et donnees/restriction.ts pour les relais.

const PENTE = 0.06;         // hauteur entre deux rangées, par pixel du lien le plus étalé : les liens longs restent distincts
const PAS_MAX = 600;
const CROCHET = 16;         // au-dessus d'une fratrie dont les parents ne sont pas montrés : d'où partent les pointillés qui la réunissent

/* options : { conjoints, fratries, carte: { l, h, centrale (largeur), ecart }, pas (hauteur d'une génération), proches: [ascendantes, descendantes] }
   → { cartes, liens, couples, cadre (tout l'arbre), proche (générations proches) }
   carte : { cle, personne (null : parent inconnu), generation (négative au-dessus), x, y (milieu), l, h, cote ('', gauche, milieu, droite), role, places,
     collateral, suite (carte ou relais voisin en direction du centre), centrale (personne mise en avant), accolee (conjoint d'un descendant) }
   lien : { cle, haut, dx, bas, de, sautees } : du bas de la carte `haut`, à `dx` de son milieu, au haut de la carte `bas`, à la couleur de la personne
     `de` ; `sautees` : générations écartées entre les deux, 0 pour un lien direct */
export function disposer(centre: PersonneLiee, options: Options): Disposition {
  const { carte, pas } = options, couples: Couple[] = [], { cartes, poser, relier, finir } = feuille(carte), largeurRelais = 2 * carte.ecart;
  const poses: Collateral[] = [], places = new Map<Noeud, Carte>(), { racine, places: ascendants } = reunirAscendance(centre);
  const centrale = poser(centre, 0, 0, 0, { l: carte.centrale, centrale: true, rangee: 0 });
  const cartesDe = new Map([[racine, centrale]]), departs = new Map<Ascendant, { couple: Depart; pere?: Carte; mere?: Carte }>();  // enfant → ses parents montrés
  const bas = descendre(), collateraux = parAscendant();
  placerCousins(bas);
  const haut = monter();
  if (options.fratries) placerFratrie(haut, bas);
  relierCollateraux();
  const [ascendantes, descendantes] = options.proches;
  return { ...finir(), couples, proche: cadre(cartes.filter((c) => !c.collateral && !c.relais && c.rangee >= -ascendantes && c.rangee <= descendantes)) };

  // --- ascendants : renvoie d'où part le lien vers les enfants des parents de la personne centrale, { haut, dx }, ou null ---
  function monter(): Depart | null {
    let fils = filsDe(racine, centrale), y = 0, rangee = 0;
    for (let rang = 1; fils.length || collateraux.restants(rang).length; rang++) {
      const arrivees = Map.groupBy(fils, (f) => f.famille), range: Range[] = [], generation = -rang;
      for (const fil of fils) {
        // la fratrie du père à gauche du couple, celle de la mère à droite : il reste accolé
        const [gauche, droite] = fil.enfant.parents.map((q) => (q?.famille === fil.famille ? collateraux.prendre(q.personne, rang) : []).map(aPlacer));
        const siens = arrivees.get(fil.famille)!;
        range.push(...gauche);
        if (fil.famille.rang > rang) range.push({ fil, cible: fil.carte.x, x: 0, largeur: largeurRelais });
        else if (fil === auMilieu(siens)) range.push(bloc(fil, siens));
        range.push(...droite);
      }
      for (const c of collateraux.restants(rang)) {  // leur frère n'est pas sur cette rangée
        const place = aPlacer(c), k = range.findIndex((b) => b.cible > place.cible);
        range.splice(k < 0 ? range.length : k, 0, place);
      }
      const hauteur = ranger(range, pas), montree = range.some(({ cellules, c }) => (cellules ? !cellules[0].ascendant?.personne.relais : c && !c.noeud.personne.relais));
      if (montree) { y -= hauteur; rangee--; }
      fils = range.flatMap(({ x, largeur, fil, cellules, siens, c }): Fil[] => {
        if (c) { poserCollateral(c, generation, x, y, rangee); return []; }
        if (!cellules) return [montree ? passer(fil!, generation, x, y, rangee) : fil!];
        return poserFamille(fil!, siens!, cellules, generation, x - (largeur - carte.ecart) / 2, y, rangee);
      });
    }
    return departs.get(racine)?.couple ?? null;
  }

  // Ce qui monte d'une personne : vers le couple de ses parents, ou vers chacun s'ils ne se touchent pas.
  function filsDe(enfant: Ascendant, sienne: Carte): Fil[] {
    return [...new Set(enfant.parents.filter((q) => !!q).map((q) => q.famille))].map((famille) => ({ enfant, famille, carte: sienne }));
  }

  function auMilieu(siens: Fil[]) {
    const milieu = moyenne(siens), ecart = (f: Fil) => Math.abs(f.carte.x - milieu);
    return siens.reduce((a, b) => (ecart(b) < ecart(a) ? b : a));
  }

  function bloc(fil: Fil, siens: Fil[]): Range {
    const cellules = conjoints(fil.famille, (e) => siens.find((f) => f.enfant === e)!.carte.x);
    const largeur = cellules[0].ascendant?.personne.relais ? largeurRelais : cellules.length * carte.l;
    return { fil, siens, cellules, cible: moyenne(siens), cibles: siens.map((f) => f.carte.x), x: 0, largeur: largeur + carte.ecart };
  }

  // Les parents sont plus haut : leur lien traverse cette rangée entre deux cartes. En pointillé, il va tout droit, comme par-dessus toute génération écartée.
  function passer(fil: Fil, generation: number, x: number, y: number, rangee: number): Fil {
    if (fil.enfant.personne.relais || fil.famille.membres[0].personne.relais) return fil;
    const sienne = cartesDe.get(fil.enfant)!, passage = poser(null, generation, x, y, { cle: `${sienne.cle}~${rangee}`, suite: sienne, relais: true, passage: true, l: 0, rangee });
    relier(passage, 0, fil.carte, 0, fil.enfant.personne);
    return { ...fil, carte: passage };
  }

  function poserFamille(fil: Fil, siens: Fil[], cellules: Cellule[], generation: number, gauche: number, y: number, rangee: number): Fil[] {
    const suite = cartesDe.get(fil.enfant)!, posees: Carte[] = [];
    for (const [k, { ascendant, union, role }] of cellules.entries()) {
      const personne = ascendant?.personne ?? null;
      const c = personne?.relais ? { personne, relais: true, cle: `${suite.cle}>${role}`, x: gauche + largeurRelais / 2, y, suite } as Carte
        : poser(personne, generation, gauche + (k + 0.5) * carte.l, y, { role, rangee, suite: personne ? suite : cartesDe.get(union.enfants[0])!,
          cote: cellules.length < 2 ? '' : k === 0 ? 'gauche' : k === cellules.length - 1 ? 'droite' : 'milieu' });
      posees.push(c);
      if (ascendant) cartesDe.set(ascendant, c);
    }
    const carteDe = (union: Union, k: number) => posees[cellules.findIndex((c) => (union.deux[k] ? c.ascendant === union.deux[k] : union.deux[k] === null && !c.ascendant && c.union === union))];
    if (!posees[0].relais) for (const union of fil.famille.unions) {
      const [pere, mere] = [0, 1].map((k) => carteDe(union, k)), couple = depart(union, pere, mere);
      if (pere?.personne && mere?.personne) couples.push({ un: pere, deux: mere, nombre: union.enfants[0].personne.portee ?? null });
      for (const enfant of union.enfants) {
        departs.set(enfant, { couple, pere, mere });
        if (!enfant.personne.relais) relier(couple.haut, couple.dx, siens.find((f) => f.enfant === enfant)!.carte, 0, enfant.personne);
        else for (const { carte: vers, sautees } of affichees(enfant)) relier(couple.haut, couple.dx, vers, sautees);
      }
    }
    return cellules.flatMap(({ ascendant }, k) => (ascendant ? filsDe(ascendant, posees[k]) : []));
  }

  // Entre les deux parents ; s'ils ne se touchent pas, sous celui qui n'a eu d'enfants que de cette union.
  function depart({ deux }: Union, pere?: Carte, mere?: Carte): Depart {
    if (!pere || !mere) return { haut: (pere ?? mere)!, dx: 0 };
    if (Math.abs(pere.x - mere.x) < 1.5 * carte.l) return { haut: pere.x < mere.x ? pere : mere, dx: carte.l / 2 };
    const unions = (q: Ascendant | null | undefined) => (q ? q.famille.unions.filter((u) => u.deux.includes(q)).length : Infinity);
    return { haut: unions(deux[0]) < unions(deux[1]) ? pere : mere, dx: 0 };
  }

  // Cartes les plus proches en direction du centre, et nombre de générations écartées jusqu'à chacune.
  function affichees(a: Ascendant): { carte: Carte; sautees: number }[] {
    if (!a.personne.relais) return [{ carte: cartesDe.get(a)!, sautees: 0 }];
    const vers = new Map<Carte, number>();
    for (const e of a.famille.enfants) for (const { carte: c, sautees } of affichees(e)) vers.set(c, Math.min(sautees + 1, vers.get(c) ?? Infinity));
    return [...vers].map(([c, sautees]) => ({ carte: c, sautees }));
  }

  // --- cousins, oncles et tantes : de bas en haut comme les ascendants, chacun au-dessus de ceux auxquels il mène ---

  // Collatéraux de chaque ascendant, dans l'ordre de leur rangée. Celui qui est lui-même un ascendant a déjà sa carte.
  function parAscendant() {
    const connues = centre.cousins?.fratries ?? [], sommet = Math.max(0, ...connues.map((f) => f.generation)), listes = new Map<number, Map<string, Collateral[]>>(), vus = new Set<string>();
    const cle = (p: PersonneLiee, generation: number) => `${generation} ${p.ref}`;
    const enfantsDe = (c: Collateral) => c.noeud.enfants.map((noeud): Collateral => ({ noeud, parent: c, fratrie: c.fratrie }));
    const reunir = (p: PersonneLiee, generation: number, mere: boolean): Collateral[] => {
      if (generation > sommet || vus.has(cle(p, generation))) return [];
      vus.add(cle(p, generation));
      const siens = connues.filter((f) => f.ascendant === p && f.generation === generation).flatMap((fratrie) => fratrie.membres.map((noeud): Collateral => ({ noeud, parent: null, fratrie })));
      const loin = (p.parents ?? []).flatMap((q, k) => (q ? reunir(q, generation + 1, k === 1) : [])).flatMap(enfantsDe), tous = mere ? [...siens, ...loin] : [...loin, ...siens];
      if (!listes.has(generation)) listes.set(generation, new Map());
      listes.get(generation)!.set(p.ref, tous.filter((c) => !dejaAscendant(c)));
      return tous;
    };
    const cousins = [0, 1].map((k) => { const q = centre.parents?.[k]; return q ? reunir(q, 1, k === 1).flatMap(enfantsDe) : []; });
    const prendre = (p: PersonneLiee, generation: number) => { const siens = listes.get(generation), liste = siens?.get(p.ref) ?? []; siens?.delete(p.ref); return liste; };
    return { cousins, prendre, restants: (generation: number) => [...listes.get(generation)?.values() ?? []].flat() };
  }

  function dejaAscendant({ noeud: { personne } }: Collateral) { return !personne.relais && ascendants.has(personne); }
  function carteDu(c: Collateral) { return dejaAscendant(c) ? cartesDe.get(ascendants.get(c.noeud.personne)!) : c.carte; }

  // Au-dessus de ceux auxquels il mène.
  function aPlacer(c: Collateral): Range {
    const xs = c.noeud.enfants.map((e) => places.get(e)!.x);
    return { c, cible: (Math.min(...xs) + Math.max(...xs)) / 2, x: 0, largeur: largeurDuCollateral(c) + carte.ecart };
  }

  function largeurDuCollateral({ noeud }: Collateral) { return noeud.personne.relais ? largeurRelais : carte.l; }

  function poserCollateral(c: Collateral, generation: number, x: number, y: number, rangee: number) {
    const { personne } = c.noeud;
    c.carte = personne.relais ? { personne, relais: true, cle: '', x, y } as Carte : poser(personne, generation, x, y, { collateral: true, rangee });
    places.set(c.noeud, c.carte);
    poses.push(c);
  }

  // Les cousins, serrés de part et d'autre de la personne centrale et de ses frères et sœurs ; deux fratries se séparent d'un écart de plus.
  function placerCousins({ cartes: bloc }: Bloc) {
    const freres = options.fratries ? partager() : { aines: [], cadets: [] };
    for (const [k, siens] of collateraux.cousins.entries()) {
      const sens = k ? 1 : -1, bout = bloc.at(k ? -1 : 0)!, pris = (k ? freres.cadets : freres.aines).length;
      let bord = bout.x + sens * (bout.l / 2 + pris * (carte.l + carte.ecart)), parent: Collateral | null = null;
      for (const c of k ? siens : siens.toReversed()) {
        bord += sens * (parent === c.parent ? carte.ecart : 3 * carte.ecart);
        poserCollateral(c, 0, bord + sens * carte.l / 2, 0, 0);
        bord += sens * carte.l;
        ({ parent } = c);
      }
    }
  }

  function relierCollateraux() {
    const crochets = new Map<Carte, Carte>();
    for (const c of poses) {
      if (c.carte!.relais) continue;
      let sautees = 0, haut = c;
      for (; haut.parent && carteDu(haut.parent)?.relais; haut = haut.parent) sautees++;
      if (haut.parent) { const dessus = carteDu(haut.parent); if (dessus) relier(dessus, 0, c.carte!, sautees); continue; }
      const ascendant = ascendants.get(c.fratrie.ascendant), frere = ascendant && cartesDe.get(ascendant);
      if (!frere) continue;  // boucle dans les données : l'ascendant n'a pas été dessiné
      const { couple, pere, mere } = departs.get(ascendant) ?? {}, { communs } = c.fratrie, seul = communs === 1 ? pere : mere;
      const commun = communs === 0 ? couple : seul && { haut: seul, dx: 0 };
      if (commun) { relier(commun.haut, commun.dx, c.carte!, sautees); continue; }
      let crochet = crochets.get(frere);
      if (!crochet) {
        const [vers] = affichees(ascendant);
        crochet = poser(null, frere.generation - 1, frere.x, frere.y - carte.h / 2 - CROCHET, { cle: `fratrie#${frere.cle}`, suite: vers.carte, relais: true, l: 0, h: 0, rangee: vers.carte.rangee });
        crochets.set(frere, crochet);
        relier(crochet, 0, vers.carte, vers.sautees + 1);
      }
      relier(crochet, 0, c.carte!, sautees + 1);
    }
  }

  // --- descendants : renvoie le bloc de la personne centrale ---
  function descendre() {
    const premier = poserConjoints(centrale, 0);
    let blocs = [premier], y = 0, rangee = 0;
    for (let generation = 1; blocs.length; generation++) {
      const groupes = blocs.flatMap((b) => b.attaches).map((a) => ({ ...a, cible: a.haut.x + a.dx, x: 0,
        largeur: a.enfants.reduce((s, e) => s + largeurDe(e) + carte.ecart, 2 * carte.ecart) }));
      const hauteur = ranger(groupes, pas);
      if (groupes.some((g) => g.enfants.some((e) => !e.relais))) { y += hauteur; rangee++; }
      blocs = groupes.flatMap(({ haut: parent, dx, enfants, x, largeur }) => {
        const suite = parent.accolee ? parent.suite! : parent;
        let gauche = x - largeur / 2 + 1.5 * carte.ecart;
        return enfants.map((e) => {
          const debut = gauche;
          gauche += largeurDe(e) + carte.ecart;
          // un relais retient d'où partira le pointillé : la dernière carte montrée, au milieu de la bonne union
          if (e.relais) return poserConjoints({ personne: e, relais: true, x: debut + largeurRelais / 2, y, l: 0, suite, depart: parent.depart ?? { haut: parent, dx }, sautees: (parent.sautees ?? 0) + 1 } as Carte, generation);
          const c = poser(e, generation, debut + (aGauche(e) ? conjointsDe(e).length * carte.l : 0) + carte.l / 2, y, { suite, rangee });
          if (parent.relais) relier(parent.depart!.haut, parent.depart!.dx, c, parent.sautees); else relier(parent, dx, c);
          return poserConjoints(c, generation);
        });
      });
    }
    return premier;
  }

  function conjointsDe(p: PersonneLiee) { return options.conjoints ? [...new Set((p.couples ?? []).map((c) => c.conjoint).filter((c) => !!c))] : []; }
  function largeurDe(p: PersonneLiee) { return p.relais ? largeurRelais : (1 + conjointsDe(p).length) * carte.l; }

  // Conjoints accolés à la personne, le premier contre elle ; `attaches` : de gauche à droite, d'où partent les enfants de chaque union.
  function poserConjoints(sienne: Carte, generation: number): Bloc {
    const p = sienne.personne!, sens = aGauche(p) ? -1 : 1, conjoints = new Map<PersonneLiee | null, Carte>();
    for (const [k, conjoint] of conjointsDe(p).entries()) {
      conjoints.set(conjoint, poser(conjoint, generation, sienne.x + sens * (sienne.l / 2 + (k + 0.5) * carte.l), sienne.y, { suite: sienne, accolee: true, rangee: sienne.rangee }));
    }
    const bloc = [sienne, ...conjoints.values()];
    if (sens < 0) bloc.reverse();
    if (bloc.length > 1) for (const [k, c] of bloc.entries()) c.cote = k === 0 ? 'gauche' : k === bloc.length - 1 ? 'droite' : 'milieu';
    for (const { conjoint, nombre } of p.couples ?? []) if (conjoints.has(conjoint)) couples.push({ un: sienne, deux: conjoints.get(conjoint)!, nombre });
    const attaches = dejaVue(sienne) ? [] : (p.couples ?? []).filter((c) => c.enfants.length).map(({ conjoint, enfants }) => {
      const sa = conjoints.get(conjoint);
      if (!sa) return { haut: sienne, dx: 0, enfants };
      return sa === bloc[bloc.indexOf(sienne) + sens] ? { haut: sienne, dx: sens * sienne.l / 2, enfants } : { haut: sa, dx: 0, enfants };
    });
    attaches.sort((a, b) => a.haut.x + a.dx - b.haut.x - b.dx);
    return { cartes: bloc, attaches };
  }

  // --- fratrie de la personne centrale : aînés à gauche de son bloc, cadets à droite ---
  function partager() {
    const naissance = (p: PersonneLiee) => p.naissance ?? 9999, freres = centre.fratrie ?? [], aine = (p: PersonneLiee) => naissance(p) <= naissance(centre);
    return { aines: freres.filter(aine), cadets: freres.filter((p) => !aine(p)) };
  }

  function placerFratrie(parents: Depart | null, { cartes: bloc }: Bloc) {
    const { aines, cadets } = partager(), bords: Record<number, number> = { '-1': bloc[0].x - bloc[0].l / 2, 1: bloc.at(-1)!.x + bloc.at(-1)!.l / 2 };
    const poserFrere = (p: PersonneLiee, sens: number) => {
      const c = poser(p, 0, bords[sens] + sens * (carte.ecart + carte.l / 2), 0, { suite: parents?.haut ?? centrale, rangee: 0 });
      if (parents) relier(parents.haut, parents.dx, c);
      bords[sens] += sens * (carte.l + carte.ecart);
    };
    for (const p of aines.reverse()) poserFrere(p, -1);
    for (const p of cadets) poserFrere(p, 1);
  }
}

// Cartes et liens d'un dessin, avec leurs clés : une personne à plusieurs places (implexe) a une carte pour chacune.
function feuille(carte: Mesures) {
  const cartes: Carte[] = [], liens: Lien[] = [], vues = new Map<PersonneLiee, number>();
  return {
    cartes,
    poser(personne: PersonneLiee | null, generation: number, x: number, y: number, plus: Partial<Carte> = {}) {
      const rang = personne ? vues.get(personne) ?? 0 : 0;
      if (personne) vues.set(personne, rang + 1);
      const c = { cle: personne ? `${personne.ref}#${rang}` : `inconnu#${plus.suite!.cle}`, personne, generation, x, y, l: carte.l, h: carte.h, cote: '', places: 1, rangee: 0, ...plus };
      cartes.push(c);
      return c;
    },
    relier(haut: Carte, dx: number, bas: Carte, sautees = 0, de = bas.personne) {
      const lien = { cle: `${haut.cle}^${bas.cle}`, haut, dx, bas, de, sautees };
      liens.push(lien);
      return lien;
    },
    finir() {
      for (const c of cartes) c.places = c.personne ? vues.get(c.personne)! : 1;
      return { cartes, liens, cadre: cadre(cartes) };
    },
  };
}

// Mari à gauche, femme à droite.
export const aGauche = (p: PersonneLiee) => p.sexe === 'F';

// La même personne plus près du centre sur la même ligne : boucle dans les données, à ne pas suivre.
function dejaVue(c: Carte) {
  for (let s = c.suite; s; s = s.suite) if (s.personne === c.personne) return true;
  return false;
}

const moyenne = (fils: Fil[]) => fils.reduce((s, f) => s + f.carte.x, 0) / fils.length;

// Donne à chaque bloc { cible, largeur } sa place `x` : dans l'ordre, sans chevauchement, au plus près des cibles (moindres carrés).
// Des blocs qui se gênent forment un groupe, centré sur la moyenne de leurs cibles. Renvoie la hauteur à laisser pour les liens,
// qui vont jusqu'à chacune des `cibles` d'un bloc qui en a plusieurs.
export function ranger(blocs: { cible: number; cibles?: number[]; largeur: number; x?: number }[], pas: number) {
  const groupes: { somme: number; nombre: number }[] = [];  // { somme, nombre } : moyenne des écarts à une rangée serrée
  let debut = 0, etalement = 0, rang = 0;
  for (const b of blocs) {
    b.x = debut + b.largeur / 2;  // rangée serrée
    debut += b.largeur;
    let groupe = { somme: b.cible - b.x, nombre: 1 };
    for (let avant = groupes.at(-1); avant && avant.somme / avant.nombre >= groupe.somme / groupe.nombre; avant = groupes.at(-1)) {
      groupe = { somme: avant.somme + groupe.somme, nombre: avant.nombre + groupe.nombre };
      groupes.pop();
    }
    groupes.push(groupe);
  }
  for (const { somme, nombre } of groupes) {
    for (const b of blocs.slice(rang, rang += nombre)) {
      b.x! += somme / nombre;
      for (const cible of b.cibles ?? [b.cible]) etalement = Math.max(etalement, Math.abs(b.x! - cible));
    }
  }
  return Math.min(PAS_MAX, Math.max(pas, etalement * PENTE));
}

export function cadre(cartes: Carte[]): Cadre {
  const r = { x1: Infinity, x2: -Infinity, y1: Infinity, y2: -Infinity };  // pas Math.min(...cartes) : trop d'arguments sur un grand arbre
  for (const c of cartes) {
    r.x1 = Math.min(r.x1, c.x - c.l / 2); r.x2 = Math.max(r.x2, c.x + c.l / 2);
    r.y1 = Math.min(r.y1, c.y - c.h / 2); r.y2 = Math.max(r.y2, c.y + c.h / 2);
  }
  return r;
}

// Lignes dont allonger chaque carte pour écrire les métiers : autant à toutes celles d'un bloc, qui garde une seule hauteur. compter(carte) : celles que prend le sien.
export function lignesDeMetier(cartes: Carte[], compter: (c: Carte) => number) {
  const lignes = new Map<string, number>();
  for (const rangee of Map.groupBy(cartes.filter((c) => !c.relais), (c) => c.y).values()) {
    const blocs: Carte[][] = [];
    for (const c of rangee.sort((a, b) => a.x - b.x)) if (c.cote === 'milieu' || c.cote === 'droite') blocs.at(-1)!.push(c); else blocs.push([c]);
    for (const bloc of blocs) {
      const n = Math.max(...bloc.map(compter));
      if (n) for (const c of bloc) lignes.set(c.cle, n);
    }
  }
  return lignes;
}
