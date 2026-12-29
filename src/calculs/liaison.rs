//! Ce qui relie deux personnes, pour le dessiner : leurs deux ascendances jusqu'aux ancêtres communs les plus proches, sinon le chemin par
//! mariage.

use super::consanguinite::{Branche, branches};
use super::parente::{self, Pas};
use crate::stockage::graphe::Graphe;
use crate::tables::{Ensemble, Id, Table};

pub struct Liaison {
    /// Sans doublon.
    pub personnes: Ensemble<Id>,
    /// De la première à la seconde ; vide si rien ne les relie.
    pub chemin: Vec<Id>,
    /// Entre deux personnes du chemin.
    pub pas: Vec<Pas>,
    /// Père et mère de chaque personne à développer.
    pub parents: Table<Id, (Option<Id>, Option<Id>)>,
    /// Ils ont un ancêtre commun.
    pub sang: bool,
    /// Tous leurs liens de sang, le chemin compris.
    pub branches: Vec<Branche>,
}

/// Ancêtre → (générations au plus court, son enfant sur cette ligne), la personne comprise.
type Ascendance = Table<Id, (i64, Option<Id>)>;

fn ascendance(graphe: &Graphe, p: Id) -> Ascendance {
    let mut vus = Ascendance::from_iter([(p, (0, None))]);
    let mut rang = 0;
    while let Some((&q, &(n, _))) = vus.get_index(rang) {
        for x in graphe.parents(q) {
            vus.entry(x).or_insert((n + 1, Some(q)));
        }
        rang += 1;
    }
    vus
}

/// De l'ancêtre à la personne dont c'est l'ascendance.
fn ligne(ascendance: &Ascendance, ancetre: Id) -> Vec<Id> {
    std::iter::successors(Some(ancetre), |p| ascendance[p].1).collect()
}

pub fn relier(graphe: &Graphe, a: Id, b: Id) -> Liaison {
    let (de_a, de_b) = (ascendance(graphe, a), ascendance(graphe, b));
    let plus_proche = de_a.iter().filter_map(|(x, (n, _))| de_b.get(x).map(|(m, _)| (n + m, *n, *m, *x))).min();
    let mut parents: Table<Id, (Option<Id>, Option<Id>)> = Table::default();
    let mut pas = Vec::new();
    let branches = if plus_proche.is_some() { branches(graphe, a, b).trouvees } else { Vec::new() };
    let chemin = if let Some((_, montees, descentes, ancetre)) = plus_proche {
        pas.extend((0..montees).map(|_| Pas::Monte).chain((0..descentes).map(|_| Pas::Descend)));
        for (ascendance, limite) in [(&de_a, montees), (&de_b, descentes)] {
            parents.extend(ascendance.iter().filter(|(_, (n, _))| *n < limite).filter_map(|(p, _)| Some((*p, graphe.pere_et_mere(*p)?))));
        }
        // une branche plus longue que le chemin monte au-delà
        for p in branches.iter().flat_map(|b| &b.lignes).flat_map(|l| &l[..l.len() - 1]) {
            parents.extend(graphe.pere_et_mere(*p).map(|couple| (*p, couple)));
        }
        let mut chemin = ligne(&de_a, ancetre);
        chemin.reverse();
        chemin.extend(&ligne(&de_b, ancetre)[1..]);
        chemin
    } else {
        let chemin = parente::chemin(graphe, a, b);
        for (&p, &q) in chemin.iter().zip(chemin.iter().skip(1)) {
            if let Some(couple) = graphe.pere_et_mere(p).filter(|(pere, mere)| [*pere, *mere].contains(&Some(q))) {
                pas.push(Pas::Monte);
                parents.insert(p, couple);
            } else if let Some((_, couple)) = graphe.unions(p).find(|(_, c)| c.enfants.contains(&q)) {
                pas.push(Pas::Descend);
                parents.insert(q, (couple.pere, couple.mere));
            } else {
                pas.push(Pas::Union);
            }
        }
        chemin
    };
    let personnes = chemin.iter().chain(parents.keys()).copied().chain(parents.values().flat_map(|(pere, mere)| [*pere, *mere]).flatten()).collect();
    Liaison { personnes, chemin, pas, parents, sang: plus_proche.is_some(), branches }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::stockage::graphe::essais::graphe;

    #[test]
    fn par_le_sang_puis_par_mariage() {
        let g = graphe(&[(1, 2, &[3, 4]), (3, 5, &[6]), (7, 8, &[5])]);
        let l = relier(&g, 6, 4);
        assert_eq!((l.chemin, l.sang), (vec![6, 3, 1, 4], true));
        assert_eq!(l.pas, [Pas::Monte, Pas::Monte, Pas::Descend]);
        assert_eq!(l.parents.keys().copied().collect::<Vec<_>>(), [6, 3, 5, 4]);
        let l = relier(&g, 7, 4);
        assert_eq!((l.chemin, l.sang), (vec![7, 5, 3, 1, 4], false));
        assert_eq!(l.pas, [Pas::Descend, Pas::Union, Pas::Monte, Pas::Descend]);
    }

    /// 1 et 2, cousins par 20 et 21 ; 3, leur autre grand-père ; 2 a épousé 9, dont le frère est 8.
    #[test]
    fn cousins_puis_alliance() {
        let g = graphe(&[(10, 11, &[1]), (12, 13, &[2]), (20, 21, &[10, 13]), (30, 31, &[20]), (40, 0, &[9, 8]), (2, 9, &[50])]);
        let nombres = |l: &Liaison| l.pas.iter().map(|p| p.nombre()).collect::<Vec<_>>();
        let l = relier(&g, 1, 2);
        assert_eq!((nombres(&l), l.sang), (vec![1, 1, -1, -1], true));
        assert_eq!(l.chemin, [1, 10, 20, 13, 2]);
        let couple = |pere, mere| (Some(pere), Some(mere));
        let attendus = Table::from_iter([(1, couple(10, 11)), (10, couple(20, 21)), (2, couple(12, 13)), (13, couple(20, 21))]);
        assert_eq!(l.parents, attendus); // pas au-delà des ancêtres communs
        assert_eq!(l.personnes.len(), 8);
        assert_eq!(relier(&g, 1, 30).chemin, [1, 10, 20, 30]);
        assert_eq!(nombres(&relier(&g, 30, 1)), [-1, -1, -1]);
        let l = relier(&g, 1, 8);
        assert_eq!((nombres(&l), l.sang), (vec![1, 1, -1, -1, 0, 1, -1], false));
        assert_eq!(l.chemin, [1, 10, 20, 13, 2, 9, 40, 8]);
        assert_eq!((l.parents[&9], l.parents[&8]), ((Some(40), None), (Some(40), None)));
        let l = relier(&g, 1, 99);
        assert!(l.chemin.is_empty() && l.parents.is_empty() && !l.sang);
    }

    /// 9 descend de 1 et 2 par son père, et par sa mère à une génération de plus : de quoi dessiner aussi cette ligne-là.
    #[test]
    fn branche_plus_longue() {
        let l = relier(&graphe(&[(1, 2, &[3, 4]), (4, 5, &[6]), (3, 6, &[9])]), 9, 1);
        assert_eq!(l.chemin, [9, 3, 1]);
        assert_eq!(l.branches.iter().map(|b| b.lignes[0].clone()).collect::<Vec<_>>(), [vec![9, 3, 1], vec![9, 6, 4, 1]]);
        assert_eq!(l.parents[&4], (Some(1), Some(2)));
    }

    /// Une boucle ne bloque pas ; un fichier donne une autre mère : le chemin par elle reste une descente, avec son couple.
    #[test]
    fn donnees_contradictoires() {
        assert_eq!(relier(&graphe(&[(2, 0, &[1]), (1, 0, &[2])]), 1, 2).chemin, [1, 2]);
        let l = relier(&graphe(&[(1, 2, &[5]), (1, 3, &[5])]), 3, 5);
        assert_eq!((l.pas, l.parents[&5]), (vec![Pas::Descend], (Some(1), Some(3))));
    }
}
