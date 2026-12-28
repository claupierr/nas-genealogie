//! Un fichier .ged → ses individus, unions, événements et lieux dans la base en construction.

use std::sync::LazyLock;

use blake2::digest::consts::U8;
use blake2::{Blake2b, Digest};
use regex::Regex;
use rusqlite::{Connection, Statement};
use serde::Serialize;
use serde_json::{Map, Value};
use sha2::Sha256;

use crate::erreur::{Resultat, refus};
use crate::gedcom::dates::{Bornes, interpreter};
use crate::gedcom::encodage::decoder;
use crate::gedcom::interpretation::{Evenement, Individu, Interprete, Lieu, Union};
use crate::gedcom::lecture::enregistrements;
use crate::tables::{Id, Table};

/// Une annonce toutes les 2 000 personnes.
const PAS: usize = 2000;

/// Numérote et insère ; les liens entre fiches sont résolus une fois le fichier lu en entier.
struct Ecrivain<'c> {
    connexion: &'c Connection,
    fichier: i64,
    prochain_individu: Id,
    prochaine_union: Id,
    lieux: Table<String, Id>,
    individus: Table<String, Id>,
    /// (famille, enfant) → filiation.
    liens: Table<(String, String), String>,
    unions: Vec<Union>,
    ajouter_individu: Statement<'c>,
    ajouter_evenement: Statement<'c>,
    ajouter_lieu: Statement<'c>,
}

impl<'c> Ecrivain<'c> {
    fn nouveau(connexion: &'c Connection, fichier: i64) -> Resultat<Self> {
        let prochain = |table: &str| connexion.query_row(&format!("SELECT COALESCE(MAX(id), 0) + 1 FROM {table}"), [], |l| l.get::<_, Id>(0));
        let lieux = connexion.prepare("SELECT libelle, id FROM lieux")?.query_map([], |l| Ok((l.get(0)?, l.get(1)?)))?.collect::<Result<_, _>>()?;
        Ok(Self {
            connexion,
            fichier,
            prochain_individu: prochain("individus")?,
            prochaine_union: prochain("unions")?,
            lieux,
            individus: Table::default(),
            liens: Table::default(),
            unions: Vec::new(),
            ajouter_individu: connexion.prepare("INSERT INTO individus VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, NULL)")?,
            ajouter_evenement: connexion.prepare(
                "INSERT INTO evenements (individu, union_id, type, valeur, date, debut, fin, precision, lieu, details) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
            )?,
            ajouter_lieu: connexion.prepare(
                "INSERT INTO lieux (libelle, commune, code, departement, region, pays, subdivision, latitude, longitude) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
            )?,
        })
    }

    fn evenements(&mut self, individu: Option<Id>, union: Option<Id>, liste: &[Evenement]) -> Resultat<()> {
        for e in liste {
            let bornes = if e.date.is_empty() { Bornes::SANS_DATE } else { interpreter(&e.date) };
            let lieu = e.lieu.as_ref().map(|l| self.lieu(l)).transpose()?;
            self.ajouter_evenement.execute((
                individu,
                union,
                &e.type_,
                &e.valeur,
                &e.date,
                bornes.debut,
                bornes.fin,
                bornes.precision.nom(),
                lieu,
                &e.details,
            ))?;
        }
        Ok(())
    }

    fn lieu(&mut self, lieu: &Lieu) -> Resultat<Id> {
        if let Some(id) = self.lieux.get(&lieu.libelle) {
            return Ok(*id);
        }
        let [commune, code, departement, region, pays, subdivision] = &lieu.champs;
        let id = self.ajouter_lieu.insert((&lieu.libelle, commune, code, departement, region, pays, subdivision, lieu.latitude, lieu.longitude))?;
        self.lieux.insert(lieu.libelle.clone(), id);
        Ok(id)
    }

    fn individu(&mut self, xref: &str, i: Individu) -> Resultat<()> {
        let numero = self.prochain_individu;
        self.prochain_individu += 1;
        self.individus.insert(xref.to_owned(), numero);
        self.ajouter_individu.execute((numero, self.fichier, xref, &i.nom, &i.prenoms, i.sexe, &i.filiation, &i.details, empreinte(&i)))?;
        self.evenements(Some(numero), None, &i.evenements)?;
        for (famille, filiation) in i.liens {
            self.liens.insert((famille, xref.to_owned()), if filiation.is_empty() { i.filiation.clone() } else { filiation });
        }
        Ok(())
    }

    /// Écrit les unions ; renvoie le nombre de références vers une fiche absente du fichier.
    fn terminer(&mut self) -> Resultat<usize> {
        let mut absentes = 0;
        let mut ajouter_union = self.connexion.prepare("INSERT INTO unions VALUES (?1, ?2, ?3, ?4, ?5, ?6, NULL)")?;
        let mut ajouter_enfant = self.connexion.prepare("INSERT OR IGNORE INTO enfants VALUES (?1, ?2, ?3, ?4)")?;
        for u in std::mem::take(&mut self.unions) {
            let numero = self.prochaine_union;
            self.prochaine_union += 1;
            absentes += u.conjoints.iter().chain(&u.enfants).filter(|x| !x.is_empty() && !self.individus.contains_key(*x)).count();
            let [mari, femme] = u.conjoints.each_ref().map(|x| self.individus.get(x));
            ajouter_union.execute((numero, self.fichier, &u.xref, mari, femme, &u.details))?;
            for (rang, xref) in u.enfants.iter().enumerate() {
                if let Some(enfant) = self.individus.get(xref) {
                    let filiation = self.liens.get(&(u.xref.clone(), xref.clone())).map_or("", String::as_str);
                    ajouter_enfant.execute((numero, enfant, rang as i64, filiation))?;
                }
            }
            self.evenements(None, Some(numero), &u.evenements)?;
        }
        Ok(absentes)
    }
}

/// Texte entre apostrophes, à la manière de Python : la version 1 calculait l'empreinte ainsi. Tout autre calcul ferait passer chaque fiche
/// pour modifiée au premier rafraîchissement.
fn citer(texte: &str, sortie: &mut String) {
    static INVISIBLE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^[\p{C}\p{Z}]$").expect("motif"));
    let guillemet = if texte.contains('\'') && !texte.contains('"') { '"' } else { '\'' };
    sortie.push(guillemet);
    for c in texte.chars() {
        match c {
            '\\' => sortie.push_str("\\\\"),
            '\n' => sortie.push_str("\\n"),
            '\r' => sortie.push_str("\\r"),
            '\t' => sortie.push_str("\\t"),
            _ if c == guillemet => sortie.extend(['\\', c]),
            ' '..='~' => sortie.push(c),
            _ if INVISIBLE.is_match(c.encode_utf8(&mut [0; 4])) => {
                let code = c as u32;
                sortie.push_str(&match code {
                    0..=0xff => format!("\\x{code:02x}"),
                    0x100..=0xffff => format!("\\u{code:04x}"),
                    _ => format!("\\U{code:08x}"),
                });
            }
            _ => sortie.push(c),
        }
    }
    sortie.push(guillemet);
}

fn citer_ou_rien(texte: Option<&str>, sortie: &mut String) {
    match texte {
        Some(t) => citer(t, sortie),
        None => sortie.push_str("None"),
    }
}

fn citer_notes(notes: &[String], sortie: &mut String) {
    if notes.is_empty() {
        return sortie.push_str("None");
    }
    for (k, note) in notes.iter().enumerate() {
        sortie.push_str(if k == 0 { "[" } else { ", " });
        citer(note, sortie);
    }
    sortie.push(']');
}

/// Contenu propre de la fiche (sans identifiants ni dates de saisie), pour compter les fiches modifiées d'un export à l'autre.
fn empreinte(i: &Individu) -> String {
    let mut contenu = String::from("(");
    for texte in [&i.nom, &i.prenoms, i.sexe, &i.filiation] {
        citer(texte, &mut contenu);
        contenu.push_str(", ");
    }
    contenu.push('[');
    for (k, e) in i.evenements.iter().enumerate() {
        contenu.push_str(if k == 0 { "(" } else { ", (" });
        for texte in [&e.type_, &e.valeur, &e.date] {
            citer(texte, &mut contenu);
            contenu.push_str(", ");
        }
        citer_ou_rien(e.lieu.as_ref().map(|l| l.libelle.as_str()), &mut contenu);
        contenu.push_str(", ");
        citer_notes(&e.notes, &mut contenu);
        contenu.push(')');
    }
    contenu.push_str("], ");
    citer_notes(&i.notes, &mut contenu);
    contenu.push_str(", ");
    citer_ou_rien(Some(i.surnom.as_str()).filter(|s| !s.is_empty()), &mut contenu);
    contenu.push(')');
    hexadecimal(&Blake2b::<U8>::digest(contenu.as_bytes()))
}

fn hexadecimal(octets: &[u8]) -> String {
    octets.iter().map(|o| format!("{o:02x}")).collect()
}

pub fn empreinte_fichier(octets: &[u8]) -> String {
    hexadecimal(&Sha256::digest(octets))
}

#[derive(PartialEq)]
struct Effectifs {
    individus: usize,
    familles: usize,
}

impl std::fmt::Display for Effectifs {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{{'INDI': {}, 'FAM': {}}}", self.individus, self.familles)
    }
}

/// Comptés dans le texte, sans l'analyser : la base doit en contenir autant.
fn compter(texte: &str) -> Effectifs {
    static INDI: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?m)^[\s\x1c-\x1f]*0 @[^@\n]+@ INDI").expect("motif"));
    static FAM: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?m)^[\s\x1c-\x1f]*0 @[^@\n]+@ FAM\b").expect("motif"));
    Effectifs { individus: INDI.find_iter(texte).count(), familles: FAM.find_iter(texte).count() }
}

#[derive(Serialize)]
struct CompteRendu<'a> {
    #[serde(flatten)]
    entete: &'a Map<String, Value>,
    encodage: &'a str,
    personnes: usize,
    unions: usize,
    avertissements: &'a [String],
    etiquettes: Vec<(&'a String, &'a usize)>,
}

/// Écrit le fichier dans la base, avec son compte rendu. Erreur si le fichier est inutilisable.
pub fn importer(connexion: &Connection, fichier: i64, nom: &str, octets: &[u8], mut avancer: impl FnMut(&str, f64)) -> Resultat<()> {
    let decode = decoder(octets)?;
    let (texte, mut avertissements) = (decode.texte, decode.avertissements);
    let attendus = compter(&texte);
    let (mut interprete, mut ecrivain) = (Interprete::default(), Ecrivain::nouveau(connexion, fichier)?);
    let mut ajouter_texte = connexion.prepare("INSERT OR REPLACE INTO textes VALUES (?1, ?2, ?3, ?4)")?;
    let abimees = enregistrements(&texte, |e| {
        let (etiquette, enfants) = (e.noeud.etiquette, &e.noeud.enfants);
        match etiquette {
            "INDI" => {
                if ecrivain.individus.contains_key(e.xref) {
                    return refus(format!("identifiant {} donné à deux personnes", e.xref));
                }
                ecrivain.individu(e.xref, interprete.individu(enfants)?)?;
                let lus = ecrivain.individus.len();
                if lus.is_multiple_of(PAS) {
                    avancer(&format!("{nom} : {lus} personnes sur {}", attendus.individus), lus as f64 / attendus.individus as f64);
                }
            }
            "FAM" => ecrivain.unions.push(interprete.union(e.xref, enfants)?),
            "HEAD" => interprete.lire_entete(enfants),
            "NOTE" | "SNOTE" | "SOUR" | "REPO" | "OBJE" | "SUBM" => {
                let contenu = match etiquette {
                    "NOTE" | "SNOTE" => serde_json::to_string(&serde_json::json!({ "texte": e.noeud.valeur }))?,
                    "SOUR" => interprete.source(enfants)?,
                    _ => serde_json::to_string(&serde_json::json!({ "divers": enfants }))?,
                };
                ajouter_texte.execute((fichier, e.xref, etiquette, contenu))?;
            }
            "TRLR" => {}
            _ => interprete.compter(etiquette),
        }
        Ok(())
    })?;
    avertissements.extend(abimees);
    if ecrivain.individus.is_empty() {
        return refus("aucune personne dans ce fichier");
    }
    let lus = Effectifs { individus: ecrivain.individus.len(), familles: ecrivain.unions.len() };
    match ecrivain.terminer()? {
        0 => {}
        n => avertissements.push(format!("{n} liens vers une fiche absente du fichier")),
    }
    if lus != attendus {
        return refus(format!("contrôle des effectifs : {attendus} dans le fichier, {lus} dans la base"));
    }
    let illisibles: i64 = connexion.query_row(
        "SELECT COUNT(*) FROM evenements WHERE precision = 'texte' AND (individu IN (SELECT id FROM individus WHERE fichier = ?1) \
         OR union_id IN (SELECT id FROM unions WHERE fichier = ?1))",
        [fichier],
        |l| l.get(0),
    )?;
    if illisibles > 0 {
        avertissements.push(format!("{illisibles} dates illisibles, gardées en texte"));
    }
    let mut etiquettes: Vec<_> = interprete.inconnues.iter().collect();
    etiquettes.sort_by_key(|(_, n)| std::cmp::Reverse(**n)); // à égalité, dans l'ordre du fichier
    let compte_rendu = CompteRendu {
        entete: &interprete.entete,
        encodage: decode.encodage,
        personnes: lus.individus,
        unions: lus.familles,
        avertissements: &avertissements,
        etiquettes,
    };
    connexion
        .execute("INSERT INTO fichiers VALUES (?1, ?2, ?3, ?4)", (fichier, nom, empreinte_fichier(octets), serde_json::to_string(&compte_rendu)?))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn citation_a_la_maniere_de_python() {
        for (texte, attendu) in [
            ("a", "'a'"),
            ("d'Été", "\"d'Été\""),
            ("'\"", "'\\'\"'"),
            ("a\\\n\t\u{1}\u{a0}\u{200b}\u{e000}\u{e0001}", "'a\\\\\\n\\t\\x01\\xa0\\u200b\\ue000\\U000e0001'"),
        ] {
            let mut sortie = String::new();
            citer(texte, &mut sortie);
            assert_eq!(sortie, attendu);
        }
    }
}
