//! Arbre sablier : tous les ascendants directs d'une personne et tous ses descendants, avec leurs conjoints, sans placement (la page s'en charge).

use crate::stockage::graphe::{Foyer, Graphe, enfants_une_fois};
use crate::tables::{Ensemble, Id, Table};

pub struct Sablier {
    /// Sans doublon, la personne centrale d'abord.
    pub personnes: Ensemble<Id>,
    /// Ascendant (ou personne centrale) → son père et sa mère.
    pub parents: Table<Id, (Option<Id>, Option<Id>)>,
    /// Descendant (ou personne centrale) → ses unions.
    pub couples: Vec<(Id, Vec<Foyer>)>,
    /// De la personne centrale seulement.
    pub fratrie: Vec<Id>,
}

fn unions(graphe: &Graphe, p: Id) -> Vec<Foyer> {
    let mut unions: Vec<Foyer> = graphe.unions(p).map(|(_, c)| (c.conjoint_de(p), c.enfants.clone())).collect();
    enfants_une_fois(&mut unions);
    unions.retain(|(conjoint, enfants)| conjoint.is_some() || !enfants.is_empty());
    unions
}

pub fn rassembler(graphe: &Graphe, centre: Id) -> Sablier {
    let parents: Table<Id, _> = graphe.ascendants(centre).into_keys().filter_map(|p| Some((p, graphe.pere_et_mere(p)?))).collect();
    let mut descendants: Vec<Id> = graphe.descendants(centre).into_iter().collect();
    descendants.sort_unstable();
    let couples: Vec<(Id, Vec<Foyer>)> = descendants.into_iter().map(|p| (p, unions(graphe, p))).filter(|(_, u)| !u.is_empty()).collect();
    let fratrie: Vec<Id> =
        graphe.origine.get(&centre).into_iter().flat_map(|c| &graphe.couples[c].enfants).filter(|e| **e != centre).copied().collect();
    let mut personnes = Ensemble::from_iter([centre]);
    personnes.extend(parents.keys());
    personnes.extend(parents.values().flat_map(|(pere, mere)| [*pere, *mere]).flatten());
    personnes.extend(&fratrie);
    personnes.extend(couples.iter().flat_map(|(_, u)| u).flat_map(|(conjoint, enfants)| conjoint.iter().chain(enfants)));
    Sablier { personnes, parents, couples, fratrie }
}
