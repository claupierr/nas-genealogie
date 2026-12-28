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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::stockage::graphe::essais::graphe;

    /// 1 a 39 générations d'ancêtres ; 40 a autant de descendants.
    #[test]
    fn toutes_les_generations() {
        let enfants: Vec<[Id; 1]> = (1..40).map(|k| [k]).collect();
        let lignee: Vec<(Id, Id, &[Id])> = (1..40).zip(&enfants).map(|(k, e)| (k + 1, k + 101, &e[..])).collect();
        let s = rassembler(&graphe(&lignee), 1);
        assert_eq!((s.parents.len(), s.parents[&39], s.couples.len()), (39, (Some(40), Some(140)), 0));
        let s = rassembler(&graphe(&lignee), 40);
        assert_eq!((s.personnes[0], s.parents.len(), s.couples.len()), (40, 0, 39));
        assert_eq!(s.couples.iter().find(|(p, _)| *p == 2), Some(&(2, vec![(Some(102), vec![1])])));
    }

    /// Ni oncles ni neveux ; la fratrie de la personne centrale, ses demi-frères non ; toutes ses unions.
    #[test]
    fn lignee_seule() {
        let s = rassembler(&graphe(&[(3, 4, &[1, 2]), (3, 5, &[6]), (7, 0, &[3, 8]), (1, 9, &[10]), (1, 0, &[11]), (2, 0, &[12])]), 1);
        assert_eq!(s.personnes, Ensemble::from_iter([1, 2, 3, 4, 7, 9, 10, 11]));
        assert_eq!((s.fratrie, s.couples), (vec![2], vec![(1, vec![(Some(9), vec![10]), (None, vec![11])])]));
        assert_eq!(s.parents, Table::from_iter([(1, (Some(3), Some(4))), (3, (Some(7), None))]));
    }

    /// Un couple de deux frères et sœurs (implexe), puis une boucle dans les données.
    #[test]
    fn implexe_et_boucle() {
        let s = rassembler(&graphe(&[(2, 3, &[1]), (4, 5, &[2, 3])]), 1);
        assert_eq!((s.personnes.len(), s.parents[&2], s.parents[&3]), (5, (Some(4), Some(5)), (Some(4), Some(5))));
        assert_eq!(rassembler(&graphe(&[(2, 0, &[1]), (1, 0, &[2])]), 1).personnes.len(), 2);
    }
}
