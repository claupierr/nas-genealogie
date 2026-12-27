// Géométrie de l'arbre sablier, sans dessin : place chaque carte et chaque lien. La personne centrale est à l'origine (0, 0).
// Un couple forme un bloc : cartes accolées, le père à gauche, la mère à droite. Chaque génération est une rangée où l'ordre de gauche à
// droite est gardé, et où chaque bloc se tient au plus près de la personne à laquelle il se rattache : l'arbre reste serré près du centre.

// Une personne : { ref, sexe, parents: [père, mère] | absent, couples: [{ conjoint, enfants }] | absent, fratrie | absent } ; voir donnees/sablier.js.

const PENTE = 0.06;         // hauteur entre deux rangées, par pixel du lien le plus étalé : les liens longs restent distincts
const PAS_MAX = 600;

/* options : { conjoints, fratries, carte: { l, h, centrale (largeur), ecart }, pas (hauteur d'une génération), proches: [ascendantes, descendantes] }
   → { cartes, liens, cadre (tout l'arbre), proche (générations proches) }
   carte : { cle, personne (null : parent inconnu), generation (négative au-dessus), x, y (milieu), l, h, cote ('', gauche, milieu, droite), role, places,
     suite (carte voisine en direction du centre), centrale (personne mise en avant), accolee (conjoint d'un descendant) }
   lien : { cle, haut, dx, bas, de } : du bas de la carte `haut`, à `dx` de son milieu, au haut de la carte `bas`, à la couleur de la personne `de` */
export function disposer(centre, options) {
  const { carte, pas } = options, { cartes, poser, relier, finir } = feuille(carte);
  const centrale = poser(centre, 0, 0, 0, { l: carte.centrale, centrale: true });
  const bas = descendre(), haut = monter();
  if (options.fratries && haut) placerFratrie(haut, bas);
  const [ascendantes, descendantes] = options.proches;
  return { ...finir(), proche: cadre(cartes.filter((c) => c.generation >= -ascendantes && c.generation <= descendantes)) };

  // --- ascendants : renvoie la carte du père de la personne centrale, d'où partent aussi les liens de la fratrie ---
  function monter() {
    let rangee = [centrale], y = 0, pere = null;
    for (let generation = -1; rangee.length; generation--) {
      const blocs = rangee.filter((c) => c.personne?.parents?.some(Boolean) && !dejaVue(c))
        .map((enfant) => ({ enfant, cible: enfant.x, largeur: 2 * carte.l + carte.ecart }));
      y -= ranger(blocs, pas);
      rangee = blocs.flatMap(({ enfant, x }) => {
        const [p, m] = enfant.personne.parents;
        const couple = [poser(p, generation, x - carte.l / 2, y, { cote: 'gauche', role: 'père', suite: enfant }),
          poser(m, generation, x + carte.l / 2, y, { cote: 'droite', role: 'mère', suite: enfant })];
        relier(couple[0], carte.l / 2, enfant);
        return couple;
      });
      pere ??= rangee[0];
    }
    return pere;
  }

  // --- descendants : renvoie le bloc de la personne centrale ---
  function descendre() {
    const premier = poserConjoints(centrale, 0);
    let rangee = [premier], y = 0;
    for (let generation = 1; rangee.length; generation++) {
      const groupes = rangee.flatMap((b) => b.attaches).map((a) => ({ ...a, cible: a.haut.x + a.dx,
        largeur: a.enfants.reduce((s, e) => s + largeurBloc(e, carte.l) + carte.ecart, 2 * carte.ecart) }));
      y += ranger(groupes, pas);
      rangee = groupes.flatMap(({ haut: parent, dx, enfants, x, largeur }) => {
        let gauche = x - largeur / 2 + 1.5 * carte.ecart;
        return enfants.map((e) => {
          const avant = aGauche(e) ? conjointsDe(e).length * carte.l : 0;
          const c = poser(e, generation, gauche + avant + carte.l / 2, y, { suite: parent.accolee ? parent.suite : parent });
          relier(parent, dx, c);
          gauche += largeurBloc(e, carte.l) + carte.ecart;
          return poserConjoints(c, generation);
        });
      });
    }
    return premier;
  }

  function conjointsDe(p) { return options.conjoints ? [...new Set((p.couples ?? []).map((c) => c.conjoint).filter(Boolean))] : []; }
  function largeurBloc(p, sienne) { return sienne + conjointsDe(p).length * carte.l; }

  // Conjoints accolés à la personne, le premier contre elle ; `attaches` : de gauche à droite, d'où partent les enfants de chaque union.
  function poserConjoints(sienne, generation) {
    const p = sienne.personne, sens = aGauche(p) ? -1 : 1, conjoints = new Map();
    for (const [k, conjoint] of conjointsDe(p).entries()) {
      conjoints.set(conjoint, poser(conjoint, generation, sienne.x + sens * (sienne.l / 2 + (k + 0.5) * carte.l), sienne.y, { suite: sienne, accolee: true }));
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
  function placerFratrie(pere, { cartes: bloc }) {
    const naissance = (p) => p.naissance ?? 9999, bords = { '-1': bloc[0].x - bloc[0].l / 2, 1: bloc.at(-1).x + bloc.at(-1).l / 2 };
    const poserFrere = (p, sens) => {
      relier(pere, carte.l / 2, poser(p, 0, bords[sens] + sens * (carte.ecart + carte.l / 2), 0, { suite: pere }));
      bords[sens] += sens * (carte.l + carte.ecart);
    };
    const freres = centre.fratrie ?? [], aines = freres.filter((p) => naissance(p) <= naissance(centre));
    for (const p of aines.reverse()) poserFrere(p, -1);
    for (const p of freres.filter((f) => naissance(f) > naissance(centre))) poserFrere(p, 1);
  }
}

// Cartes et liens d'un dessin, avec leurs clés : une personne à plusieurs places (implexe) a une carte pour chacune.
export function feuille(carte) {
  const cartes = [], liens = [], vues = new Map();
  return {
    cartes,
    poser(personne, generation, x, y, plus = {}) {
      const rang = personne ? vues.get(personne) ?? 0 : 0;
      if (personne) vues.set(personne, rang + 1);
      const c = { cle: personne ? `${personne.ref}#${rang}` : `inconnu#${plus.suite.cle}`, personne, generation, x, y, l: carte.l, h: carte.h, cote: '', ...plus };
      cartes.push(c);
      return c;
    },
    relier(haut, dx, bas) {
      const lien = { cle: `${haut.cle}^${bas.cle}`, haut, dx, bas, de: bas.personne };
      liens.push(lien);
      return lien;
    },
    finir() {
      for (const c of cartes) c.places = c.personne ? vues.get(c.personne) : 1;
      return { cartes, liens, cadre: cadre(cartes) };
    },
  };
}

// Mari à gauche, femme à droite.
const aGauche = (p) => p.sexe === 'F';

// La même personne plus près du centre sur la même ligne : boucle dans les données, à ne pas suivre.
function dejaVue(c) {
  for (let s = c.suite; s; s = s.suite) if (s.personne === c.personne) return true;
  return false;
}

// Donne à chaque bloc { cible, largeur } sa place `x` : dans l'ordre, sans chevauchement, au plus près des cibles (moindres carrés).
// Des blocs qui se gênent forment un groupe, centré sur la moyenne de leurs cibles. Renvoie la hauteur à laisser pour les liens.
export function ranger(blocs, pas) {
  const groupes = [];  // { somme, nombre } : moyenne des écarts à une rangée serrée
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
      b.x += somme / nombre;
      etalement = Math.max(etalement, Math.abs(b.x - b.cible));
    }
  }
  return Math.min(PAS_MAX, Math.max(pas, etalement * PENTE));
}

export function cadre(cartes) {
  const r = { x1: Infinity, x2: -Infinity, y1: Infinity, y2: -Infinity };  // pas Math.min(...cartes) : trop d'arguments sur un grand arbre
  for (const c of cartes) {
    r.x1 = Math.min(r.x1, c.x - c.l / 2); r.x2 = Math.max(r.x2, c.x + c.l / 2);
    r.y1 = Math.min(r.y1, c.y - c.h / 2); r.y2 = Math.max(r.y2, c.y + c.h / 2);
  }
  return r;
}
