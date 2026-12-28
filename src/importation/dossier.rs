//! Dossier source des .ged, ouvert en lecture seule : liste et empreintes des fichiers.

use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::SystemTime;
use std::{fs, io};

use unicode_normalization::UnicodeNormalization;

use super::construction::empreinte_fichier;
use crate::tables::Table;

/// Nom → chemin des .ged, triés. Erreur si le dossier est inaccessible (à ne pas confondre avec un dossier vide).
pub fn lister(dossier: &Path) -> io::Result<Table<String, PathBuf>> {
    let mut chemins: Vec<PathBuf> = fs::read_dir(dossier)?.map(|e| e.map(|e| e.path())).collect::<Result<_, _>>()?;
    chemins.retain(|c| c.extension().is_some_and(|e| e.eq_ignore_ascii_case("ged")) && c.is_file());
    chemins.sort();
    Ok(chemins.into_iter().filter_map(|c| Some((c.file_name()?.to_string_lossy().nfc().collect(), c))).collect())
}

/// Empreintes déjà calculées : un fichier n'est relu que si sa taille ou sa date change.
#[derive(Default)]
pub struct Empreintes(Mutex<Table<PathBuf, ((u64, SystemTime), String)>>);

impl Empreintes {
    /// D'après le contenu : une simple copie du même export ne compte pas comme un changement.
    pub fn de(&self, chemin: &Path) -> io::Result<String> {
        let infos = fs::metadata(chemin)?;
        let marque = (infos.len(), infos.modified()?);
        let mut connues = self.0.lock().unwrap_or_else(|e| e.into_inner());
        if let Some((_, empreinte)) = connues.get(chemin).filter(|(m, _)| *m == marque) {
            return Ok(empreinte.clone());
        }
        let empreinte = empreinte_fichier(&fs::read(chemin)?);
        connues.insert(chemin.to_owned(), (marque, empreinte.clone()));
        Ok(empreinte)
    }
}
