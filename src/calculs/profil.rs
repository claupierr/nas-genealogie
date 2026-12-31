//! Ce qui colore une personne dans l'arbre et la constellation, en plus de son état civil : tiré des mesures des statistiques.

use super::consanguinite::Coefficients;
use super::mesures::{ACTIVITE, COUPLES, Mesures};
use crate::stockage::graphe::Graphe;
use crate::tables::Id;

pub const CHAMPS: [&str; 7] = ["metier", "domaine", "duree", "mariage", "enfants", "consanguinite", "transmise"];

/// Dans l'ordre de `CHAMPS`.
pub struct Profil<'m> {
    /// Le premier connu, et son domaine.
    pub metier: Option<&'m str>,
    pub domaine: Option<&'m str>,
    /// Âge au décès.
    pub duree: Option<i64>,
    /// Âge au premier mariage.
    pub mariage: Option<i64>,
    /// De l'union qui en a le plus.
    pub enfants: Option<i64>,
    /// Coefficient, si ses parents ont un ancêtre commun connu.
    pub consanguinite: Option<f64>,
    /// Celle de ses ancêtres comprise, diluée de moitié à chaque génération.
    pub transmise: Option<f64>,
}

pub fn decrire<'m>(mesures: &'m Mesures, graphe: &Graphe, coefficients: &Coefficients, personne: Id) -> Profil<'m> {
    let premiere = |mesure: &str| mesures[mesure].valeurs.get(&personne).and_then(|v| v.first());
    let nombre = |mesure: &str, element: Id| mesures[mesure].nombres.as_ref()?.get(&element).copied();
    Profil {
        metier: premiere("metiers").and_then(|m| mesures["metiers"].libelles.get(m)).map(String::as_str),
        domaine: premiere(ACTIVITE).map(|a| &**a),
        duree: nombre("vies", personne),
        mariage: nombre("mariages", personne),
        enfants: graphe.unions(personne).filter_map(|(c, _)| nombre(COUPLES, c)).max(),
        consanguinite: coefficients.de(personne),
        transmise: coefficients.transmise(personne),
    }
}
