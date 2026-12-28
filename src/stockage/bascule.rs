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

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::Cell;

    /// Dossier jetable, effacé même si l'essai échoue.
    struct Dossier(std::path::PathBuf);

    impl Dossier {
        fn neuf(nom: &str) -> Self {
            let d = std::env::temp_dir().join(format!("genealogie-bascule-{nom}-{}", std::process::id()));
            fs::create_dir_all(&d).unwrap();
            fs::write(d.join("neuve"), "neuve").unwrap();
            fs::write(d.join("base"), "ancienne").unwrap();
            Self(d)
        }
    }

    impl Drop for Dossier {
        fn drop(&mut self) {
            fs::remove_dir_all(&self.0).unwrap();
        }
    }

    #[test]
    fn un_refus_ne_fait_attendre_que_sous_windows() {
        let essais = Cell::new(0);
        let resultat = insister(|| {
            essais.set(essais.get() + 1);
            if essais.get() <= 3 { Err(io::ErrorKind::PermissionDenied.into()) } else { Ok(()) }
        });
        assert_eq!((resultat.is_ok(), essais.get()), if cfg!(windows) { (true, 4) } else { (false, 1) });
    }

    #[test]
    fn une_autre_erreur_est_rendue_aussitot() {
        let essais = Cell::new(0);
        let resultat = insister(|| {
            essais.set(essais.get() + 1);
            Err(io::ErrorKind::NotFound.into())
        });
        assert_eq!((resultat.unwrap_err().kind(), essais.get()), (io::ErrorKind::NotFound, 1));
    }

    #[test]
    fn la_nouvelle_base_prend_la_place_et_l_ancienne_garde_son_double() {
        let d = Dossier::neuf("place");
        let (neuve, base, precedente) = (d.0.join("neuve"), d.0.join("base"), d.0.join("precedente"));
        fs::write(&precedente, "plus ancienne").unwrap();
        doubler(&base, &precedente).unwrap();
        remplacer(&neuve, &base).unwrap();
        assert_eq!((fs::read_to_string(&base).unwrap(), fs::read_to_string(&precedente).unwrap()), ("neuve".into(), "ancienne".into()));
        assert!(!neuve.exists());
        effacer(&base).unwrap();
        effacer(&base).unwrap(); // déjà absent : sans effet
        assert!(!base.exists());
    }

    #[cfg(windows)]
    #[test]
    fn une_base_ouverte_est_remplacee_apres_la_lecture() {
        let d = Dossier::neuf("ouverte");
        let ouvert = fs::File::open(d.0.join("base")).unwrap();
        let lecture = thread::spawn(move || {
            thread::sleep(Duration::from_millis(500));
            drop(ouvert);
        });
        remplacer(&d.0.join("neuve"), &d.0.join("base")).unwrap();
        lecture.join().unwrap();
        assert_eq!(fs::read_to_string(d.0.join("base")).unwrap(), "neuve");
    }
}
