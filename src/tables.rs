//! Tables en mémoire qui gardent l'ordre d'ajout : ce qui en sort est toujours dans le même ordre, d'un démarrage à l'autre.

use indexmap::{IndexMap, IndexSet};
use rustc_hash::FxBuildHasher;

/// Numéro dans la base (personne, individu, couple, lieu…).
pub type Id = i64;
pub type Table<C, V> = IndexMap<C, V, FxBuildHasher>;
pub type Ensemble<C> = IndexSet<C, FxBuildHasher>;

/// Le plus grand selon `cle` ; à égalité, le premier rencontré (l'itérateur standard garde le dernier).
pub fn premier_max<T, C: PartialOrd>(elements: impl IntoIterator<Item = T>, cle: impl Fn(&T) -> C) -> Option<T> {
    let mut meilleur: Option<(C, T)> = None;
    for e in elements {
        let c = cle(&e);
        if meilleur.as_ref().is_none_or(|(m, _)| c > *m) {
            meilleur = Some((c, e));
        }
    }
    meilleur.map(|(_, e)| e)
}

/// Valeur centrale ; milieu des deux centrales si leur nombre est pair. None sans valeur.
pub fn mediane(mut valeurs: Vec<f64>) -> Option<f64> {
    valeurs.sort_by(f64::total_cmp);
    let n = valeurs.len();
    match n {
        0 => None,
        _ if n % 2 == 1 => Some(valeurs[n / 2]),
        _ => Some((valeurs[n / 2 - 1] + valeurs[n / 2]) / 2.0),
    }
}

/// Médiane d'années ou de durées, arrondie à l'entier ; une demie va au nombre pair.
pub fn mediane_entiere(valeurs: impl IntoIterator<Item = i64>) -> Option<i64> {
    mediane(valeurs.into_iter().map(|v| v as f64).collect()).map(|m| m.round_ties_even() as i64)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn la_demie_va_au_nombre_pair() {
        assert_eq!(mediane_entiere([1, 2]), Some(2));
        assert_eq!(mediane_entiere([2, 3]), Some(2));
        assert_eq!(mediane_entiere([5, 1, 3]), Some(3));
        assert_eq!(mediane_entiere([]), None);
    }

    #[test]
    fn a_egalite_le_premier_l_emporte() {
        assert_eq!(premier_max([(1, 'a'), (3, 'b'), (3, 'c')], |e| e.0), Some((3, 'b')));
    }
}
