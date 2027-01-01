//! Session : ce que l'utilisateur regarde et comment, retrouvé sur chacun de ses appareils.
//!
//! Un seul réglage, `session`, dans les choix de l'utilisateur. Une valeur est un texte, celui du paramètre du même nom dans l'adresse des pages
//! (page/src/noyau/adresse.ts), un nombre borné, ou rien.

use std::sync::LazyLock;

use regex::Regex;
use rusqlite::Connection;
use serde_json::{Map, Value};

use super::choix::{ecrire, ecrire_reglage, lire_reglage};
use crate::erreur::{Resultat, refus};
use crate::texte::joindre;

/// « tout » : aucune limite de ce côté.
const ANNEE: &str = r"tout|\d{1,4}";
const TEXTES: [(&str, &str); 16] = [
    ("personne", r"\d{1,9}-[^\s@]{1,40}"),
    ("sens", "ascendants|descendants"),
    ("population", "base"),
    ("de", ANNEE),
    ("a", ANNEE),
    ("barre_de", ANNEE),
    ("barre_a", ANNEE),
    ("branche", r"\d{1,4}"),
    ("sexe", "F|M"),
    ("perimetre", "directe|famille|tous|ascendants|descendants|lignee"),
    ("cousins", "[1-5]"),
    ("mode", "points"),
    ("faits", "naissance|deces"),
    ("prenoms", "tous"),
    ("coloration", "branche|generation|domaine|duree|mariage|enfants|freres|survivants|consanguinite|transmise"),
    ("degrade", "ylorrd|jet|pubu|ylgn|oranges"),
];
/// Réglages des dessins, avec leurs bornes : bulles et traits de la constellation (taille à l'échelle 1, épaisseur en pixels), sa rotation en
/// degrés ; cercles de la carte et distance où deux lieux n'en font qu'un, en pixels.
const NOMBRES: [(&str, f64, f64); 8] = [
    ("bulle_min", 2.0, 10.0),
    ("bulle_max", 12.0, 112.0),
    ("trait_min", 0.5, 5.5),
    ("trait_max", 6.0, 40.0),
    ("rotation", -180.0, 180.0),
    ("cercle_min", 3.0, 20.0),
    ("cercle_max", 10.0, 120.0),
    ("regroupement", 5.0, 120.0),
];

static MOTIFS: LazyLock<Vec<(&str, Regex)>> = LazyLock::new(|| {
    TEXTES
        .into_iter()
        .chain([("palette", "jet|paired|set1")])
        .map(|(cle, motif)| (cle, Regex::new(&format!("^(?:{motif})$")).expect("motif")))
        .collect()
});

fn motif(cle: &str) -> Option<&'static Regex> {
    MOTIFS.iter().find(|(c, _)| *c == cle).map(|(_, m)| m)
}

fn bornes(cle: &str) -> Option<(f64, f64)> {
    NOMBRES.iter().find(|(c, ..)| *c == cle).map(|(_, mini, maxi)| (*mini, *maxi))
}

fn connue(cle: &str) -> bool {
    motif(cle).is_some() || bornes(cle).is_some()
}

fn valide(cle: &str, valeur: &Value) -> bool {
    if valeur.is_null() {
        return connue(cle);
    }
    match bornes(cle) {
        Some((mini, maxi)) => valeur.as_f64().is_some_and(|v| (mini..=maxi).contains(&v)),
        None => motif(cle).zip(valeur.as_str()).is_some_and(|(m, v)| m.is_match(v)),
    }
}

pub fn lire(connexion: &Connection) -> Resultat<Map<String, Value>> {
    let mut session = Map::from_iter([("de".to_owned(), Value::from("1850"))]);
    if let Some(Value::Object(gardee)) = lire_reglage(connexion, "session")? {
        session.extend(gardee.into_iter().filter(|(c, v)| valide(c, v)));
    }
    Ok(session)
}

/// Une valeur invalide est laissée de côté sans refuser les autres : elle vient d'une adresse écrite à la main.
pub fn modifier(connexion: &mut Connection, changements: Map<String, Value>) -> Resultat<Map<String, Value>> {
    let mut inconnues: Vec<&str> = changements.keys().map(String::as_str).filter(|c| !connue(c)).collect();
    if !inconnues.is_empty() {
        inconnues.sort_unstable();
        return refus(format!("Session, clé inconnue : {}", joindre(inconnues, ", ")));
    }
    let transaction = ecrire(connexion)?;
    let mut session = lire(&transaction)?;
    session.extend(changements.into_iter().filter(|(c, v)| valide(c, v)));
    ecrire_reglage(&transaction, "session", &session)?;
    transaction.commit()?;
    lire(connexion)
}
