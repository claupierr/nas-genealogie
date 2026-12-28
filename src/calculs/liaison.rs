//! Ce qui relie deux personnes, pour le dessiner : leurs deux ascendances jusqu'aux ancêtres communs les plus proches, sinon le chemin par
//! mariage.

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
    let chemin = if let Some((_, montees, descentes, ancetre)) = plus_proche {
        pas.extend((0..montees).map(|_| Pas::Monte).chain((0..descentes).map(|_| Pas::Descend)));
        for (ascendance, limite) in [(&de_a, montees), (&de_b, descentes)] {
            parents.extend(ascendance.iter().filter(|(_, (n, _))| *n < limite).filter_map(|(p, _)| Some((*p, graphe.pere_et_mere(*p)?))));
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
    Liaison { personnes, chemin, pas, parents, sang: plus_proche.is_some() }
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
}
