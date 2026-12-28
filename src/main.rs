//! Généalogie : lit les exports GEDCOM, les réunit et les montre.

mod calculs;
mod erreur;
mod gedcom;
mod importation;
mod json;
mod rapprochement;
mod stockage;
mod tables;
mod texte;

use std::process::ExitCode;

fn main() -> ExitCode {
    match std::env::args().nth(1).as_deref() {
        Some("construire") if importation::tache::executer() => ExitCode::SUCCESS,
        _ => ExitCode::FAILURE,
    }
}
