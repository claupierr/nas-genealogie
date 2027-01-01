//! Ce qui colore une personne dans l'arbre et la constellation, en plus de son état civil : tiré des mesures des statistiques.

use super::consanguinite::Coefficients;
use super::mesures::{ACTIVITE, COUPLES, MORTALITE, Mesures};
use super::survie::Sort;
use crate::stockage::graphe::{Communs, Graphe};
use crate::tables::Id;

pub const CHAMPS: [&str; 9] = ["metier", "domaine", "duree", "mariage", "enfants", "freres", "survivants", "consanguinite", "transmise"];

/// Dans l'ordre de `CHAMPS`.
pub struct Profil<'m> {
    /// Le premier connu, et son domaine.
    pub metier: Option<&'m str>,
    pub domaine: Option<&'m str>,
    /// Âge au décès, à partir de cinq ans : plus tôt, il ne colore pas, comme un âge inconnu.
    pub duree: Option<i64>,
    /// Âge au premier mariage.
    pub mariage: Option<i64>,
    /// De l'union qui en a le plus.
    pub enfants: Option<i64>,
    /// Sa fratrie, demi-frères et demi-sœurs compris, et elle aussi ; None si ses parents sont inconnus, ou si elle est morte avant cinq ans.
    pub freres: Option<usize>,
    /// Ceux d'entre eux qui ont dépassé cinq ans, elle comprise.
    pub survivants: Option<usize>,
    /// Coefficient, si ses parents ont un ancêtre commun connu.
    pub consanguinite: Option<f64>,
    /// Celle de ses ancêtres comprise, diluée de moitié à chaque génération.
    pub transmise: Option<f64>,
}

/// Combien de ses frères et sœurs ont dépassé cinq ans (calculs/survie).
pub fn survivants(mesures: &Mesures, fratrie: &[(Communs, Vec<Id>)]) -> usize {
    fratrie.iter().flat_map(|(_, siens)| siens).filter(|p| a_le_sort(mesures, **p, Sort::Survie)).count()
}

fn a_le_sort(mesures: &Mesures, personne: Id, sort: Sort) -> bool {
    mesures[MORTALITE].valeurs.get(&personne).is_some_and(|v| &*v[0] == sort.cle())
}

pub fn decrire<'m>(mesures: &'m Mesures, graphe: &Graphe, coefficients: &Coefficients, personne: Id) -> Profil<'m> {
    let premiere = |mesure: &str| mesures[mesure].valeurs.get(&personne).and_then(|v| v.first());
    let nombre = |mesure: &str, element: Id| mesures[mesure].nombres.as_ref()?.get(&element).copied();
    let fratrie = (graphe.origine.contains_key(&personne) && !a_le_sort(mesures, personne, Sort::Mort)).then(|| graphe.fratrie(personne));
    Profil {
        metier: premiere("metiers").and_then(|m| mesures["metiers"].libelles.get(m)).map(String::as_str),
        domaine: premiere(ACTIVITE).map(|a| &**a),
        duree: nombre("durees", personne),
        mariage: nombre("mariages", personne),
        enfants: graphe.unions(personne).filter_map(|(c, _)| nombre(COUPLES, c)).max(),
        freres: fratrie.as_ref().map(|f| 1 + f.iter().map(|(_, siens)| siens.len()).sum::<usize>()),
        survivants: fratrie.as_ref().map(|f| usize::from(a_le_sort(mesures, personne, Sort::Survie)) + survivants(mesures, f)),
        consanguinite: coefficients.de(personne),
        transmise: coefficients.transmise(personne),
    }
}
