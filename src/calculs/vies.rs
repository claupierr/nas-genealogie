//! Début et fin de chaque vie, connus ou estimés.

use std::sync::Arc;

use crate::stockage::consultation::Carte;
use crate::stockage::graphe::Graphe;
use crate::tables::{Id, Table, mediane_entiere};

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
