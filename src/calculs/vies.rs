//! Début et fin de chaque vie, connus ou estimés.

use std::sync::Arc;

use crate::stockage::consultation::Carte;
use crate::stockage::graphe::Graphe;
use crate::tables::{Id, Table, mediane_entiere};

/// Signe d'une année assez sûre pour une évolution : ni estimée, ni simple borne.
pub fn situee(signe: &str) -> bool {
    matches!(signe, "" | "v" | "b" | "i")
}

pub struct Vie {
    pub debut: i64,
    /// Décès, connu ou estimé ; année en cours pour un vivant.
    pub fin: i64,
}

/// Toutes les personnes de la base, et leur vie.
#[derive(Clone)]
pub struct Population {
    pub personnes: Arc<Table<Id, Carte>>,
    pub vies: Arc<Table<Id, Vie>>,
}

/// Une personne sans naissance, même estimée, n'est pas située. Sans décès connu, la durée de vie médiane de la base, mais pas avant la
/// naissance du dernier enfant.
pub fn situer(personnes: &Table<Id, Carte>, graphe: &Graphe, annee: i64) -> Table<Id, Vie> {
    let durees =
        personnes.values().filter(|d| d.signe_naissance != "est").filter_map(|d| Some(d.deces? - d.naissance?)).filter(|a| (0..=110).contains(a));
    let duree = mediane_entiere(durees).unwrap_or(60);
    let situer = |(p, d): (&Id, &Carte)| {
        let debut = d.naissance?;
        let fin = if d.vivant {
            annee
        } else {
            d.deces.unwrap_or_else(|| graphe.enfants(*p).filter_map(|e| personnes[&e].naissance).fold(debut + duree, i64::max))
        };
        Some((*p, Vie { debut, fin: debut.max(fin.min(annee)) }))
    };
    personnes.iter().filter_map(situer).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::stockage::consultation::essais::carte;
    use crate::stockage::graphe::essais::graphe;

    #[test]
    fn une_vie_sans_deces_connu_est_estimee() {
        let vivant = |naissance| Carte { vivant: true, ..carte(Some(naissance), None) };
        let personnes = Table::from_iter([
            (1, carte(Some(1800), Some(1850))),
            (2, carte(Some(1700), Some(1770))),
            (3, carte(Some(1700), None)),
            (4, carte(None, None)),
            (5, carte(Some(1765), None)),
            (6, vivant(1980)),
            (7, carte(Some(1990), None)),
            (8, carte(Some(1800), Some(1795))),
        ]);
        let vies = situer(&personnes, &graphe(&[(3, 4, &[5])]), 2026);
        assert!(!vies.contains_key(&4));
        // 3 vivait encore à la naissance de son enfant, malgré une médiane de 60 ans ; 8, aux dates contradictoires, ne meurt pas avant de naître
        assert_eq!([3, 5, 6, 7, 8].map(|p| vies[&p].fin), [1765, 1765 + 60, 2026, 2026, 1800]);
    }
}
