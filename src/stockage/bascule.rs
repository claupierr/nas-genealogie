//! Mise en service d'un fichier de base : effacer, remplacer, doubler, même quand une page est en train de le lire.
//!
//! Linux remplace sans gêne un fichier ouvert. Windows le refuse tant qu'une lecture dure : on réessaie jusqu'à ce qu'elle finisse.

use std::path::Path;
use std::time::{Duration, Instant};
use std::{fs, io, thread};

/// Hors de Windows, un refus est un vrai problème de droits : inutile d'attendre.
const DELAI: Duration = Duration::from_secs(if cfg!(windows) { 60 } else { 0 });
/// Courte : saisir l'instant où aucune page ne lit.
const PAUSE: Duration = Duration::from_millis(20);

fn insister(action: impl Fn() -> io::Result<()>) -> io::Result<()> {
    let debut = Instant::now();
    loop {
        match action() {
            // 32 : fichier utilisé par un autre programme (Windows), que Rust ne range pas parmi les refus
            Err(e) if (e.kind() == io::ErrorKind::PermissionDenied || cfg!(windows) && e.raw_os_error() == Some(32)) && debut.elapsed() < DELAI => {
                thread::sleep(PAUSE)
            }
            resultat => return resultat,
        }
    }
}

/// Sans effet si le fichier n'existe pas.
pub fn effacer(chemin: &Path) -> io::Result<()> {
    insister(|| match fs::remove_file(chemin) {
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(()),
        resultat => resultat,
    })
}

/// `nouvelle` prend la place de `cible` d'un coup : elle ne manque à aucun moment.
pub fn remplacer(nouvelle: &Path, cible: &Path) -> io::Result<()> {
    insister(|| fs::rename(nouvelle, cible))
}

/// Second nom pour `source`, immédiat ; vraie copie sur un disque sans lien physique (clé USB).
pub fn doubler(source: &Path, copie: &Path) -> io::Result<()> {
    effacer(copie)?;
    fs::hard_link(source, copie).or_else(|_| fs::copy(source, copie).map(drop))
}
