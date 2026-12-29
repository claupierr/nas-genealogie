// Géométrie de l'arbre sablier, sans dessin : place chaque carte et chaque lien. La personne centrale est à l'origine (0, 0).
// Un couple forme un bloc : cartes accolées, le père à gauche, la mère à droite. Chaque génération est une rangée où l'ordre de gauche à
// droite est gardé, et où chaque bloc se tient au plus près de la personne à laquelle il se rattache : l'arbre reste serré près du centre.
// Une génération dont personne n'est montré ne prend pas de hauteur.

import type { Fratrie, Noeud, PersonneLiee } from '../noyau/modeles.ts';

export interface Cadre { x1: number; x2: number; y1: number; y2: number }
export interface Mesures { l: number; h: number; ecart: number }
export interface Options { garde?: (p: PersonneLiee) => boolean; conjoints: boolean; fratries: boolean; carte: Mesures & { centrale: number }; pas: number; proches: number[] }
export interface Carte {
  cle: string; personne: PersonneLiee | null; generation: number; rangee: number; x: number; y: number; l: number; h: number; cote: string; role?: string; places: number;
  suite?: Carte; centrale?: boolean; accolee?: boolean; numero?: number;
  collateral?: boolean;  // un cousin, ou qui mène à lui
  relais?: boolean; depart?: Depart; sautees?: number;  // un relais n'est jamais dessiné
}
interface Depart { haut: Carte; dx: number }
export interface Lien { cle: string; haut: Carte; dx: number; bas: Carte; de: PersonneLiee | null; sautees: number }
export interface Disposition { cartes: Carte[]; liens: Lien[]; cadre: Cadre; proche: Cadre; large?: Cadre; chemin?: Chemin }
export interface Chemin { cartes: Set<string>; liens: Set<string> }
interface Groupe extends Depart { enfants: PersonneLiee[] }
interface Bloc { cartes: Carte[]; attaches: Groupe[] }
interface Collateral { noeud: Noeud; parent: Collateral | null; fratrie: Fratrie; carte?: Carte }

// Une personne : { ref, sexe, parents: [père, mère] | absent, couples: [{ conjoint, enfants }] | absent, fratrie | absent } ; voir donnees/sablier.ts
// et donnees/restriction.ts pour les relais.

const PENTE = 0.06;         // hauteur entre deux rangées, par pixel du lien le plus étalé : les liens longs restent distincts
const PAS_MAX = 600;
const CROCHET = 16;         // au-dessus d'une fratrie dont les parents ne sont pas montrés : d'où partent les pointillés qui la réunissent

/* options : { conjoints, fratries, carte: { l, h, centrale (largeur), ecart }, pas (hauteur d'une génération), proches: [ascendantes, descendantes] }
   → { cartes, liens, cadre (tout l'arbre), proche (générations proches) }
   carte : { cle, personne (null : parent inconnu), generation (négative au-dessus), x, y (milieu), l, h, cote ('', gauche, milieu, droite), role, places,
     collateral, suite (carte ou relais voisin en direction du centre), centrale (personne mise en avant), accolee (conjoint d'un descendant) }
   lien : { cle, haut, dx, bas, de, sautees } : du bas de la carte `haut`, à `dx` de son milieu, au haut de la carte `bas`, à la couleur de la personne
     `de` ; `sautees` : générations écartées entre les deux, 0 pour un lien direct */
export function disposer(centre: PersonneLiee, options: Options): Disposition {
  const { carte, pas } = options, { cartes, poser, relier, finir } = feuille(carte), largeurRelais = 2 * carte.ecart;
  const poses: Collateral[] = [], places = new Map<Noeud, Carte>();
  const centrale = poser(centre, 0, 0, 0, { l: carte.centrale, centrale: true, rangee: 0 });
  const bas = descendre(), collateraux = parAscendant(), fratries = new Map<Carte, (Carte | null)[]>();  // enfant → ses parents montrés
  placerCousins(bas);
  const haut = monter();
  if (options.fratries) placerFratrie(haut, bas);
  relierCollateraux();
  const [ascendantes, descendantes] = options.proches;
  return { ...finir(), proche: cadre(cartes.filter((c) => !c.collateral && !c.relais && c.rangee >= -ascendantes && c.rangee <= descendantes)) };

  // --- ascendants : renvoie d'où part le lien vers les enfants des parents de la personne centrale, { haut, dx }, ou null ---
  function monter(): Depart | null {
    let suivantes: Carte[] = [centrale], y = 0, rangee = 0, parents: Depart | null = null;
    for (let generation = -1; suivantes.length; generation--) {
      const blocs = suivantes.filter((c) => c.personne?.parents?.some(Boolean) && !dejaVue(c)).map((enfant) => {
        const [p, m] = enfant.personne!.parents!, montres = [p, m].some((q) => q && !q.relais);
        const places = [{ q: p, role: 'père', l: 0 }, { q: m, role: 'mère', l: 0 }].filter(({ q }) => q || (q === null && montres));  // un inconnu ne se montre qu'à côté de quelqu'un
        for (const s of places) s.l = s.q?.relais ? largeurRelais : carte.l;
        return { enfant, places, montres, cible: enfant.x, x: 0, largeur: places.reduce((s, { l }) => s + l, carte.ecart) };
      });
      // la fratrie du père à gauche du couple, celle de la mère à droite : il reste accolé
      const cotes = (enfant: Carte) => enfant.personne!.parents!.map((q) => (q ? collateraux.prendre(q, -generation) : []).map((c) => {
        const xs = c.noeud.enfants.map((e) => places.get(e)!.x);
        return { c, cible: (Math.min(...xs) + Math.max(...xs)) / 2, x: 0, largeur: largeurDuCollateral(c) + carte.ecart };
      }));
      const voisins = new Map(blocs.map((b) => [b, cotes(b.enfant)])), aCote = [...voisins.values()].flat(2);
      const hauteur = ranger(blocs.flatMap((b) => { const [gauche, droite] = voisins.get(b)!; return [...gauche, b, ...droite]; }), pas);
      if (blocs.some((b) => b.montres) || aCote.some(({ c }) => !c.noeud.personne.relais)) { y -= hauteur; rangee--; }
      for (const { c, x } of aCote) poserCollateral(c, generation, x, y, rangee);
      suivantes = blocs.flatMap(({ enfant, places, x, largeur }) => {
        const vers = affichee(enfant), couple: Carte[] = [];
        let gauche = x - (largeur - carte.ecart) / 2;
        const posees = places.map(({ q, role, l }) => {
          const milieu = gauche + l / 2;
          gauche += l;
          if (q?.relais) return { personne: q, relais: true, cle: `${enfant.cle}>${role}`, x: milieu, y, suite: enfant } as Carte;
          const c = poser(q ?? null, generation, milieu, y, { role, suite: enfant, rangee });
          couple.push(c);
          return c;
        });
        if (couple.length > 1) [couple[0].cote, couple[1].cote] = ['gauche', 'droite'];
        const depart = couple.length ? { haut: couple[0], dx: couple.length > 1 ? carte.l / 2 : 0 } : null;
        if (depart) relier(depart.haut, depart.dx, vers.carte, vers.sautees);
        if (enfant === centrale) parents = depart;
        fratries.set(enfant, ['père', 'mère'].map((role) => couple.find((c) => c.role === role) ?? null));
        for (const c of posees) if (c.personne) collateraux.situer(c, -generation);
        return posees;
      });
    }
    return parents;
  }

  // Carte la plus proche en direction du centre, et nombre de générations écartées jusqu'à elle.
  function affichee(c: Carte) {
    let sautees = 0;
    for (; c.relais; c = c.suite!) sautees++;
    return { carte: c, sautees };
  }

  // --- cousins, oncles et tantes : de bas en haut comme les ascendants, chacun au-dessus de ceux auxquels il mène ---

  // Collatéraux de chaque ascendant, dans l'ordre de leur rangée. Un ascendant à plusieurs places n'en a qu'à la première.
  function parAscendant() {
    const connues = centre.cousins?.fratries ?? [], sommet = Math.max(0, ...connues.map((f) => f.generation)), listes = new Map<string, Collateral[]>(), vus = new Set<string>();
    const cle = (p: PersonneLiee, generation: number) => `${generation} ${p.ref}`;
    const enfantsDe = (c: Collateral) => c.noeud.enfants.map((noeud): Collateral => ({ noeud, parent: c, fratrie: c.fratrie }));
    const reunir = (p: PersonneLiee, generation: number, mere: boolean): Collateral[] => {
      if (generation > sommet || vus.has(cle(p, generation))) return [];
      vus.add(cle(p, generation));
      const siens = connues.filter((f) => f.ascendant === p && f.generation === generation).flatMap((fratrie) => fratrie.membres.map((noeud): Collateral => ({ noeud, parent: null, fratrie })));
      const loin = (p.parents ?? []).flatMap((q, k) => (q ? reunir(q, generation + 1, k === 1) : [])).flatMap(enfantsDe), tous = mere ? [...siens, ...loin] : [...loin, ...siens];
      listes.set(cle(p, generation), tous);
      return tous;
    };
    const cousins = [0, 1].map((k) => { const q = centre.parents?.[k]; return q ? reunir(q, 1, k === 1).flatMap(enfantsDe) : []; });
    const prendre = (p: PersonneLiee, generation: number) => { const liste = listes.get(cle(p, generation)) ?? []; listes.delete(cle(p, generation)); return liste; };
    const situees = new Map<string, Carte>();  // la première place de chaque ascendant, celle de sa fratrie
    const situer = (c: Carte, generation: number) => { const k = cle(c.personne!, generation); if (!situees.has(k)) situees.set(k, c); };
    return { cousins, prendre, situer, place: ({ ascendant, generation }: Fratrie) => situees.get(cle(ascendant, generation)) };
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
      for (; haut.parent?.carte!.relais; haut = haut.parent) sautees++;
      if (haut.parent) { relier(haut.parent.carte!, 0, c.carte!, sautees); continue; }
      const frere = collateraux.place(c.fratrie);
      if (!frere) continue;  // boucle dans les données : l'ascendant n'a pas été dessiné
      const [pere, mere] = fratries.get(frere) ?? [null, null], { communs } = c.fratrie, commun = communs === 1 ? pere : communs === 2 ? mere : pere ?? mere;
      if (commun) { relier(commun, communs === 0 && pere && mere ? carte.l / 2 : 0, c.carte!, sautees); continue; }
      let crochet = crochets.get(frere);
      if (!crochet) {
        const vers = affichee(frere);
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
export function feuille(carte: Mesures) {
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
    relier(haut: Carte, dx: number, bas: Carte, sautees = 0) {
      const lien = { cle: `${haut.cle}^${bas.cle}`, haut, dx, bas, de: bas.personne, sautees };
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
const aGauche = (p: PersonneLiee) => p.sexe === 'F';

// La même personne plus près du centre sur la même ligne : boucle dans les données, à ne pas suivre.
function dejaVue(c: Carte) {
  for (let s = c.suite; s; s = s.suite) if (s.personne === c.personne) return true;
  return false;
}

// Donne à chaque bloc { cible, largeur } sa place `x` : dans l'ordre, sans chevauchement, au plus près des cibles (moindres carrés).
// Des blocs qui se gênent forment un groupe, centré sur la moyenne de leurs cibles. Renvoie la hauteur à laisser pour les liens.
export function ranger(blocs: { cible: number; largeur: number; x?: number }[], pas: number) {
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
      etalement = Math.max(etalement, Math.abs(b.x! - b.cible));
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
