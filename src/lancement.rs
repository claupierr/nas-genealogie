//! Généalogie sur un PC, sans rien installer : prépare les réglages, réserve un port pour ce seul PC, ouvre le navigateur.
//!
//! Lancé par les fichiers .bat du ZIP Windows. Les messages s'affichent dans la fenêtre noire.

use std::fs::OpenOptions;
use std::io::{self, Read, Write};
use std::net::{Ipv4Addr, SocketAddr, TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::thread;
use std::time::Duration;

use crate::configuration::{Emplacements, noms_admis, racine};
use crate::erreur::{Resultat, dire_disque, refus};
use crate::importation::dossier;
use crate::sauvegarde;
use crate::serveur;

const PORTS: [u16; 10] = [8103, 8104, 8105, 8106, 8107, 8108, 8109, 8110, 8111, 8112];
/// Un logiciel de ce PC répond aussitôt ; Windows, lui, met deux secondes à dire qu'un port est libre.
const ESSAI: Duration = Duration::from_millis(500);
const REPONSE: Duration = Duration::from_secs(2);
/// Reconnaît notre page, celle des anciennes versions comprise.
const TITRE: &str = "<title>Généalogie</title>";
const OUVRIR: &str = if cfg!(windows) { "explorer.exe" } else { "xdg-open" };
const REGLAGES: &str = r"# Réglages de Généalogie. Après un changement : enregistrer, fermer la fenêtre noire, relancer l'application.

# Dossier de vos fichiers .ged. « gedcom » est celui livré avec l'application.
# Pour un autre dossier, remplacer la ligne ci-dessous, par exemple :
# GENEALOGIE_SOURCE=C:\Users\Camille\Documents\Genealogie
GENEALOGIE_SOURCE=gedcom
";

enum Port {
    Reserve(TcpListener),
    /// L'application y tourne déjà.
    DejaLancee(SocketAddr),
}

/// Sous-commande `lancer` : répond jusqu'à la fermeture de la fenêtre.
pub fn lancer(navigateur: bool) -> Resultat<()> {
    creer_reglages(&racine()?)?;
    let ecoute = match reserver(&PORTS, est_la_notre)? {
        Port::Reserve(ecoute) => ecoute,
        Port::DejaLancee(adresse) => {
            println!("Généalogie est déjà lancée : http://{adresse}");
            if navigateur {
                ouvrir(&format!("http://{adresse}"));
            }
            return Ok(());
        }
    };
    println!("Démarrage de Généalogie…");
    let emplacements = Emplacements::lire()?;
    if emplacements.choix.exists()
        && let Err(e) = sauvegarde::sauvegarder(&emplacements)
    {
        println!("Attention : copie de sécurité de vos choix impossible ({e}).");
    }
    if navigateur {
        montrer_dossier(&emplacements.source);
    }
    let adresse = format!("http://{}", ecoute.local_addr()?);
    serveur::servir(emplacements, noms_admis()?, ecoute, move || {
        println!("\n  Adresse : {adresse}\n\n  Laisser cette fenêtre ouverte. La fermer arrête l'application.\n");
        if navigateur {
            thread::spawn(move || ouvrir(&adresse));
        }
    })
}

/// Sous-commande `reglages` : ouvre `.env` dans le Bloc-notes.
pub fn regler() -> Resultat<()> {
    Command::new("notepad.exe").arg(creer_reglages(&racine()?)?).status()?;
    println!("Si l'application est ouverte, fermer sa fenêtre noire puis la relancer.");
    Ok(())
}

/// `.env` du premier lancement ; ensuite, il appartient à l'utilisateur et n'est plus touché.
fn creer_reglages(racine: &Path) -> io::Result<PathBuf> {
    let chemin = racine.join(".env");
    match OpenOptions::new().write(true).create_new(true).open(&chemin) {
        Ok(mut fichier) => fichier.write_all(REGLAGES.replace('\n', "\r\n").as_bytes())?,
        Err(e) if e.kind() == io::ErrorKind::AlreadyExists => {}
        Err(e) => return Err(e),
    }
    Ok(chemin)
}

/// Premier port libre, pour ce PC seulement : l'application n'a pas de mot de passe.
fn reserver(ports: &[u16], est_la_notre: impl Fn(SocketAddr) -> bool) -> Resultat<Port> {
    for port in ports {
        let adresse = SocketAddr::from((Ipv4Addr::LOCALHOST, *port));
        // demandé d'abord : Windows laisserait réserver un port déjà tenu par un logiciel qui répond à tout le réseau
        if TcpStream::connect_timeout(&adresse, ESSAI).is_ok() {
            if est_la_notre(adresse) {
                return Ok(Port::DejaLancee(adresse));
            }
            println!("Port {port} pris par un autre logiciel : essai du suivant.");
            continue;
        }
        match TcpListener::bind(adresse) {
            Ok(ecoute) => return Ok(Port::Reserve(ecoute)),
            Err(e) => println!("Port {port} refusé ({}) : essai du suivant.", dire_disque(&e)), // Windows s'en réserve parfois
        }
    }
    refus("Aucun port libre pour l'application : redémarrer le PC, puis réessayer.")
}

/// Vrai si Généalogie, et non un autre logiciel, tient ce port. Une réponse illisible vient d'un autre logiciel.
fn est_la_notre(adresse: SocketAddr) -> bool {
    let demander = || {
        let mut prise = TcpStream::connect_timeout(&adresse, REPONSE)?;
        prise.set_read_timeout(Some(REPONSE))?;
        prise.set_write_timeout(Some(REPONSE))?;
        prise.write_all(format!("GET / HTTP/1.0\r\nHost: {adresse}\r\n\r\n").as_bytes())?;
        let mut debut = Vec::new();
        prise.take(4096).read_to_end(&mut debut)?;
        io::Result::Ok(String::from_utf8_lossy(&debut).contains(TITRE))
    };
    demander().unwrap_or(false)
}

/// Dossier vide : l'ouvrir dans l'Explorateur, c'est là que vont les fichiers.
fn montrer_dossier(source: &Path) {
    match dossier::lister(source) {
        Ok(fichiers) if fichiers.is_empty() => {
            println!("Aucun fichier .ged pour l'instant. Les copier dans : {}", source.display());
            ouvrir(&source.components().collect::<PathBuf>().to_string_lossy()); // l'Explorateur ne comprend pas « C:/… »
        }
        Ok(_) => {}
        Err(e) => println!(
            "Attention : dossier des fichiers .ged illisible ({}) : {}\nLe corriger avec « Changer de dossier.bat ».",
            dire_disque(&e),
            source.display()
        ),
    }
}

/// Dossier ou adresse, dans le logiciel habituel de ce PC.
fn ouvrir(quoi: &str) {
    if let Err(e) = Command::new(OUVRIR).arg(quoi).status() {
        println!("Impossible d'ouvrir {quoi} ({}) : l'ouvrir vous-même.", dire_disque(&e));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn reglages_crees_une_seule_fois() {
        let racine = std::env::temp_dir().join(format!("genealogie-lancement-{}", std::process::id()));
        fs::create_dir_all(&racine).unwrap();
        let chemin = creer_reglages(&racine).unwrap();
        let ecrits = fs::read_to_string(&chemin).unwrap();
        assert_eq!(ecrits.lines().filter(|l| !l.is_empty() && !l.starts_with('#')).collect::<Vec<_>>(), ["GENEALOGIE_SOURCE=gedcom"]);
        assert!(ecrits.lines().count() > 5 && ecrits.matches("\r\n").count() == ecrits.matches('\n').count());
        fs::write(&chemin, "GENEALOGIE_SOURCE=ailleurs").unwrap();
        creer_reglages(&racine).unwrap();
        assert_eq!(fs::read_to_string(&chemin).unwrap(), "GENEALOGIE_SOURCE=ailleurs");
        fs::remove_dir_all(&racine).unwrap();
    }

    #[test]
    fn port_pris_libre_ou_deja_a_nous() {
        let autre = TcpListener::bind("127.0.0.1:0").unwrap();
        let pris = autre.local_addr().unwrap();
        let libre = TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap(); // rendu aussitôt
        match reserver(&[pris.port(), libre.port()], |_| false).unwrap() {
            Port::Reserve(ecoute) => assert_eq!(ecoute.local_addr().unwrap(), libre),
            Port::DejaLancee(_) => panic!("port d'un autre logiciel pris pour le nôtre"),
        }
        assert!(matches!(reserver(&[pris.port()], |_| true).unwrap(), Port::DejaLancee(a) if a == pris));
        assert!(reserver(&[pris.port()], |_| false).is_err());
    }

    #[test]
    fn reconnait_notre_page() {
        for (reponse, notre) in [
            ("HTTP/1.0 200 OK\r\n\r\n<html><title>Généalogie</title>", true),
            ("HTTP/1.0 200 OK\r\n\r\n<title>Autre</title>", false),
            ("SSH-2.0", false),
        ] {
            let ecoute = TcpListener::bind("127.0.0.1:0").unwrap();
            let adresse = ecoute.local_addr().unwrap();
            let serveur = thread::spawn(move || {
                let (mut prise, _) = ecoute.accept().unwrap();
                let mut demande = [0; 256];
                assert!(prise.read(&mut demande).unwrap() > 0);
                prise.write_all(reponse.as_bytes()).unwrap();
            });
            assert_eq!(est_la_notre(adresse), notre, "{reponse}");
            serveur.join().unwrap();
        }
    }
}
