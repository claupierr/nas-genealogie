// Lignée réduite aux personnes à montrer. Une personne écartée qui mène à quelqu'un de montré laisse un relais à sa place : le dessin y passe en pointillé.
// Une branche qui ne mène plus à personne disparaît.

/* centre : personne lue par donnees/sablier.js, toujours montrée ; garde(p) : vrai pour une personne à montrer. Rend une copie de la lignée, où les
   personnes gardent leurs champs. Dans `parents`, null reste un parent inconnu et `undefined` est un parent écarté. Un relais : { relais: true, ref, parents,
   couples }, sans autre champ ni conjoint. */
export function restreindre(centre, garde) {
  const copies = new Map(), menent = { parents: new Map(), couples: new Map() };
  const suites = { parents: (p) => (p.parents ?? []).filter(Boolean), couples: (p) => (p.couples ?? []).flatMap((c) => c.enfants) };
  const montree = (p) => p === centre || garde(p);

  // Elle, ou quelqu'un au-delà d'elle dans ce sens, est montré.
  const mene = (p, sens) => {
    const connus = menent[sens];
    if (!connus.has(p)) {
      connus.set(p, false);  // boucle dans les données : ne pas tourner
      connus.set(p, montree(p) || suites[sens](p).some((q) => mene(q, sens)));
    }
    return connus.get(p);
  };

  const copier = (p) => {
    if (copies.has(p)) return copies.get(p);
    const copie = montree(p) ? { ...p } : { relais: true, ref: p.ref };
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
