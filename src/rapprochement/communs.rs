//! Personnes communes probables entre deux fichiers. Elles sont seulement proposées : aucune fusion sans validation.

use super::identite::{Comparaison, Identite, Identites, comparer};
use crate::tables::{Id, Table};
use crate::texte::mots;

/// Nom et prénoms (4), plus un même jour, un parent et un lieu… : un simple homonyme n'y arrive pas.
const SCORE_MINIMUM: i64 = 7;

/// (individu a, individu b, ressemblance). Seuls sont comparés ceux qui partagent nom et premier prénom.
pub fn chercher(identites: &Identites) -> Vec<(Id, Id, Comparaison)> {
    let mut groupes: Table<(&str, &str), Table<i64, Vec<Id>>> = Table::default();
    for (i, n) in &identites.noms {
        if let Some(prenom) = mots(&n.prenoms).next().filter(|_| !n.nom.is_empty()) {
            groupes.entry((&n.nom, prenom)).or_default().entry(identites.fiches[i].0).or_default().push(*i);
        }
    }
    let mut trouves = Vec::new();
    for mut par_fichier in groupes.into_values().filter(|g| g.len() > 1) {
        par_fichier.sort_unstable_keys();
        let fichiers: Vec<Vec<(Id, Identite)>> = par_fichier.into_values().map(|g| g.into_iter().map(|i| (i, identites.de(i))).collect()).collect();
        for (rang, premier) in fichiers.iter().enumerate() {
            for second in &fichiers[rang + 1..] {
                for (a, identite) in premier {
                    for (b, autre) in second {
                        trouves.extend(comparer(identite, autre).filter(|c| c.score >= SCORE_MINIMUM).map(|c| (*a, *b, c)));
                    }
                }
            }
        }
    }
    trouves
}
