// Lien entre deux personnes : la ligne qui les joint au milieu, et de part et d'autre le reste des deux ascendances jusqu'aux ancêtres communs.
import { lire } from '../noyau/api.ts';
import type { PersonneLiee } from '../noyau/modeles.ts';
import type { Carte, Disposition, Options } from './disposition.ts';
import { cadre, feuille } from './disposition.ts';
import type { PersonnesRecues } from './listes.ts';
import { lirePersonnesLiees } from './listes.ts';
import { chargerParente } from './parente.ts';

const MONTE = 1, DESCEND = -1, UNION = 0;  // comme calculs/parente.rs

export interface Liaison { chemin: PersonneLiee[]; pas: number[]; sang: boolean }
interface LiaisonRecue extends PersonnesRecues { chemin: number[]; pas: number[]; sang: boolean }
interface Autre { personne: PersonneLiee | null | undefined; role?: string; chemin?: boolean; commun?: boolean }
interface Bloc {
  sens: number | null; rangee: number; personnes: PersonneLiee[]; cellules: Autre[]; cartes: Carte[]; suite?: Carte; x: number;
  rangEntree: number; rangSortie: number; partenaireEntree: number; partenaireSortie: number;
}

/* { chemin: [personnes], pas: [MONTE, DESCEND ou UNION entre deux personnes], sang } ; chemin vide si rien ne les relie.
   Une personne à développer porte `parents` ([père, mère], null si inconnu). */
export function lireLiaison(recu: LiaisonRecue): Liaison {
  const personnes = lirePersonnesLiees(recu), { chemin, pas, sang } = recu;
  return { chemin: chemin.map((k) => personnes[k]), pas, sang };
}

// Place que prend une nouvelle personne : celle de la plus proche des deux en parenté. `un`, `deux` : longueur du chemin jusqu'à chacune, 0 si rien ne
// les relie. À égalité, ou sans lien : la seconde, et `proche` est faux.
export const placeLaPlusProche = (un: number, deux: number) => ({ place: un && (!deux || un < deux) ? 1 : 2, proche: un !== deux });

export async function chercherPlace(ref: string, un: string, deux: string) {
  const [versUn, versDeux] = await Promise.all([chargerParente(ref, un), chargerParente(ref, deux)]);
  return placeLaPlusProche(versUn.chemin.length, versDeux.chemin.length);
}

export const chargerLiaison = async (un: string, deux: string) => lireLiaison(await lire<LiaisonRecue>(`/api/liaison?de=${encodeURIComponent(un)}&a=${encodeURIComponent(deux)}`));

// La première personne est à l'origine, à gauche ; la seconde à droite. Même résultat que `disposer`, avec `chemin` : { cartes, liens } à mettre en évidence.
// garde(p) : vrai pour une personne à montrer ; la ligne et les ancêtres communs le sont toujours.
export function disposerLiaison({ chemin, pas, sang }: Liaison, { carte, pas: hauteur, garde = () => true }: Pick<Options, 'carte' | 'pas' | 'garde'>): Disposition {
  const dessin = feuille(carte), blocs = decouper(chemin, pas, garde), evidentes: Carte[] = [], suivis = [];
  situer(blocs, carte);
  for (const [j, b] of blocs.entries()) {
    const avant = blocs[j - 1];
    b.suite = avant?.cartes.at(avant.rangSortie);
    b.cartes = b.cellules.map((c, k) => dessin.poser(c.personne ?? null, b.rangee, b.x + k * carte.l, b.rangee * hauteur, {
      cote: b.cellules.length < 2 ? '' : k === 0 ? 'gauche' : k === b.cellules.length - 1 ? 'droite' : 'milieu', role: c.role, suite: b.suite ?? ({} as Carte) }));
    evidentes.push(...b.cartes.filter((_, k) => b.cellules[k].chemin || b.cellules[k].commun));
    if (b.sens === MONTE) suivis.push(joindre(b, b.rangEntree, b.partenaireEntree, b.suite!));
    if (b.sens === DESCEND) suivis.push(joindre(avant, avant.rangSortie, avant.partenaireSortie, b.cartes[b.rangEntree]));
  }
  if (sang) {
    const sommet = pas.lastIndexOf(MONTE) + 1, un = blocs.slice(0, sommet + 1), deux = blocs.slice(sommet).reverse();
    if (un.length > 1 && deux.length > 1) { developper(un, -1); developper(deux, 1); }
    // l'une descend de l'autre : une seule ascendance, ouverte des deux côtés de la ligne
    else for (const sens of [-1, 1]) developper(un.length > 1 ? un : deux, sens, (c) => (c.cote === 'gauche') === (sens < 0));
  }
  for (const [k, c] of [evidentes[0], evidentes.at(-1)!].entries()) Object.assign(c, { centrale: true, numero: k + 1 });
  return { ...dessin.finir(), proche: cadre(blocs.flatMap((b) => b.cartes)),
    chemin: { cartes: new Set(evidentes.map((c) => c.cle)), liens: new Set(suivis.map((l) => l.cle)) } };

  // Lien du couple formé par la carte `rang` du bloc et son partenaire, vers leur enfant.
  function joindre(b: Bloc, rang: number, partenaire: number, enfant: Carte) {
    return dessin.relier(b.cartes[partenaire < 0 ? rang : Math.min(rang, partenaire)], partenaire < 0 ? 0 : carte.l / 2, enfant);
  }

  // Ascendance hors de la ligne, en s'éloignant d'elle : `ligne` va des blocs de la personne à celui des ancêtres communs, non dépassés.
  function developper(ligne: Bloc[], sens: number, retenir: (c: Carte) => boolean = () => true) {
    let enfants: Carte[] = [];
    for (const [i, b] of ligne.entries()) {
      const dessus = ligne[i + 1];
      if (!dessus) return;
      enfants.unshift(...b.cartes.filter((c, k) => !b.cellules[k].chemin && retenir(c)));
      let bord = (sens < 0 ? dessus.x - carte.l / 2 : dessus.x + (dessus.cellules.length - 0.5) * carte.l) + sens * carte.ecart;
      enfants = enfants.filter((c) => c.personne?.parents?.some(Boolean)).flatMap((enfant) => {
        const [p, m] = enfant.personne!.parents!, places: [PersonneLiee | null | undefined, string, string, number][] = [[p, 'gauche', 'père', -1], [m, 'droite', 'mère', 1]], montres = places.filter(([q]) => (q ? garde(q) : [p, m].some((x) => x && garde(x))));
        if (!montres.length) return [];
        const demi = montres.length * carte.l / 2, x = sens < 0 ? Math.min(enfant.x, bord - demi) : Math.max(enfant.x, bord + demi), deux = montres.length > 1;
        const couple = montres.map(([q, cote, role, s]) =>
          dessin.poser(q ?? null, dessus.rangee, deux ? x + s * carte.l / 2 : x, dessus.rangee * hauteur, { cote: deux ? cote : '', role, suite: enfant }));
        dessin.relier(couple[0], deux ? carte.l / 2 : 0, enfant);
        bord = x + sens * (demi + carte.ecart);
        return sens < 0 ? couple.reverse() : couple;
      });
    }
  }
}

// Un bloc par rangée du chemin : des conjoints qui se suivent, avec l'autre parent de l'enfant d'où l'on vient et de celui où l'on va.
function decouper(chemin: PersonneLiee[], pas: number[], garde: (p: PersonneLiee) => boolean) {
  const blocs = [{ sens: null, rangee: 0, personnes: [chemin[0]] } as unknown as Bloc];
  for (const [k, sens] of pas.entries()) {
    if (sens === UNION) blocs.at(-1)!.personnes.push(chemin[k + 1]);
    else blocs.push({ sens, rangee: blocs.at(-1)!.rangee - sens, personnes: [chemin[k + 1]] } as unknown as Bloc);
  }
  for (const [j, b] of blocs.entries()) {
    let vient = b.sens === MONTE ? autreParent(b.personnes[0], blocs[j - 1].personnes.at(-1)!) : null;
    let va = blocs[j + 1]?.sens === DESCEND ? autreParent(b.personnes.at(-1)!, blocs[j + 1].personnes[0]) : null;
    if (!(vient && va && vient.personne === va.personne)) [vient, va] = [vient, va].map((x) => (x?.personne && !garde(x.personne) ? null : x));  // sinon : ancêtre commun
    const milieu = b.personnes.map((personne): Autre => ({ personne, chemin: true })), seul = vient ?? va;
    let gauche: Autre | null = null, droite: Autre | null = null;
    if (milieu.length === 1 && seul && (!vient || !va || vient.personne === va.personne)) {
      seul.commun = !!(vient && va && seul.personne);  // ancêtre commun lui aussi
      if (seul.role === 'père') gauche = seul; else droite = seul;
    } else {  // deux unions, ou un conjoint sur le chemin : chaque autre parent du côté de son enfant
      gauche = vient?.personne ? vient : null;
      droite = va?.personne ? va : null;
    }
    b.cellules = [gauche, ...milieu, droite].filter((c) => !!c);
    b.rangEntree = gauche ? 1 : 0;
    b.rangSortie = b.rangEntree + milieu.length - 1;
    const rang = (autre: Autre | null) => (autre ? b.cellules.findIndex((c) => !c.chemin && c.personne === autre.personne) : -1);
    b.partenaireEntree = rang(vient);
    b.partenaireSortie = rang(va);
  }
  return blocs;
}

function autreParent(parent: PersonneLiee, enfant: PersonneLiee): Autre {
  const k = enfant.parents![0] === parent ? 1 : 0;
  return { personne: enfant.parents![k], role: ['père', 'mère'][k] };
}

// Donne à chaque bloc `x`, milieu de sa première carte. Une montée ou une descente suit une verticale, à droite de ce qui est déjà placé.
function situer(blocs: Bloc[], { l, ecart }: { l: number; ecart: number }) {
  const droite = new Map<number, number>();  // rangée → bord droit occupé
  const occuper = (b: Bloc) => droite.set(b.rangee, b.x + (b.cellules.length - 0.5) * l);
  const place = (b: Bloc, x: number) => Math.max(0, (droite.get(b.rangee) ?? -Infinity) + 2 * ecart + l / 2 - x);  // décalage nécessaire
  blocs[0].x = 0;
  occuper(blocs[0]);
  for (let j = 1; j < blocs.length;) {
    const colonne: Bloc[] = [], avant = blocs[j - 1];
    let suivi = avant.x + avant.rangSortie * l;
    for (const { sens } = blocs[j]; blocs[j]?.sens === sens; j++) {
      const b = blocs[j];
      b.x = suivi - b.rangEntree * l;
      suivi = b.x + b.rangSortie * l;
      colonne.push(b);
    }
    const decalage = Math.max(...colonne.map((b) => place(b, b.x)));
    for (const b of colonne) b.x += decalage;
    if (avant.sens === MONTE) {  // sommet : au milieu de ses deux enfants
      const enfant = blocs[blocs.indexOf(avant) - 1], milieu = (enfant.x + enfant.rangSortie * l + colonne[0].x + colonne[0].rangEntree * l) / 2;
      const x = milieu - (avant.cellules.length - 1) * l / 2;
      if (x > avant.x) { avant.x = x; occuper(avant); }
    }
    for (const b of colonne) occuper(b);
  }
}
