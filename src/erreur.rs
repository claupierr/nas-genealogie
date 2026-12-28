//! Ce qui empêche de répondre : une demande irrecevable, expliquée à l'utilisateur, ou une panne, écrite au journal.

use std::{fmt, io};

#[derive(Debug)]
pub enum Erreur {
    /// Personne, fichier ou lieu que la base ne connaît pas.
    Introuvable(String),
    /// Demande irrecevable ou fichier inutilisable ; le message est montré tel quel.
    Refus(String),
    /// Un calcul est déjà en cours, ou attend une confirmation.
    Occupe(String),
    /// Paramètre absent ou d'un autre type que prévu : la page n'en envoie pas.
    MalFormee(String),
    /// Fichier ou dossier inaccessible.
    Disque(io::Error),
    /// Défaut du programme ou de la base : jamais détaillé à la page.
    Panne(String),
}

pub type Resultat<T> = Result<T, Erreur>;

pub fn refus<T>(message: impl Into<String>) -> Resultat<T> {
    Err(Erreur::Refus(message.into()))
}

pub fn introuvable<T>(message: impl Into<String>) -> Resultat<T> {
    Err(Erreur::Introuvable(message.into()))
}

/// Message du système, sans le numéro que Rust y ajoute.
pub fn dire_disque(erreur: &io::Error) -> String {
    let texte = erreur.to_string();
    texte.split(" (os error").next().unwrap_or_default().to_owned()
}

impl fmt::Display for Erreur {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Introuvable(m) | Self::Refus(m) | Self::Occupe(m) | Self::MalFormee(m) | Self::Panne(m) => f.write_str(m),
            Self::Disque(e) => f.write_str(&dire_disque(e)),
        }
    }
}

impl From<io::Error> for Erreur {
    fn from(e: io::Error) -> Self {
        Self::Disque(e)
    }
}

impl From<rusqlite::Error> for Erreur {
    fn from(e: rusqlite::Error) -> Self {
        Self::Panne(format!("base : {e}"))
    }
}

impl From<rusqlite::types::FromSqlError> for Erreur {
    fn from(e: rusqlite::types::FromSqlError) -> Self {
        Self::Panne(format!("base : {e}"))
    }
}

impl From<serde_json::Error> for Erreur {
    fn from(e: serde_json::Error) -> Self {
        Self::Panne(format!("JSON : {e}"))
    }
}
