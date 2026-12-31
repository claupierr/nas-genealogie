// Ascendance où chacun ne figure qu'une fois, même atteint par plusieurs branches : qui se tient à côté de qui, et à quelle hauteur. Sans géométrie.
import type { PersonneLiee } from '../noyau/modeles.ts';

export interface Ascendant { personne: PersonneLiee; famille: Famille; parents: Parent[] }
type Parent = Ascendant | null | undefined;  // null : inconnu ; undefined : écarté
/* Des conjoints qui se touchent : un couple, ou plus si l'un d'eux a eu des enfants de plusieurs unions. Une personne écartée (relais) est seule dans la sienne.
   rang : générations au-dessus du centre, comptées par la branche la plus longue, pour que tout ancêtre soit au-dessus de tous ses descendants. */
export interface Famille { membres: Ascendant[]; unions: Union[]; enfants: Ascendant[]; rang: number }
export interface Union { deux: Parent[]; enfants: Ascendant[] }  // [père, mère]
export interface Cellule { ascendant: Ascendant | null; union: Union; role: string }  // ascendant : null pour un parent inconnu

const ROLES = ['père', 'mère'];

/* { racine, places } ; places : personne → sa place. Une seconde place, sans ses parents, ne reste que si la première était au-dessous d'elle-même : enfant d'un
   père et de sa fille, ou boucle dans les données. */
export function reunirAscendance(centre: PersonneLiee) {
  const places = new Map<PersonneLiee, Ascendant>(), aSuivre: Ascendant[] = [];
  const creer = (personne: PersonneLiee) => {
    const a = { personne, parents: [] } as unknown as Ascendant;
    a.famille = { membres: [a], unions: [], enfants: [], rang: 0 };
    return a;
  };
  const placer = (personne: PersonneLiee, enfant: Ascendant) => {
    const connue = places.get(personne);
    if (connue) return monte(connue.famille, enfant.famille) ? creer(personne) : connue;
    const a = creer(personne);
    places.set(personne, a);
    aSuivre.push(a);
    return a;
  };
  const racine = creer(centre), familles = new Set<Famille>();
  places.set(centre, racine);
  aSuivre.push(racine);
  for (const enfant of aSuivre) {  // la liste s'allonge pendant le parcours : les plus proches d'abord
    const recus = enfant.personne.parents ?? [];
    if (!recus.some(Boolean)) continue;
    let [pere, mere] = recus.map((q): Parent => (q ? placer(q, enfant) : q));
    if (pere && mere && !pere.personne.relais && !mere.personne.relais) {
      if (pere.famille !== mere.famille && (monte(pere.famille, mere.famille) || monte(mere.famille, pere.famille))) mere = creer(mere.personne);
      reunir(pere.famille, mere.famille);
      joindre(pere.famille, [pere, mere], enfant);
    } else {
      const inconnu = (q: Ascendant, autre: Parent) => (autre === null && !q.personne.relais ? null : undefined);  // il ne se montre qu'à côté de quelqu'un
      if (pere) joindre(pere.famille, [pere, inconnu(pere, mere)], enfant);
      if (mere) joindre(mere.famille, [inconnu(mere, pere), mere], enfant);
    }
    enfant.parents = [pere, mere];
  }
  for (const { parents } of aSuivre) for (const q of parents) if (q) familles.add(q.famille);
  const rang = (f: Famille): number => { if (!f.rang && f !== racine.famille) f.rang = 1 + Math.max(...f.enfants.map((e) => rang(e.famille))); return f.rang; };
  for (const f of familles) rang(f);
  return { racine, places };
}

// La seconde est-elle au-dessus de la première, ou la même ?
function monte(depart: Famille, but: Famille) {
  const vues = new Set([depart]);
  for (const f of vues) {
    if (f === but) return true;
    for (const { parents } of f.membres) for (const q of parents) if (q) vues.add(q.famille);
  }
  return false;
}

function reunir(a: Famille, b: Famille) {
  if (a === b) return;
  for (const m of b.membres) m.famille = a;
  for (const cle of ['membres', 'unions', 'enfants'] as const) (a[cle] as unknown[]).push(...b[cle]);
}

function joindre(famille: Famille, deux: Parent[], enfant: Ascendant) {
  let union = famille.unions.find((u) => u.deux[0] === deux[0] && u.deux[1] === deux[1]);
  if (!union) famille.unions.push(union = { deux, enfants: [] });
  union.enfants.push(enfant);
  famille.enfants.push(enfant);
}

/* Conjoints de gauche à droite, le père avant la mère. Plusieurs unions : chacun à côté de ceux avec qui il a eu des enfants, autant que possible.
   x(enfant) : où il est, pour que la première union soit du côté des siens. */
export function ranger(famille: Famille, x: (enfant: Ascendant) => number): Cellule[] {
  const { unions } = famille, cellules: Cellule[] = [], vus = new Set<Ascendant>();
  const siennes = (a: Ascendant) => unions.filter((u) => u.deux.includes(a));
  if (unions.length > 1) {
    const suivre = (a: Ascendant, union: Union) => {
      if (vus.has(a)) return;
      vus.add(a);
      cellules.push({ ascendant: a, union, role: ROLES[union.deux.indexOf(a)] });
      for (const u of siennes(a)) {
        const autre = u.deux.find((q) => q !== a);
        if (autre) suivre(autre, u); else if (autre === null) cellules.push({ ascendant: null, union: u, role: ROLES[u.deux.indexOf(null)] });
      }
    };
    const bout = famille.membres.find((a) => siennes(a).length < 2) ?? famille.membres[0];
    suivre(bout, siennes(bout)[0]);
    const milieu = ({ union }: Cellule) => union.enfants.reduce((s, e) => s + x(e), 0) / union.enfants.length;
    return milieu(cellules[0]) > milieu(cellules.at(-1)!) ? cellules.reverse() : cellules;
  }
  const [union] = unions;
  return union.deux.flatMap((q, k) => (q === undefined ? [] : [{ ascendant: q, union, role: ROLES[k] }]));
}
