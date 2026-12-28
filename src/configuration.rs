//! Emplacements : variable d'environnement, sinon `.env` du projet, sinon valeur par défaut. Lus au démarrage.

use std::path::{Path, PathBuf};
use std::{env, fs, io};

use crate::erreur::{Resultat, refus};
use crate::tables::Table;

pub struct Emplacements {
    /// Pages de l'application.
    pub web: PathBuf,
    /// Dossier des .ged : lecture seule, jamais d'écriture.
    pub source: PathBuf,
    /// Reconstruite depuis les .ged.
    pub base: PathBuf,
    /// En construction, ou en attente de confirmation.
    pub base_nouvelle: PathBuf,
    pub base_precedente: PathBuf,
    /// Fusions, valeurs retenues, réglages : ne se recalcule pas.
    pub choix: PathBuf,
    pub sauvegardes: PathBuf,
}

impl Emplacements {
    pub fn lire() -> Resultat<Self> {
        let racine = racine()?;
        let reglages = reglages(&racine)?;
        // un chemin relatif part du dossier du projet, d'où que le serveur soit lancé
        let chemin =
            |cle: &str, defaut: &str| racine.join(env::var_os(cle).unwrap_or_else(|| reglages.get(cle).map_or(defaut, String::as_str).into()));
        let donnees = chemin("GENEALOGIE_DONNEES", "data");
        Ok(Self {
            web: racine.join("web"),
            source: chemin("GENEALOGIE_SOURCE", "gedcom"),
            base: donnees.join("arbre.sqlite"),
            base_nouvelle: donnees.join("arbre-nouvelle.sqlite"),
            base_precedente: donnees.join("arbre-precedente.sqlite"),
            choix: donnees.join("choix.sqlite"),
            sauvegardes: donnees.join("sauvegardes"),
        })
    }
}

/// Noms par lesquels on ouvre aussi l'application, en plus des noms privés (voir `provenance`) : ceux d'un relais, par exemple.
pub fn noms_admis() -> Resultat<Vec<String>> {
    let regle = match env::var("GENEALOGIE_NOMS") {
        Ok(noms) => noms,
        Err(env::VarError::NotPresent) => reglages(&racine()?)?.swap_remove("GENEALOGIE_NOMS").unwrap_or_default(),
        Err(e) => return refus(format!("GENEALOGIE_NOMS : {e}")),
    };
    lire_noms(&regle)
}

fn lire_noms(regle: &str) -> Resultat<Vec<String>> {
    let noms: Vec<String> = regle.split(',').map(|n| n.trim().to_ascii_lowercase()).filter(|n| !n.is_empty()).collect();
    match noms.iter().find(|n| n.contains(['/', ':', '*', ' '])) {
        Some(nom) => refus(format!("GENEALOGIE_NOMS : « {nom} » n'est pas un nom seul, comme arbre.exemple.fr (ni http://, ni port, ni étoile)")),
        None => Ok(noms),
    }
}

fn reglages(racine: &Path) -> Resultat<Table<String, String>> {
    match fs::read_to_string(racine.join(".env")) {
        Ok(texte) => lire_env(&texte),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(Table::default()),
        Err(e) => Err(e.into()),
    }
}

/// Dossier du projet : celui qui contient les pages, au-dessus du programme ; sinon le dossier courant.
pub fn racine() -> io::Result<PathBuf> {
    let est_racine = |d: &&Path| d.join("web/index.html").is_file();
    match env::current_exe()?.ancestors().skip(1).find(est_racine) {
        Some(dossier) => Ok(dossier.to_owned()),
        None => env::current_dir(),
    }
}

fn lire_env(texte: &str) -> Resultat<Table<String, String>> {
    let mut valeurs = Table::default();
    for (numero, ligne) in (1..).zip(texte.trim_start_matches('\u{feff}').lines()) {
        let ligne = ligne.trim();
        if ligne.is_empty() || ligne.starts_with('#') {
            continue;
        }
        let Some((cle, valeur)) = ligne.split_once('=') else {
            return refus(format!(".env, ligne {numero} : « CLE=valeur » attendu"));
        };
        valeurs.insert(cle.trim().to_owned(), valeur.trim().trim_matches(['\'', '"']).to_owned());
    }
    Ok(valeurs)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reglages_du_projet() {
        let lus = lire_env("\u{feff}# commentaire\r\n\r\nA = 'un = deux' \nB=\n").unwrap();
        assert_eq!((lus["A"].as_str(), lus["B"].as_str()), ("un = deux", ""));
        assert!(lire_env("A=1\nrien").unwrap_err().to_string().contains("ligne 2"));
    }

    #[test]
    fn noms_seuls() {
        assert_eq!(lire_noms(" Arbre.exemple.fr, ,b.exemple.fr").unwrap(), ["arbre.exemple.fr", "b.exemple.fr"]);
        assert!(lire_noms("").unwrap().is_empty());
        for faux in ["https://arbre.exemple.fr", "arbre.exemple.fr:443", "*.exemple.fr"] {
            assert!(lire_noms(faux).is_err(), "{faux}");
        }
    }
}
