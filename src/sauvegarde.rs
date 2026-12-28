//! Sauvegarde des choix et réglages, compressée ; les 5 dernières sont gardées. L'arbre n'y est pas : il se reconstruit depuis les .ged.

use std::fs::{self, File};
use std::io;
use std::path::PathBuf;
use std::time::Duration;

use flate2::{Compression, write::GzEncoder};
use jiff::ZonedDateTime;
use rusqlite::{Connection, OpenFlags, backup::Backup};

use crate::configuration::Emplacements;
use crate::erreur::{Resultat, refus};
use crate::stockage::bascule;

const GARDEES: usize = 5;

pub fn sauvegarder(emplacements: &Emplacements) -> Resultat<PathBuf> {
    if !emplacements.choix.exists() {
        return refus("Aucun choix à sauvegarder");
    }
    let dossier = &emplacements.sauvegardes;
    fs::create_dir_all(dossier)?;
    let cible = dossier.join(format!("choix-{}.sqlite.gz", ZonedDateTime::now().date()));
    let provisoires = [dossier.join("en-cours.sqlite"), dossier.join("en-cours.gz")];
    let faite = copier(emplacements, &provisoires, &cible);
    for p in &provisoires {
        bascule::effacer(p)?;
    }
    faite?;
    let mut gardees: Vec<PathBuf> = fs::read_dir(dossier)?.map(|e| e.map(|e| e.path())).collect::<Result<_, _>>()?;
    gardees.retain(|c| c.file_name().is_some_and(|n| n.to_string_lossy().starts_with("choix-") && n.to_string_lossy().ends_with(".sqlite.gz")));
    gardees.sort();
    for ancienne in &gardees[..gardees.len().saturating_sub(GARDEES)] {
        fs::remove_file(ancienne)?;
    }
    Ok(cible)
}

fn copier(emplacements: &Emplacements, [copie, compressee]: &[PathBuf; 2], cible: &PathBuf) -> Resultat<()> {
    bascule::effacer(copie)?; // reste d'une sauvegarde interrompue
    let source = Connection::open_with_flags(&emplacements.choix, OpenFlags::SQLITE_OPEN_READ_WRITE)?;
    let mut destination = Connection::open(copie)?;
    Backup::new(&source, &mut destination)?.run_to_completion(1000, Duration::from_millis(50), None)?;
    if destination.query_row("PRAGMA integrity_check", [], |l| l.get::<_, String>(0))? != "ok" {
        return refus("Copie abîmée : sauvegarde abandonnée, les précédentes sont gardées");
    }
    drop(destination);
    let mut ecrite = GzEncoder::new(File::create(compressee)?, Compression::best());
    io::copy(&mut File::open(copie)?, &mut ecrite)?;
    ecrite.finish()?.sync_all()?;
    Ok(fs::rename(compressee, cible)?)
}
