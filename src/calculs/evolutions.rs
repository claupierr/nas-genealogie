//! Évolutions par périodes de 50 ans : valeur centrale et étendue habituelle d'un âge ou d'un nombre d'enfants, part des enfants morts en bas âge,
//! part de chaque domaine d'activité.

use serde::Serialize;

use super::libelles::Cle;
use super::survie::Sort;
use crate::tables::Table;

/// Valeurs, dans une période, pour en dire l'étendue.
const ASSEZ: usize = 5;
/// Centiles.
const BAS: usize = 15;
const HAUT: usize = 85;

#[derive(Debug, PartialEq, Serialize)]
#[serde(untagged)]
pub enum Point {
    /// `bas` et `haut` : les 70 % du milieu s'y trouvent ; None si les valeurs sont trop peu nombreuses.
    Etendue { tranche: i64, n: usize, valeur: i64, bas: Option<i64>, haut: Option<i64> },
    /// `valeur` : en %.
    Taux { tranche: i64, n: usize, valeur: f64, bas: Option<i64>, haut: Option<i64> },
    /// `parts` : combien de personnes ont chaque valeur ; leur somme est `n`.
    Parts { tranche: i64, n: usize, parts: Table<Cle, usize> },
}

/// `valeurs` : triées, au moins une.
pub fn centile(valeurs: &[i64], rang: usize) -> i64 {
    valeurs[(valeurs.len() - 1).min(valeurs.len() * rang / 100)]
}

fn par_periode<V>(mut valeurs: Table<i64, V>) -> impl Iterator<Item = (i64, V)> {
    valeurs.sort_unstable_keys();
    valeurs.into_iter()
}

/// Période → valeurs.
pub fn decrire(valeurs: Table<i64, Vec<i64>>) -> Vec<Point> {
    par_periode(valeurs)
        .map(|(tranche, mut siennes)| {
            siennes.sort_unstable();
            let etendue = |rang| (siennes.len() >= ASSEZ).then(|| centile(&siennes, rang));
            Point::Etendue { tranche, n: siennes.len(), valeur: centile(&siennes, 50), bas: etendue(BAS), haut: etendue(HAUT) }
        })
        .collect()
}

/// Arrondi à un chiffre après la virgule, d'après l'écriture décimale exacte du nombre.
fn au_dixieme(nombre: f64) -> f64 {
    format!("{nombre:.1}").parse().unwrap_or(nombre)
}

/// Période → sort de chaque enfant : part de ceux qui sont morts en bas âge.
pub fn taux(sorts: Table<i64, Vec<Cle>>) -> Vec<Point> {
    par_periode(sorts)
        .map(|(tranche, siens)| {
            let morts = siens.iter().filter(|s| &***s == Sort::Mort.cle()).count();
            Point::Taux { tranche, n: siens.len(), valeur: au_dixieme((100 * morts) as f64 / siens.len() as f64), bas: None, haut: None }
        })
        .collect()
}

/// Période → une valeur par personne.
pub fn repartir(valeurs: Table<i64, Vec<Cle>>) -> Vec<Point> {
    par_periode(valeurs)
        .map(|(tranche, siennes)| {
            let mut parts: Table<Cle, usize> = Table::default();
            for v in &siennes {
                *parts.entry(v.clone()).or_default() += 1;
            }
            Point::Parts { tranche, n: siennes.len(), parts }
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn l_etendue_demande_assez_de_valeurs() {
        let points = decrire(Table::from_iter([(1875, vec![30, 10, 20, 50, 40]), (1850, vec![9, 7])]));
        assert_eq!(points[0], Point::Etendue { tranche: 1850, n: 2, valeur: 9, bas: None, haut: None });
        assert_eq!(points[1], Point::Etendue { tranche: 1875, n: 5, valeur: 30, bas: Some(10), haut: Some(50) });
    }

    /// Mêmes arrondis que Python : 6,25 → 6,2 ; 18,75 → 18,8.
    #[test]
    fn arrondi_au_dixieme() {
        for (morts, n, attendu) in [(1, 16, 6.2), (3, 16, 18.8), (1, 8, 12.5), (1, 3, 33.3), (2, 3, 66.7), (1, 1, 100.0), (7, 80, 8.8), (1, 80, 1.2)]
        {
            assert_eq!(au_dixieme(f64::from(100 * morts) / f64::from(n)), attendu, "{morts}/{n}");
        }
    }

    #[test]
    fn centiles_taux_et_parts() {
        let points = decrire(Table::from_iter([(1825, vec![60, 20, 50, 30, 40]), (1800, vec![7, 9, 8, 30]), (1850, (1..11).collect())]));
        let etendue = |tranche, n, valeur, bas, haut| Point::Etendue { tranche, n, valeur, bas, haut };
        assert_eq!(points, [etendue(1800, 4, 9, None, None), etendue(1825, 5, 40, Some(20), Some(60)), etendue(1850, 10, 6, Some(2), Some(9))]);
        let cles = |valeurs: &[&str]| valeurs.iter().map(|v| Cle::from(*v)).collect::<Vec<_>>();
        let points = taux(Table::from_iter([(1800, cles(&["mort", "survie", "survie"])), (1825, cles(&["survie"]))]));
        let taux = |tranche, n, valeur| Point::Taux { tranche, n, valeur, bas: None, haut: None };
        assert_eq!(points, [taux(1800, 3, 33.3), taux(1825, 1, 0.0)]);
        let points = repartir(Table::from_iter([(1825, cles(&["b"])), (1800, cles(&["a", "b", "a"]))]));
        let parts =
            |tranche, n, parts: &[(&str, usize)]| Point::Parts { tranche, n, parts: parts.iter().map(|(c, n)| (Cle::from(*c), *n)).collect() };
        assert_eq!(points, [parts(1800, 3, &[("a", 2), ("b", 1)]), parts(1825, 1, &[("b", 1)])]);
    }
}
