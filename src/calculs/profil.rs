//! Ce qui colore une personne dans l'arbre et la constellation, en plus de son état civil : tiré des mesures des statistiques.

use super::consanguinite::Coefficients;
use super::deplacements::Fait;
use super::mesures::{ACTIVITE, COUPLES, FRERES, MORTALITE, Mesures, SURVIVANTS, age};
use super::statistiques::Statistiques;
use super::survie::Sort;
use crate::stockage::graphe::Communs;
use crate::tables::Id;

pub const CHAMPS: [&str; 9] = ["metier", "domaine", "duree", "mariage", "enfants", "freres", "survivants", "consanguinite", "transmise"];

/// Dans l'ordre de `CHAMPS`.
pub struct Profil<'m> {
    /// Le premier connu, et son domaine.
    pub metier: Option<&'m str>,
    pub domaine: Option<&'m str>,
    /// Âge d'un vivant présumé, ou âge au décès à partir de cinq ans : plus tôt, il ne colore pas, comme un âge inconnu.
    pub duree: Option<i64>,
    /// Âge au premier mariage.
    pub mariage: Option<i64>,
    /// De l'union qui en a le plus.
    pub enfants: Option<i64>,
    /// Sa fratrie, demi-frères et demi-sœurs compris, et elle aussi ; None si ses parents sont inconnus, ou si elle est morte avant cinq ans.
    pub freres: Option<i64>,
    /// Ceux d'entre eux qui ont dépassé cinq ans, elle comprise.
    pub survivants: Option<i64>,
    /// Coefficient, si ses parents ont un ancêtre commun connu.
    pub consanguinite: Option<f64>,
    /// Celle de ses ancêtres comprise, diluée de moitié à chaque génération.
    pub transmise: Option<f64>,
}

/// Combien de ses frères et sœurs ont dépassé cinq ans (calculs/survie).
pub fn survivants(mesures: &Mesures, fratrie: &[(Communs, Vec<Id>)]) -> usize {
    let a_survecu = |p: &&Id| mesures[MORTALITE].valeurs.get(*p).is_some_and(|v| &*v[0] == Sort::Survie.cle());
    fratrie.iter().flat_map(|(_, siens)| siens).filter(a_survecu).count()
}

pub fn decrire<'s>(statistiques: &'s Statistiques, coefficients: &Coefficients, aujourdhui: &Fait, personne: Id) -> Profil<'s> {
    let Statistiques { mesures, graphe, vivants, .. } = statistiques;
    let premiere = |mesure: &str| mesures[mesure].valeurs.get(&personne).and_then(|v| v.first());
    let nombre = |mesure: &str, element: Id| mesures[mesure].nombres.as_ref()?.get(&element).copied();
    Profil {
        metier: premiere("metiers").and_then(|m| mesures["metiers"].libelles.get(m)).map(String::as_str),
        domaine: premiere(ACTIVITE).map(|a| &**a),
        duree: nombre("durees", personne).or_else(|| age(vivants.get(&personne), aujourdhui).filter(|ans| *ans >= 0)),
        mariage: nombre("mariages", personne),
        enfants: graphe.unions(personne).filter_map(|(c, _)| nombre(COUPLES, c)).max(),
        freres: nombre(FRERES, personne),
        survivants: nombre(SURVIVANTS, personne),
        consanguinite: coefficients.de(personne),
        transmise: coefficients.transmise(personne),
    }
}
