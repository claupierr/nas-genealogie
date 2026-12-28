//! Généalogie : lit les exports GEDCOM, les réunit et les montre.

mod api;
mod calculs;
mod configuration;
mod erreur;
mod gedcom;
mod importation;
mod json;
mod provenance;
mod rapprochement;
mod sauvegarde;
mod serveur;
mod stockage;
mod tables;
mod texte;

use std::net::{IpAddr, Ipv4Addr};
use std::process::ExitCode;

use configuration::{Emplacements, noms_admis};
use erreur::{Resultat, refus};

const AIDE: &str = "Usage :
  genealogie servir [--adresse 127.0.0.1] [--port 8103]   l'application
  genealogie sauvegarder                                  copie compressée des choix et réglages
  genealogie construire                                   import, lancé par l'application elle-même";

/// Adresse et port d'écoute.
fn ecoute(options: &[String]) -> Resultat<(IpAddr, u16)> {
    let (mut adresse, mut port) = (IpAddr::V4(Ipv4Addr::LOCALHOST), 8103);
    for option in options.chunks(2) {
        let compris = match option {
            [nom, valeur] if nom == "--adresse" => valeur.parse().map(|a| adresse = a).is_ok(),
            [nom, valeur] if nom == "--port" => valeur.parse().map(|p| port = p).is_ok(),
            _ => false,
        };
        if !compris {
            return refus(format!("Option incomprise : {}\n{AIDE}", option.join(" ")));
        }
    }
    Ok((adresse, port))
}

fn executer(commande: &[String]) -> Resultat<()> {
    match commande {
        [nom, options @ ..] if nom == "servir" => {
            let (adresse, port) = ecoute(options)?;
            serveur::servir(Emplacements::lire()?, noms_admis()?, adresse, port)
        }
        [nom] if nom == "sauvegarder" => {
            println!("Sauvegarde : {}", sauvegarde::sauvegarder(&Emplacements::lire()?)?.display());
            Ok(())
        }
        _ => refus(AIDE),
    }
}

fn main() -> ExitCode {
    let commande: Vec<String> = std::env::args().skip(1).collect();
    if commande == ["construire"] {
        return if importation::tache::executer() { ExitCode::SUCCESS } else { ExitCode::FAILURE }; // la raison est son dernier message
    }
    match executer(&commande) {
        Ok(()) => ExitCode::SUCCESS,
        Err(erreur) => {
            eprintln!("{erreur}");
            ExitCode::FAILURE
        }
    }
}
