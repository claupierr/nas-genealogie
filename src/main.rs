//! Généalogie : lit les exports GEDCOM, les réunit et les montre.

mod allocation;
mod api;
mod calculs;
mod configuration;
mod erreur;
mod gedcom;
mod importation;
mod json;
mod lancement;
mod provenance;
mod rapprochement;
mod sauvegarde;
mod serveur;
mod stockage;
mod tables;
mod texte;

use std::net::{IpAddr, Ipv4Addr, TcpListener};
use std::process::ExitCode;

use configuration::{Emplacements, noms_admis};
use erreur::{Resultat, refus};

const AIDE: &str = "Usage :
  genealogie servir [--adresse 127.0.0.1] [--port 8103]   l'application
  genealogie lancer [--sans-navigateur]                   l'application sur un PC : réglages, port libre, navigateur
  genealogie reglages                                     ouvre les réglages dans le Bloc-notes de Windows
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
            let (emplacements, noms, ecoute) = (Emplacements::lire()?, noms_admis()?, TcpListener::bind((adresse, port))?);
            let ici = ecoute.local_addr()?;
            serveur::servir(emplacements, noms, ecoute, move || println!("Généalogie : http://{ici}"))
        }
        [nom] if nom == "lancer" => lancement::lancer(true),
        [nom, option] if nom == "lancer" && option == "--sans-navigateur" => lancement::lancer(false),
        [nom] if nom == "reglages" => lancement::regler(),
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
