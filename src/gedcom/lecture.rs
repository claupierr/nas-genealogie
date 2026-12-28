//! Découpage d'un texte GEDCOM en enregistrements, un par un : un fichier de 2 millions de lignes ne tient pas en arbre en mémoire.

use std::borrow::Cow;

use serde::{Serialize, Serializer};

use crate::erreur::{Resultat, refus};
use crate::texte::{entier, rogner};

/// Au-delà de cette part de lignes illisibles, le fichier est refusé.
const LIGNES_ABIMEES_MAX: f64 = 0.01;

#[derive(Debug)]
pub struct Noeud<'a> {
    pub etiquette: &'a str,
    pub valeur: Cow<'a, str>,
    pub enfants: Vec<Noeud<'a>>,
}

/// Dans la base : [étiquette, valeur, enfants].
impl Serialize for Noeud<'_> {
    fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        (self.etiquette, &self.valeur, &self.enfants).serialize(s)
    }
}

pub struct Enregistrement<'a> {
    pub xref: &'a str,
    pub noeud: Noeud<'a>,
}

/// Lignes terminées par \n, \r ou \r\n ; la dernière peut ne pas l'être.
fn lignes(texte: &str) -> impl Iterator<Item = &str> {
    let mut reste = texte;
    std::iter::from_fn(move || {
        if reste.is_empty() {
            return None;
        }
        let Some(fin) = reste.find(['\n', '\r']) else { return Some(std::mem::take(&mut reste)) };
        let ligne = &reste[..fin];
        reste = &reste[fin + if reste[fin..].starts_with("\r\n") { 2 } else { 1 }..];
        Some(ligne)
    })
}

/// Dernier nœud à cette profondeur : le seul que la ligne suivante puisse compléter.
fn courant<'n, 'a>(racine: &'n mut Noeud<'a>, profondeur: usize) -> &'n mut Noeud<'a> {
    let mut noeud = racine;
    for _ in 0..profondeur {
        noeud = noeud.enfants.last_mut().expect("la pile suit les derniers enfants");
    }
    noeud
}

/// Appelle `lire` pour chaque enregistrement de niveau 0, puis rend les défauts tolérés. Un fichier abîmé est refusé.
pub fn enregistrements<'a>(texte: &'a str, mut lire: impl FnMut(Enregistrement<'a>) -> Resultat<()>) -> Resultat<Option<String>> {
    let mut racine: Option<Enregistrement> = None;
    let mut ouverts = 0; // niveaux que la ligne suivante peut prolonger
    let (mut premiere, mut derniere) = ("", "");
    let (mut abimees, mut nombre) = (0usize, 0usize);
    for ligne in lignes(texte) {
        nombre += 1;
        let ligne = ligne.trim_start_matches([' ', '\t', '\u{feff}']);
        if ligne.is_empty() {
            continue;
        }
        let mut morceaux = ligne.splitn(3, ' ');
        let (tete, second, suite) = (morceaux.next().unwrap_or_default(), morceaux.next(), morceaux.next());
        let niveau = second.and_then(|_| entier(tete)).and_then(|n| usize::try_from(n).ok()).filter(|n| *n <= ouverts);
        let (Some(niveau), Some(second)) = (niveau, second) else {
            abimees += 1; // ligne coupée par un logiciel fautif : rattachée à la valeur précédente
            if let Some(r) = &mut racine {
                let valeur = courant(&mut r.noeud, ouverts - 1).valeur.to_mut();
                valeur.push('\n');
                valeur.push_str(ligne);
            }
            continue;
        };
        let (xref, etiquette, valeur) = match suite {
            Some(suite) if second.starts_with('@') => {
                let (etiquette, valeur) = suite.split_once(' ').unwrap_or((suite, ""));
                (second, etiquette, valeur)
            }
            _ => ("", second, suite.unwrap_or_default()),
        };
        let valeur = if valeur.starts_with("@@") { &valeur[1..] } else { valeur };
        if niveau == 0 {
            // la valeur pouvait encore grandir (CONT, CONC) : l'enregistrement n'est lu qu'à sa fin
            if let Some(fini) =
                racine.replace(Enregistrement { xref, noeud: Noeud { etiquette, valeur: Cow::Borrowed(valeur), enfants: Vec::new() } })
            {
                lire(fini)?;
            }
            if premiere.is_empty() {
                premiere = etiquette;
            }
            derniere = etiquette;
            ouverts = 1;
            continue;
        }
        let Some(r) = &mut racine else { continue };
        let parent = courant(&mut r.noeud, niveau - 1);
        ouverts = niveau;
        match etiquette {
            "CONT" => {
                let texte = parent.valeur.to_mut();
                texte.push('\n');
                texte.push_str(valeur);
            }
            "CONC" => parent.valeur.to_mut().push_str(valeur),
            _ => {
                parent.enfants.push(Noeud { etiquette, valeur: Cow::Borrowed(valeur), enfants: Vec::new() });
                ouverts += 1;
            }
        }
    }
    if let Some(dernier) = racine {
        lire(dernier)?;
    }
    if premiere != "HEAD" {
        return refus("ce n'est pas un fichier GEDCOM (en-tête « 0 HEAD » absent)");
    }
    if derniere != "TRLR" {
        return refus("fichier incomplet : la ligne de fin « 0 TRLR » manque, l'export a sans doute été interrompu");
    }
    if abimees as f64 > nombre as f64 * LIGNES_ABIMEES_MAX {
        return refus(format!("fichier abîmé : {abimees} lignes illisibles sur {nombre}"));
    }
    Ok((abimees > 0).then(|| format!("{abimees} lignes sans niveau, rattachées à la ligne précédente")))
}

pub fn enfant<'n, 'a>(enfants: &'n [Noeud<'a>], etiquette: &str) -> Option<&'n Noeud<'a>> {
    enfants.iter().find(|e| e.etiquette == etiquette)
}

/// Valeur du premier enfant de cette étiquette, vide s'il n'y en a pas.
pub fn valeur<'n>(enfants: &'n [Noeud<'_>], etiquette: &str) -> &'n str {
    enfant(enfants, etiquette).map_or("", |e| rogner(&e.valeur))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn lire(texte: &str) -> Resultat<(Vec<String>, Option<String>)> {
        let mut lus = Vec::new();
        let avertissement = enregistrements(texte, |e| {
            lus.push(format!("{} {}", e.xref, serde_json::to_string(&e.noeud)?));
            Ok(())
        })?;
        Ok((lus, avertissement))
    }

    #[test]
    fn suites_et_arobases_doublees() {
        let (lus, _) = lire("\u{feff}0 HEAD\r\n0 @N1@ NOTE un\r1 CONT deux\n1 CONC  trois\n1 REFN @@x\n0 TRLR").unwrap();
        assert_eq!(lus[1], r#"@N1@ ["NOTE","un\ndeux trois",[["REFN","@x",[]]]]"#);
    }

    #[test]
    fn une_ligne_sans_niveau_se_rattache_a_la_precedente() {
        let corps = "1 NAME A\n".repeat(300);
        let (lus, avertissement) = lire(&format!("0 HEAD\n0 @I1@ INDI\n{corps}2 GIVN B\nsuite\n0 TRLR\n")).unwrap();
        assert!(lus[1].ends_with(r#"[["GIVN","B\nsuite",[]]]]]]"#), "{}", lus[1]);
        assert_eq!(avertissement.unwrap(), "1 lignes sans niveau, rattachées à la ligne précédente");
    }

    #[test]
    fn fichiers_refuses() {
        for (texte, message) in [("", "0 HEAD"), ("0 HEAD\n0 @I1@ INDI", "0 TRLR"), ("0 HEAD\n2 X\n0 TRLR", "1 lignes illisibles sur 3")] {
            assert!(lire(texte).unwrap_err().to_string().contains(message), "{texte}");
        }
    }

    #[test]
    fn un_export_interrompu_est_refuse() {
        let entier = std::fs::read_to_string(concat!(env!("CARGO_MANIFEST_DIR"), "/exemples/MOREL_exemple.ged")).unwrap();
        assert!(lire(&entier).unwrap().1.is_none());
        let moitie = entier.char_indices().nth(entier.chars().count() / 2).unwrap().0;
        for (texte, message) in
            [(entier[..moitie].to_owned(), "incomplet"), ("bonjour\n".repeat(50), "GEDCOM"), (entier.replace("1 SEX", "§§ SEX"), "abîmé")]
        {
            let refus = lire(&texte).unwrap_err().to_string();
            assert!(refus.contains(message), "{refus}");
        }
        assert!(lire(&entier.replace("deuxième ligne,", "deuxième\nligne,")).unwrap().1.is_some()); // une ligne coupée est tolérée, et signalée
    }
}
