//! Ce qui relie deux personnes, pour le suivre dans l'arbre de l'une d'elles : le chemin le plus court, puis tous leurs liens de sang.

use super::consanguinite::{Branche, Branches, branches};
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
    /// Père et mère de chaque personne citée, s'ils sont connus.
    pub parents: Table<Id, (Option<Id>, Option<Id>)>,
    /// Leurs liens de sang, le chemin compris s'il en est un ; seulement les premiers s'ils sont très nombreux.
    pub branches: Vec<Branche>,
    pub total: usize,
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

/// Par leur ancêtre commun le plus proche.
fn par_le_sang(graphe: &Graphe, a: Id, b: Id) -> Option<Vec<Id>> {
    let (de_a, de_b) = (ascendance(graphe, a), ascendance(graphe, b));
    let (.., ancetre) = de_a.iter().filter_map(|(x, (n, _))| de_b.get(x).map(|(m, _)| (n + m, *n, *m, *x))).min()?;
    let mut chemin = ligne(&de_a, ancetre);
    chemin.reverse();
    chemin.extend(&ligne(&de_b, ancetre)[1..]);
    Some(chemin)
}

/// Le chemin le plus court ; par le sang plutôt que par un mariage, à égalité.
pub fn chemin(graphe: &Graphe, a: Id, b: Id) -> Vec<Id> {
    let (sang, court) = (par_le_sang(graphe, a, b), parente::chemin(graphe, a, b));
    sang.filter(|s| s.len() <= court.len()).unwrap_or(court)
}

pub fn relier(graphe: &Graphe, a: Id, b: Id) -> Liaison {
    let chemin = chemin(graphe, a, b);
    let Branches { trouvees: branches, total } = branches(graphe, a, b);
    let mut parents: Table<Id, (Option<Id>, Option<Id>)> = Table::default();
    for p in chemin.iter().chain(branches.iter().flat_map(|b| &b.lignes).flatten()) {
        parents.extend(graphe.pere_et_mere(*p).map(|couple| (*p, couple)));
    }
    let mut pas = Vec::new();
    for (&p, &q) in chemin.iter().zip(chemin.iter().skip(1)) {
        let sens = parente::pas(graphe, p, q);
        if let Some((_, couple)) = graphe.unions(p).find(|(_, c)| sens == Pas::Descend && c.enfants.contains(&q)) {
            parents.insert(q, (couple.pere, couple.mere)); // celui de ses couples de parents par lequel passe le chemin
        }
        pas.push(sens);
    }
    let personnes = chemin.iter().chain(parents.keys()).copied().chain(parents.values().flat_map(|(pere, mere)| [*pere, *mere]).flatten()).collect();
    Liaison { personnes, chemin, pas, parents, branches, total }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::stockage::graphe::essais::graphe;

    #[test]
    fn par_le_sang_puis_par_mariage() {
        let g = graphe(&[(1, 2, &[3, 4]), (3, 5, &[6]), (7, 8, &[5])]);
        let l = relier(&g, 6, 4);
        assert_eq!(l.chemin, [6, 3, 1, 4]);
        assert_eq!(l.pas, [Pas::Monte, Pas::Monte, Pas::Descend]);
        assert_eq!(l.parents.keys().copied().collect::<Vec<_>>(), [6, 3, 4]);
        let l = relier(&g, 7, 4);
        assert_eq!(l.chemin, [7, 5, 3, 1, 4]);
        assert_eq!(l.pas, [Pas::Descend, Pas::Union, Pas::Monte, Pas::Descend]);
    }

    /// 1 et 2, cousins par 20 et 21 ; 3, leur autre grand-père ; 2 a épousé 9, dont le frère est 8.
    #[test]
    fn cousins_puis_alliance() {
        let g = graphe(&[(10, 11, &[1]), (12, 13, &[2]), (20, 21, &[10, 13]), (30, 31, &[20]), (40, 0, &[9, 8]), (2, 9, &[50])]);
        let nombres = |l: &Liaison| l.pas.iter().map(|p| p.nombre()).collect::<Vec<_>>();
        let l = relier(&g, 1, 2);
        assert_eq!(nombres(&l), [1, 1, -1, -1]);
        assert_eq!(l.chemin, [1, 10, 20, 13, 2]);
        let couple = |pere, mere| (Some(pere), Some(mere));
        let attendus = Table::from_iter([(1, couple(10, 11)), (10, couple(20, 21)), (20, couple(30, 31)), (13, couple(20, 21)), (2, couple(12, 13))]);
        assert_eq!(l.parents, attendus);
        assert_eq!(relier(&g, 1, 30).chemin, [1, 10, 20, 30]);
        assert_eq!(nombres(&relier(&g, 30, 1)), [-1, -1, -1]);
        let l = relier(&g, 1, 8);
        assert_eq!(nombres(&l), [1, 1, -1, -1, 0, 1, -1]);
        assert_eq!(l.chemin, [1, 10, 20, 13, 2, 9, 40, 8]);
        assert_eq!((l.parents[&9], l.parents[&8]), ((Some(40), None), (Some(40), None)));
        let l = relier(&g, 1, 99);
        assert!(l.chemin.is_empty() && l.parents.is_empty());
    }

    /// 9 descend de 1 et 2 par son père, et par sa mère à une génération de plus : de quoi dessiner aussi cette ligne-là.
    #[test]
    fn branche_plus_longue() {
        let l = relier(&graphe(&[(1, 2, &[3, 4]), (4, 5, &[6]), (3, 6, &[9])]), 9, 1);
        assert_eq!(l.chemin, [9, 3, 1]);
        assert_eq!(l.branches.iter().map(|b| b.lignes[0].clone()).collect::<Vec<_>>(), [vec![9, 3, 1], vec![9, 6, 4, 1]]);
        assert_eq!(l.parents[&4], (Some(1), Some(2)));
    }

    /// Cousins par leurs arrière-grands-parents, et mariés : le mariage est plus court. À égalité, le sang passe devant.
    #[test]
    fn le_plus_court() {
        let g = graphe(&[(1, 2, &[3, 4]), (3, 5, &[6]), (4, 7, &[8]), (6, 8, &[9])]);
        let l = relier(&g, 6, 8);
        assert_eq!((l.chemin, l.pas, l.branches.len()), (vec![6, 8], vec![Pas::Union], 1));
        let l = relier(&graphe(&[(1, 2, &[3, 4]), (3, 5, &[6]), (5, 4, &[])]), 6, 4);
        assert_eq!(l.chemin, [6, 5, 4]);
        let l = relier(&graphe(&[(5, 10, &[]), (10, 4, &[]), (1, 2, &[3, 4]), (3, 5, &[6])]), 6, 4); // 6, 5, 10, 4 est aussi court
        assert_eq!(l.chemin, [6, 3, 1, 4]);
    }

    /// Une boucle ne bloque pas ; un fichier donne une autre mère : le chemin par elle reste une descente, avec son couple.
    #[test]
    fn donnees_contradictoires() {
        assert_eq!(relier(&graphe(&[(2, 0, &[1]), (1, 0, &[2])]), 1, 2).chemin, [1, 2]);
        let l = relier(&graphe(&[(1, 2, &[5]), (1, 3, &[5])]), 3, 5);
        assert_eq!((l.pas, l.parents[&5]), (vec![Pas::Descend], (Some(1), Some(3))));
        // l'enfant commun est le seul lien entre 3, parent seul dans un fichier, et 1, de l'autre couple
        let l = relier(&graphe(&[(1, 2, &[5]), (3, 0, &[5])]), 3, 1);
        assert_eq!((l.chemin, l.pas), (vec![3, 5, 1], vec![Pas::Descend, Pas::Monte]));
    }
}
