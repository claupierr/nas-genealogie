//! Valeurs comparables tirées des textes d'une personne : prénoms, nom, métiers.
//!
//! Une valeur est une clé, sans accents ni majuscules, accompagnée de la forme écrite. Ce qui n'est pas une valeur (« ? », « Enfant anonyme »)
//! est omis.

use std::sync::{Arc, LazyLock};

use regex::Regex;

use crate::rapprochement::texte::neutraliser;
use crate::tables::Table;
use crate::texte::{mots, rogner};

/// Partagée entre toutes les personnes qui la portent.
pub type Cle = Arc<str>;

pub struct Valeur {
    pub cle: Cle,
    pub forme: String,
}

const ANONYMES: [&str; 4] = ["enfant", "anonyme", "inconnu", "inconnue"];
/// « maître cordonnier » relève de « cordonnier ».
const TITRES: [&str; 7] = ["maitre", "garcon", "compagnon", "apprenti", "ancien", "aide", "ouvrier"];
const FEMININS: [(&str, &str); 8] =
    [("trice", "teur"), ("euse", "eur"), ("iere", "ier"), ("ienne", "ien"), ("onne", "on"), ("ere", "er"), ("ande", "and"), ("ante", "ant")];

fn plusieurs_lettres(cle: &str) -> bool {
    cle.chars().nth(1).is_some()
}

/// « Jean-Baptiste Marie » : « jean-baptiste » et « marie » ; « Jean Baptiste » en donne deux, tant qu'on ne les a pas réunis.
pub fn prenoms(texte: &str) -> Vec<Valeur> {
    let lus: Vec<(String, &str)> = mots(texte).map(|mot| (neutraliser(mot).replace(' ', "-"), mot)).collect();
    if lus.first().and_then(|(cle, _)| cle.split('-').next()).is_some_and(|debut| ANONYMES.contains(&debut)) {
        return Vec::new();
    }
    lus.into_iter().filter(|(cle, _)| plusieurs_lettres(cle)).map(|(cle, mot)| Valeur { cle: cle.into(), forme: mot.to_owned() }).collect()
}

pub fn nom(texte: &str) -> Option<Valeur> {
    let cle = neutraliser(texte);
    (plusieurs_lettres(&cle) && !ANONYMES.contains(&cle.as_str())).then(|| Valeur { cle: cle.into(), forme: texte.to_owned() })
}

/// Plusieurs métiers séparés par des virgules comptent chacun. Un nom de pays seul est un lieu saisi au mauvais endroit.
pub fn metiers(texte: &str, est_pays: impl Fn(&str) -> bool) -> Vec<Valeur> {
    /// « Meunier (à Aytré), puis farinier »
    static REMARQUE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\([^)]*\)?|\bpuis\b").expect("motif"));
    let sans_remarque = REMARQUE.replace_all(texte, "");
    sans_remarque
        .split([',', ';', '/'])
        .map(|m| (neutraliser(m), rogner(m)))
        .filter(|(cle, _)| plusieurs_lettres(cle) && !est_pays(cle))
        .map(|(cle, forme)| Valeur { cle: cle.into(), forme: forme.to_owned() })
        .collect()
}

/// Forme commune au masculin et au féminin, au singulier et au pluriel : pour comparer, jamais pour afficher.
pub fn masculin(metier: &str) -> String {
    let mut formes = Vec::new();
    for mot in mots(metier) {
        let singulier = mot.strip_suffix(['s', 'x']).filter(|m| m.chars().count() >= 3).unwrap_or(mot);
        let feminin = FEMININS
            .iter()
            .find_map(|(f, m)| singulier.strip_suffix(f).filter(|racine| racine.chars().count() >= 2).map(|racine| format!("{racine}{m}")));
        formes.push(feminin.unwrap_or_else(|| singulier.to_owned()));
    }
    formes.join(" ")
}

/// Grand domaine d'un métier, d'après la liste fournie avec l'application (referentiels/domaines.json).
pub struct Domaines {
    pub noms: Vec<Cle>,
    domaine_de: Table<String, Cle>,
}

impl Domaines {
    pub fn nouveaux(listes: &Table<String, Vec<String>>) -> Self {
        let noms: Vec<Cle> = listes.keys().map(|d| Cle::from(d.as_str())).collect();
        let domaine_de =
            noms.iter().zip(listes.values()).flat_map(|(d, metiers)| metiers.iter().map(|m| (masculin(&neutraliser(m)), d.clone()))).collect();
        Self { noms, domaine_de }
    }

    /// None s'il ne figure pas dans la liste.
    pub fn classer(&self, cle: &str) -> Option<Cle> {
        let forme = masculin(cle);
        let mots: Vec<&str> = mots(&forme).collect();
        for debut in 0..mots.len() {
            // « garde champêtre » avant « garde »
            let trouve = (debut + 1..=mots.len()).rev().find_map(|fin| self.domaine_de.get(&mots[debut..fin].join(" ")));
            if trouve.is_some() || !TITRES.contains(&mots[debut]) {
                return trouve.cloned();
            }
        }
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn cles(valeurs: Vec<Valeur>) -> Vec<String> {
        valeurs.iter().map(|v| v.cle.to_string()).collect()
    }

    #[test]
    fn valeurs_d_un_texte() {
        assert_eq!(cles(prenoms("Jean-Baptiste Édmé X ?")), ["jean-baptiste", "edme"]);
        assert!(prenoms("Enfant sans vie").is_empty());
        assert_eq!(cles(metiers("Meunier (à Aytré), puis farinier / Belgique", |c| c == "belgique")), ["meunier", "farinier"]);
        assert!(nom("Inconnue").is_none());
    }

    #[test]
    fn forme_commune() {
        for (metier, attendu) in [
            ("cultivatrices", "cultivateur"),
            ("fermiere", "fermier"),
            ("bas", "bas"),
            ("gars", "gar"),
            ("mere", "mere"),
            ("marchande de vins", "marchand de vin"),
        ] {
            assert_eq!(masculin(metier), attendu, "{metier}");
        }
    }

    #[test]
    fn un_titre_ne_cache_pas_le_metier() {
        let listes = Table::from_iter([
            ("Bois".to_owned(), vec!["Menuisier".to_owned()]),
            ("Loi".to_owned(), vec!["Garde champêtre".to_owned(), "Aide".to_owned()]),
        ]);
        let domaines = Domaines::nouveaux(&listes);
        assert_eq!(domaines.classer("ancien maitre menuisier en meubles").as_deref(), Some("Bois"));
        assert_eq!(domaines.classer("gardes champetres").as_deref(), Some("Loi"));
        assert_eq!(domaines.classer("bon menuisier"), None);
    }

    #[test]
    fn valeurs_inconnues_et_domaines() {
        for inconnu in ["", "?", "Enfant Anonyme", "Enfant-Sans-Vie", "x"] {
            assert!(prenoms(inconnu).is_empty(), "{inconnu}");
        }
        let listes =
            [("Terre", "laboureur"), ("Artisanat", "cordonnier"), ("Justice", "garde champêtre"), ("Autre", "garde"), ("École", "maître d'école")];
        let domaines = Domaines::nouveaux(&listes.into_iter().map(|(d, m)| (d.to_owned(), vec![m.to_owned()])).collect());
        for (metier, attendu) in [
            ("laboureur a bras", Some("Terre")),
            ("maitre cordonnier", Some("Artisanat")),
            ("cordonniere", Some("Artisanat")),
            ("garde champetre", Some("Justice")),
            ("garde de nuit", Some("Autre")),
            ("maitre d ecole", Some("École")),
            ("astronaute", None),
            ("nuit cordonnier", None),
        ] {
            assert_eq!(domaines.classer(metier).as_deref(), attendu, "{metier}");
        }
    }

    /// Un métier de la liste n'a qu'un domaine, sauf à rendre le classement dépendant de l'ordre du fichier.
    #[test]
    fn le_referentiel_ne_se_contredit_pas() {
        let mut vus: Table<String, &str> = Table::default();
        for (domaine, metiers) in crate::stockage::referentiels::DOMAINES.iter() {
            for m in metiers {
                let connu = *vus.entry(masculin(&neutraliser(m))).or_insert(domaine);
                assert_eq!(connu, domaine, "{m}");
            }
        }
    }
}
