//! Identité d'une personne (nom, prénoms, dates, lieu, parents, conjoints) et comparaison de deux identités.

use rusqlite::{Connection, Row, params_from_iter};
use serde::{Deserialize, Serialize};

use super::texte::neutraliser;
use crate::erreur::Resultat;
use crate::gedcom::dates::ordinal_iso;
use crate::tables::{Ensemble, Id, Table};
use crate::texte::{mots, rogner};

/// Premier et dernier jour possibles (AAAA-MM-JJ).
pub type Jours = (Option<String>, Option<String>);

/// Enregistrée avec chaque choix de l'utilisateur : la version 1 de l'application la relit aussi.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Identite {
    pub nom: String,
    pub prenoms: String,
    pub sexe: String,
    pub naissance: Option<Jours>,
    pub deces: Option<Jours>,
    pub commune: String,
    /// Père, mère ; vide si inconnu.
    pub parents: Vec<String>,
    pub conjoints: Vec<String>,
}

pub struct Noms {
    pub nom: String,
    pub prenoms: String,
    sexe: String,
}

#[derive(Default)]
struct Dates {
    naissance: Option<Jours>,
    bapteme: Option<Jours>,
    deces: Option<Jours>,
    inhumation: Option<Jours>,
}

/// Identités de tous les individus d'une base de l'arbre, ou de quelques-uns.
pub struct Identites {
    parents: Table<Id, (Option<Id>, Option<Id>)>,
    conjoints: Table<Id, Vec<Id>>,
    pub noms: Table<Id, Noms>,
    /// Individu → (fichier, identifiant dans ce fichier).
    pub fiches: Table<Id, (i64, String)>,
    dates: Table<Id, Dates>,
    communes: Table<Id, String>,
}

/// Lit toute la table, ou seulement les lignes de ces individus.
fn lire(
    connexion: &Connection,
    requete: &str,
    filtre: &str,
    individus: Option<&Ensemble<Id>>,
    mut ligne: impl FnMut(&Row) -> rusqlite::Result<()>,
) -> Resultat<()> {
    let (requete, liste) = match individus {
        None => (requete.to_owned(), None),
        Some(i) => (format!("{requete} AND ({})", filtre.replace("{liste}", "(SELECT value FROM json_each(?1))")), Some(serde_json::to_string(i)?)),
    };
    let mut demande = connexion.prepare(&requete)?;
    let mut lignes = demande.query(params_from_iter(liste))?;
    while let Some(l) = lignes.next()? {
        ligne(l)?;
    }
    Ok(())
}

impl Identites {
    pub fn toutes(connexion: &Connection) -> Resultat<Self> {
        Self::charger(connexion, None)
    }

    pub fn de_quelques_uns(connexion: &Connection, individus: impl IntoIterator<Item = Id>) -> Resultat<Self> {
        Self::charger(connexion, Some(&individus.into_iter().collect()))
    }

    fn charger(connexion: &Connection, seuls: Option<&Ensemble<Id>>) -> Resultat<Self> {
        let mut i = Self {
            parents: Table::default(),
            conjoints: Table::default(),
            noms: Table::default(),
            fiches: Table::default(),
            dates: Table::default(),
            communes: Table::default(),
        };
        lire(
            connexion,
            "SELECT mari, femme FROM unions WHERE mari IS NOT NULL AND femme IS NOT NULL",
            "mari IN {liste} OR femme IN {liste}",
            seuls,
            |l| {
                let (mari, femme) = (l.get(0)?, l.get(1)?);
                i.conjoints.entry(mari).or_default().push(femme);
                i.conjoints.entry(femme).or_default().push(mari);
                Ok(())
            },
        )?;
        lire(
            connexion,
            "SELECT individu, mari, femme FROM enfants JOIN unions ON unions.id = union_id WHERE TRUE",
            "individu IN {liste}",
            seuls,
            |l| {
                i.parents.entry(l.get(0)?).or_insert((l.get(1)?, l.get(2)?));
                Ok(())
            },
        )?;
        // l'identité cite les parents et les conjoints par leur nom
        let nommes = seuls.map(|s| {
            let mut nommes = s.clone();
            for p in s {
                nommes.extend(i.parents.get(p).into_iter().flat_map(|(a, b)| [*a, *b]).flatten());
                nommes.extend(i.conjoints.get(p).into_iter().flatten());
            }
            nommes
        });
        lire(connexion, "SELECT id, fichier, xref, nom, prenoms, sexe FROM individus WHERE TRUE", "id IN {liste}", nommes.as_ref(), |l| {
            let id = l.get(0)?;
            i.noms.insert(id, Noms { nom: neutraliser(l.get_ref(3)?.as_str()?), prenoms: neutraliser(l.get_ref(4)?.as_str()?), sexe: l.get(5)? });
            i.fiches.insert(id, (l.get(1)?, l.get(2)?));
            Ok(())
        })?;
        let requete = "SELECT individu, type, debut, fin, commune FROM evenements LEFT JOIN lieux ON lieux.id = lieu \
                       WHERE type IN ('BIRT', 'BAPM', 'DEAT', 'BURI') AND individu IS NOT NULL";
        lire(connexion, requete, "individu IN {liste}", seuls, |l| {
            let (id, type_, jours): (Id, String, Jours) = (l.get(0)?, l.get(1)?, (l.get(2)?, l.get(3)?));
            if jours.0.is_some() || jours.1.is_some() {
                let dates = i.dates.entry(id).or_default();
                let place = match type_.as_str() {
                    "BIRT" => &mut dates.naissance,
                    "BAPM" => &mut dates.bapteme,
                    "DEAT" => &mut dates.deces,
                    _ => &mut dates.inhumation,
                };
                place.get_or_insert(jours);
            }
            if matches!(type_.as_str(), "BIRT" | "BAPM")
                && let Some(commune) = l.get::<_, Option<String>>(4)?.filter(|c| !c.is_empty())
            {
                i.communes.entry(id).or_insert_with(|| neutraliser(&commune));
            }
            Ok(())
        })?;
        Ok(i)
    }

    fn nom_complet(&self, individu: Option<Id>) -> String {
        individu.and_then(|i| self.noms.get(&i)).map_or_else(String::new, |n| rogner(&format!("{} {}", n.nom, n.prenoms)).to_owned())
    }

    /// Bornes de la naissance, à défaut du baptême.
    pub fn naissance(&self, individu: Id) -> Option<&Jours> {
        self.dates.get(&individu).and_then(|d| d.naissance.as_ref().or(d.bapteme.as_ref()))
    }

    /// L'individu doit être de ceux qu'on a chargés.
    pub fn de(&self, individu: Id) -> Identite {
        let noms = &self.noms[&individu];
        let (pere, mere) = self.parents.get(&individu).copied().unwrap_or_default();
        let mut conjoints: Vec<_> = self.conjoints.get(&individu).into_iter().flatten().map(|c| self.nom_complet(Some(*c))).collect();
        conjoints.sort();
        Identite {
            nom: noms.nom.clone(),
            prenoms: noms.prenoms.clone(),
            sexe: noms.sexe.clone(),
            naissance: self.naissance(individu).cloned(),
            deces: self.dates.get(&individu).and_then(|d| d.deces.clone().or(d.inhumation.clone())),
            commune: self.communes.get(&individu).cloned().unwrap_or_default(),
            parents: vec![self.nom_complet(pere), self.nom_complet(mere)],
            conjoints,
        }
    }
}

#[derive(Debug, PartialEq)]
pub struct Comparaison {
    pub score: i64,
    pub motifs: Vec<String>,
}

/// 4 : même jour ; 1 : compatibles ; -1 : à moins de deux ans ; None : incompatibles.
fn comparer_dates(a: &Jours, b: &Jours) -> Option<i64> {
    let jours = |j: &Jours| (j.0.as_deref().and_then(ordinal_iso).unwrap_or(0), j.1.as_deref().and_then(ordinal_iso).unwrap_or(10_000_000));
    let ((a1, a2), (b1, b2)) = (jours(a), jours(b));
    if a1 == a2 && a2 == b1 && b1 == b2 {
        return Some(4);
    }
    match a1.max(b1) - a2.min(b2) {
        ecart if ecart <= 0 => Some(1),
        ecart if ecart <= 730 => Some(-1),
        _ => None,
    }
}

/// Ressemblance de deux identités, ou None si un sexe ou une date les distingue à coup sûr.
pub fn comparer(a: &Identite, b: &Identite) -> Option<Comparaison> {
    if !a.sexe.is_empty() && !b.sexe.is_empty() && a.sexe != b.sexe {
        return None;
    }
    let (mut score, mut motifs) = (0, Vec::new());
    if a.nom == b.nom {
        score += 2;
        motifs.push("nom".to_owned());
    } else {
        score -= 2;
    }
    if a.prenoms == b.prenoms {
        score += 2;
        motifs.push("prénoms".to_owned());
    } else if mots(&a.prenoms).any(|p| mots(&b.prenoms).any(|q| p == q)) {
        score += 1;
        motifs.push("un prénom commun".to_owned());
    } else if !a.prenoms.is_empty() && !b.prenoms.is_empty() {
        score -= 2;
    }
    for (x, y, libelle) in [(&a.naissance, &b.naissance, "naissance"), (&a.deces, &b.deces, "décès")] {
        if let (Some(x), Some(y)) = (x, y) {
            let points = comparer_dates(x, y)?;
            score += points;
            match points {
                4 => motifs.push(format!("même jour de {libelle}")),
                1 => motifs.push(format!("dates de {libelle} compatibles")),
                _ => {}
            }
        }
    }
    if !a.commune.is_empty() && !b.commune.is_empty() {
        if a.commune == b.commune {
            score += 1;
            motifs.push("commune de naissance".to_owned());
        } else {
            score -= 2;
        }
    }
    for (role, (x, y)) in ["père", "mère"].into_iter().zip(a.parents.iter().zip(&b.parents)) {
        if !x.is_empty() && !y.is_empty() {
            if x == y {
                score += 2;
                motifs.push(role.to_owned());
            } else {
                score -= 2;
            }
        }
    }
    if a.conjoints.iter().any(|c| !c.is_empty() && b.conjoints.contains(c)) {
        score += 2;
        motifs.push("conjoint".to_owned());
    }
    Some(Comparaison { score, motifs })
}

#[cfg(test)]
pub mod essais {
    use super::*;

    /// Personne inventée, à compléter dans chaque essai.
    pub fn personne() -> Identite {
        let jour = |j: &str| Some((Some(j.to_owned()), Some(j.to_owned())));
        Identite {
            nom: "morel".into(),
            prenoms: "jean marie".into(),
            sexe: "M".into(),
            naissance: jour("1850-03-03"),
            deces: None,
            commune: "lyon".into(),
            parents: vec!["morel paul".into(), String::new()],
            conjoints: vec!["blanc rose".into()],
        }
    }

    #[test]
    fn meme_personne() {
        let c = comparer(&personne(), &personne()).unwrap();
        assert_eq!(c.score, 13);
        assert_eq!(c.motifs, ["nom", "prénoms", "même jour de naissance", "commune de naissance", "père", "conjoint"]);
    }

    #[test]
    fn une_date_ou_un_sexe_distingue() {
        let mut autre = personne();
        autre.naissance = Some((Some("1853-01-01".into()), None));
        assert_eq!(comparer(&personne(), &autre), None);
        autre.naissance = Some((Some("1851-01-01".into()), Some("1851-12-31".into())));
        assert_eq!(comparer(&personne(), &autre).unwrap().score, 8);
        autre.sexe = "F".into();
        assert_eq!(comparer(&personne(), &autre), None);
    }

    /// La version 1 écrit `null` pour une date inconnue et une liste de deux jours pour une date connue.
    #[test]
    fn une_identite_enregistree_se_relit() {
        let texte = r#"{"nom": "x", "prenoms": "", "sexe": "", "naissance": [null, "1700-01-01"], "deces": null, "commune": "", "parents": ["", ""], "conjoints": []}"#;
        let lue: Identite = serde_json::from_str(texte).unwrap();
        assert_eq!(lue.naissance, Some((None, Some("1700-01-01".into()))));
        assert_eq!(crate::json::ecrire(&lue).unwrap(), texte);
    }
}
