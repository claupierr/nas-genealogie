//! Listes fournies avec l'application, incluses dans le programme : villes du monde et pays (GeoNames, voir web/carte/ORIGINE.md), métiers
//! par grand domaine. Aucune recherche hors du serveur.

use std::sync::LazyLock;

use serde::Deserialize;

use super::choix::Point;
use crate::rapprochement::texte::neutraliser;
use crate::tables::Table;

pub struct Ville {
    pub nom: String,
    /// Sans accents ni majuscules.
    pub neutre: String,
    /// Code du pays.
    pub iso: String,
    pub point: Point,
}

#[derive(Deserialize)]
struct FichePays {
    nom: String,
}

#[derive(Deserialize)]
struct FichierPays {
    pays: Table<String, FichePays>,
}

/// Villes de 5 000 habitants et plus, de la plus peuplée à la moins peuplée.
pub static VILLES: LazyLock<Vec<Ville>> = LazyLock::new(|| {
    let lues: Vec<(String, String, f64, f64)> = serde_json::from_str(include_str!("../../referentiels/villes.json")).expect("villes.json");
    lues.into_iter().map(|(nom, iso, latitude, longitude)| Ville { neutre: neutraliser(&nom), nom, iso, point: (latitude, longitude) }).collect()
});

/// Code ISO → nom français.
pub static PAYS: LazyLock<Table<String, String>> = LazyLock::new(|| {
    let lu: FichierPays = serde_json::from_str(include_str!("../../referentiels/pays.json")).expect("pays.json");
    lu.pays.into_iter().map(|(iso, p)| (iso, p.nom)).collect()
});

/// Nom français sans accents ni majuscules → code ISO.
pub static ISO_DE: LazyLock<Table<String, String>> = LazyLock::new(|| PAYS.iter().map(|(iso, nom)| (neutraliser(nom), iso.clone())).collect());

/// Grand domaine → métiers.
pub static DOMAINES: LazyLock<Table<String, Vec<String>>> =
    LazyLock::new(|| serde_json::from_str(include_str!("../../referentiels/domaines.json")).expect("domaines.json"));
