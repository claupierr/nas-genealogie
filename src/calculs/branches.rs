//! Branche de chaque personne : son fichier, ou la descendance commune du couple qui réunit deux familles.

use super::reunion::Union;
use crate::tables::{Ensemble, Id, Table, premier_max};

const COMMUNE: i64 = 0;

/// Enfant → ses parents connus, dans tous les fichiers.
pub type Parents = Table<Id, Ensemble<Id>>;

fn ascendance(depart: Id, parents: &Parents) -> Ensemble<Id> {
    let (mut vus, mut pile) = (Ensemble::default(), vec![depart]);
    while let Some(q) = pile.pop() {
        for p in parents.get(&q).into_iter().flatten() {
            if vus.insert(*p) {
                pile.push(*p);
            }
        }
    }
    vus
}

/// Personnes ancêtres d'elles-mêmes, triées. Retire tour à tour ceux dont tous les parents sont retirés : il ne reste que les boucles et leur
/// descendance, départagées ensuite.
pub fn boucles(parents: &Parents) -> Vec<Id> {
    let mut enfants: Table<Id, Vec<Id>> = Table::default();
    let mut restant: Table<Id, usize> = Table::default();
    for (enfant, siens) in parents {
        restant.insert(*enfant, siens.len());
        for p in siens {
            enfants.entry(*p).or_default().push(*enfant);
        }
    }
    let mut pile: Vec<Id> = enfants.keys().filter(|p| restant.get(*p).is_none_or(|n| *n == 0)).copied().collect();
    while let Some(p) = pile.pop() {
        for e in enfants.get(&p).into_iter().flatten() {
            restant[e] -= 1;
            if restant[e] == 0 {
                pile.push(*e);
            }
        }
    }
    let mut trouvees: Vec<Id> = restant.into_iter().filter(|(p, n)| *n > 0 && ascendance(*p, parents).contains(p)).map(|(p, _)| p).collect();
    trouvees.sort_unstable();
    trouvees
}

/// (personne → branche, couple de jonction). Sans couple de jonction, chacun garde la couleur de son premier fichier.
pub fn repartir(
    fichiers_de: &Table<Id, Ensemble<i64>>,
    unions: &[Union],
    enfants: &Table<Id, Vec<Id>>,
    parents: &Parents,
) -> (Table<Id, i64>, Option<(Id, Id)>) {
    // fichier → nombre d'ancêtres connus de ce seul fichier
    let origines = |p: Id| {
        let mut compte: Table<i64, i64> = Table::default();
        for a in ascendance(p, parents) {
            if let [seul] = fichiers_de[&a].iter().collect::<Vec<_>>()[..] {
                *compte.entry(*seul).or_default() += 1;
            }
        }
        compte.sort_unstable_keys();
        compte
    };
    let partagees: Table<Id, Table<i64, i64>> = fichiers_de.iter().filter(|(_, f)| f.len() > 1).map(|(p, _)| (*p, origines(*p))).collect();
    let mut branches: Table<Id, i64> = fichiers_de
        .iter()
        .map(|(p, f)| {
            let dominant = partagees.get(p).and_then(|o| premier_max(o, |(_, n)| **n)).map(|(fichier, _)| *fichier);
            (*p, dominant.unwrap_or_else(|| f.iter().copied().min().unwrap_or(COMMUNE)))
        })
        .collect();
    // jonction : chaque conjoint a toute son ascendance dans une branche, et pas la même (un descendant commun, lui, a les deux) ;
    // s'il y en a plusieurs, l'ascendance la plus large l'emporte
    let mut jonctions = Vec::new();
    for u in unions {
        let (Some(pere), Some(mere)) = (u.pere, u.mere) else { continue };
        if partagees.contains_key(&pere) || partagees.contains_key(&mere) {
            let [a, b] = [pere, mere].map(|p| partagees.get(&p).cloned().unwrap_or_else(|| origines(p)));
            if a.len() == 1 && b.len() == 1 && a.keys().next() != b.keys().next() {
                jonctions.push((a[0] + b[0], pere, mere));
            }
        }
    }
    let Some((_, pere, mere)) = premier_max(jonctions, |(largeur, pere, _)| (*largeur, -pere)) else { return (branches, None) };
    let mut foyers: Table<Id, Vec<(Id, Option<Id>)>> = Table::default();
    for u in unions {
        for (parent, autre) in [(u.pere, u.mere), (u.mere, u.pere)] {
            if let Some(parent) = parent {
                foyers.entry(parent).or_default().push((u.id, autre));
            }
        }
    }
    let siens = |couple: &Id| enfants.get(couple).into_iter().flatten().copied();
    let mut descendance: Ensemble<Id> = Ensemble::default();
    let mut pile: Vec<Id> = foyers[&pere].iter().filter(|(_, autre)| *autre == Some(mere)).flat_map(|(couple, _)| siens(couple)).collect();
    while let Some(p) = pile.pop() {
        if !descendance.insert(p) {
            continue;
        }
        branches.insert(p, COMMUNE);
        for (couple, autre) in foyers.get(&p).into_iter().flatten() {
            if let Some(autre) = autre {
                branches.insert(*autre, COMMUNE);
            }
            pile.extend(siens(couple));
        }
    }
    (branches, Some((pere, mere)))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn parents(liens: &[(Id, &[Id])]) -> Parents {
        liens.iter().map(|(e, p)| (*e, p.iter().copied().collect())).collect()
    }

    #[test]
    fn une_boucle_laisse_sa_descendance_tranquille() {
        assert_eq!(boucles(&parents(&[(1, &[2, 9]), (2, &[3]), (3, &[1]), (4, &[1])])), [1, 2, 3]);
        assert_eq!(boucles(&parents(&[(1, &[2]), (2, &[3])])), Vec::<Id>::new());
    }

    /// 1 et 2 viennent chacun d'un fichier ; leur mariage est dans les deux. 5 est leur enfant, marié à 6.
    #[test]
    fn la_descendance_de_la_jonction_est_commune() {
        let fichiers = [(1, vec![1, 2]), (2, vec![1, 2]), (3, vec![1]), (4, vec![2]), (5, vec![1, 2]), (6, vec![1])];
        let fichiers = fichiers.into_iter().map(|(p, f)| (p, f.into_iter().collect())).collect();
        let union = |id, pere, mere| Union { id, pere: Some(pere), mere: Some(mere), annee: None };
        let unions = [union(1, 1, 2), union(2, 6, 5)];
        let enfants = [(1, vec![5])].into_iter().collect();
        let (branches, jonction) = repartir(&fichiers, &unions, &enfants, &parents(&[(1, &[3]), (2, &[4]), (5, &[1, 2])]));
        assert_eq!(jonction, Some((1, 2)));
        assert_eq!([1, 2, 3, 4, 5, 6].map(|p| branches[&p]), [1, 2, 1, 2, 0, 0]);
    }

    /// Les enfants d'un premier lit de la jonction gardent leur branche ; sans jonction, chacun garde son fichier.
    #[test]
    fn une_ascendance_entiere_garde_sa_branche() {
        let fichiers = |jonction: &[i64]| -> Table<Id, Ensemble<i64>> {
            let siens = [(1, jonction), (2, jonction), (3, jonction), (4, &[1][..]), (5, &[2]), (10, &[1]), (20, &[2]), (11, &[1])];
            siens.into_iter().map(|(p, f)| (p, f.iter().copied().collect())).collect()
        };
        let union = |id, pere, mere| Union { id, pere: Some(pere), mere, annee: None };
        let unions = [union(1, 1, Some(2)), union(2, 3, Some(4)), union(3, 10, None), union(4, 20, None)];
        let enfants = Table::from_iter([(1, vec![3]), (2, vec![5]), (3, vec![1, 11]), (4, vec![2])]);
        let parents = parents(&[(3, &[1, 2]), (5, &[3, 4]), (1, &[10]), (11, &[10]), (2, &[20])]);
        let (branches, jonction) = repartir(&fichiers(&[1, 2]), &unions, &enfants, &parents);
        assert_eq!(jonction, Some((1, 2)));
        assert_eq!([1, 2, 3, 4, 5, 10, 20, 11].map(|p| branches[&p]), [1, 2, 0, 0, 0, 1, 2, 1]);
        assert_eq!(repartir(&fichiers(&[1]), &unions, &enfants, &parents).1, None);
    }
}
