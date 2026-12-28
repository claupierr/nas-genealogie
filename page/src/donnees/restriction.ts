// Lignée réduite aux personnes à montrer. Une personne écartée qui mène à quelqu'un de montré laisse un relais à sa place : le dessin y passe en pointillé.
// Une branche qui ne mène plus à personne disparaît.
import type { PersonneLiee } from '../noyau/modeles.ts';

type Sens = 'parents' | 'couples';

/* centre : personne lue par donnees/sablier.ts, toujours montrée ; garde(p) : vrai pour une personne à montrer. Rend une copie de la lignée, où les
   personnes gardent leurs champs. Dans `parents`, null reste un parent inconnu et `undefined` est un parent écarté. Un relais : { relais: true, ref, parents,
   couples }, sans autre champ ni conjoint. */
export function restreindre(centre: PersonneLiee, garde: (p: PersonneLiee) => boolean): PersonneLiee {
  const copies = new Map<PersonneLiee, PersonneLiee>(), menent = { parents: new Map<PersonneLiee, boolean>(), couples: new Map<PersonneLiee, boolean>() };
  const suites = { parents: (p: PersonneLiee) => (p.parents ?? []).filter((q) => !!q), couples: (p: PersonneLiee) => (p.couples ?? []).flatMap((c) => c.enfants) };
  const montree = (p: PersonneLiee) => p === centre || garde(p);

  // Elle, ou quelqu'un au-delà d'elle dans ce sens, est montré.
  const mene = (p: PersonneLiee, sens: Sens): boolean => {
    const connus = menent[sens];
    if (!connus.has(p)) {
      connus.set(p, false);  // boucle dans les données : ne pas tourner
      connus.set(p, montree(p) || suites[sens](p).some((q) => mene(q, sens)));
    }
    return connus.get(p)!;
  };

  const copier = (p: PersonneLiee): PersonneLiee => {
    if (copies.has(p)) return copies.get(p)!;
    const copie = (montree(p) ? { ...p } : { relais: true, ref: p.ref }) as PersonneLiee;
    copies.set(p, copie);
    if (p.parents) copie.parents = p.parents.map((q) => (!q ? q : mene(q, 'parents') ? copier(q) : undefined));
    if (p.couples) {
      copie.couples = p.couples.map(({ conjoint, enfants }) => ({ conjoint: !copie.relais && conjoint && montree(conjoint) ? copier(conjoint) : null,
        enfants: enfants.filter((e) => mene(e, 'couples')).map(copier) }));
    }
    if (p.fratrie) copie.fratrie = p.fratrie.filter(montree).map(copier);
    return copie;
  };
  return copier(centre);
}
