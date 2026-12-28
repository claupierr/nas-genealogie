//! Choix de l'utilisateur : fichiers et branches, fusions, valeurs retenues, lieux corrigés, écritures regroupées, personne centrale, réglages.
//!
//! Une personne y est désignée par une `reference` : son fichier, son identifiant dans ce fichier, et son identité (nom, dates, parents), qui
//! permet de la retrouver si le logiciel renumérote ses exports. `version` augmente à chaque choix qui demande de refaire les calculs.

use std::fs;
use std::path::Path;

use rusqlite::{Connection, OptionalExtension, Transaction, TransactionBehavior};
use serde::Serialize;
use serde_json::{Map, Value};

use crate::erreur::{Erreur, Resultat, introuvable, refus};
use crate::json;
use crate::rapprochement::identite::Identite;
use crate::rapprochement::retrouver::Designee;
use crate::tables::{Id, Table};
use crate::texte::{capitaliser, rogner};

const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS meta (cle TEXT PRIMARY KEY, valeur TEXT NOT NULL) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS fichiers (id INTEGER PRIMARY KEY, nom TEXT NOT NULL UNIQUE, branche TEXT NOT NULL,
    ignore INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS personnes (id INTEGER PRIMARY KEY, fichier INTEGER NOT NULL, xref TEXT NOT NULL, identite TEXT NOT NULL,
    UNIQUE (fichier, xref));
CREATE TABLE IF NOT EXISTS rapprochements (a INTEGER NOT NULL, b INTEGER NOT NULL, meme INTEGER NOT NULL, PRIMARY KEY (a, b)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS valeurs (personne INTEGER NOT NULL, champ TEXT NOT NULL, PRIMARY KEY (personne, champ)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS lieux (cle TEXT PRIMARY KEY, latitude REAL, longitude REAL) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS regroupements (domaine TEXT NOT NULL, variante TEXT NOT NULL, vers TEXT, PRIMARY KEY (domaine, variante)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS reglages (cle TEXT PRIMARY KEY, valeur TEXT NOT NULL) WITHOUT ROWID;
INSERT OR IGNORE INTO meta VALUES ('version', '0');
";

/// Latitude, longitude.
pub type Point = (f64, f64);

pub fn ouvrir(chemin: &Path) -> Resultat<Connection> {
    if let Some(dossier) = chemin.parent() {
        fs::create_dir_all(dossier)?;
    }
    let mut connexion = Connection::open(chemin)?;
    connexion.execute_batch(SCHEMA)?;
    retirer_teintes(&mut connexion)?;
    Ok(connexion)
}

/// Jusqu'à la version 1.1, chaque fichier avait une couleur, obligatoire : tant que la colonne existe, aucun fichier ne peut plus s'ajouter.
fn retirer_teintes(connexion: &mut Connection) -> Resultat<()> {
    let presente = |c: &Connection| {
        c.query_row("SELECT COUNT(*) FROM pragma_table_info('fichiers') WHERE name = 'teinte'", [], |l| l.get::<_, i64>(0)).map(|n| n > 0)
    };
    if presente(connexion)? {
        let transaction = ecrire(connexion)?;
        if presente(&transaction)? {
            transaction.execute_batch("ALTER TABLE fichiers DROP COLUMN teinte")?; // une autre page a pu le faire à l'instant
        }
        transaction.commit()?;
    }
    Ok(())
}

/// Lire puis écrire d'un seul tenant : deux appareils peuvent changer deux choix en même temps.
pub fn ecrire(connexion: &mut Connection) -> Resultat<Transaction<'_>> {
    Ok(connexion.transaction_with_behavior(TransactionBehavior::Immediate)?)
}

/// Toutes les lignes d'une requête, chacune convertie par `ligne`.
fn lister<T>(
    connexion: &Connection,
    requete: &str,
    parametres: impl rusqlite::Params,
    ligne: impl FnMut(&rusqlite::Row) -> rusqlite::Result<T>,
) -> Resultat<Vec<T>> {
    Ok(connexion.prepare(requete)?.query_map(parametres, ligne)?.collect::<Result<_, _>>()?)
}

pub fn version(connexion: &Connection) -> Resultat<i64> {
    Ok(connexion.query_row("SELECT CAST(valeur AS INTEGER) FROM meta WHERE cle = 'version'", [], |l| l.get(0))?)
}

fn nouvelle_version(connexion: &Connection) -> Resultat<()> {
    connexion.execute("UPDATE meta SET valeur = CAST(valeur AS INTEGER) + 1 WHERE cle = 'version'", [])?;
    Ok(())
}

// --- Fichiers et branches ---

#[derive(Clone, Serialize)]
pub struct Fichier {
    pub id: i64,
    pub nom: String,
    pub branche: String,
    pub ignore: bool,
}

pub fn fichiers(connexion: &Connection) -> Resultat<Vec<Fichier>> {
    lister(connexion, "SELECT id, nom, branche, ignore FROM fichiers ORDER BY id", [], |l| {
        Ok(Fichier { id: l.get(0)?, nom: l.get(1)?, branche: l.get(2)?, ignore: l.get(3)? })
    })
}

/// Nouvelle branche, nommée d'après le fichier (« MOREL_export.ged » → « Morel »).
pub fn ajouter_fichier(connexion: &Connection, nom: &str, ignore: bool) -> Resultat<i64> {
    let tige = Path::new(nom).file_stem().map_or_else(String::new, |t| t.to_string_lossy().into_owned());
    let branche = match capitaliser(tige.split(['_', ' ']).next().unwrap_or_default()) {
        b if b.is_empty() => nom.to_owned(),
        b => b,
    };
    connexion.execute("INSERT INTO fichiers (nom, branche, ignore) VALUES (?1, ?2, ?3)", (nom, branche, ignore))?;
    Ok(connexion.last_insert_rowid())
}

pub fn renommer_fichier(connexion: &Connection, fichier: i64, nom: &str) -> Resultat<()> {
    connexion.execute("UPDATE fichiers SET nom = ?1 WHERE id = ?2", (nom, fichier))?;
    Ok(())
}

pub fn modifier_fichier(connexion: &mut Connection, fichier: i64, champs: &Map<String, Value>) -> Resultat<()> {
    if champs.is_empty() || champs.keys().any(|c| c != "branche" && c != "ignore") {
        return refus("branche ou ignore attendus");
    }
    if !connexion.prepare("SELECT 1 FROM fichiers WHERE id = ?1")?.exists([fichier])? {
        return introuvable("Fichier inconnu");
    }
    let branche = champs.get("branche").map(|b| rogner(b.as_str().unwrap_or_default()));
    if branche.is_some_and(|b| !(1..=30).contains(&b.chars().count())) {
        return refus("Nom de branche : de 1 à 30 caractères");
    }
    let ignore = champs.get("ignore").map(Value::as_bool);
    if ignore == Some(None) {
        return refus("ignore : vrai ou faux");
    }
    connexion.execute(
        "UPDATE fichiers SET branche = COALESCE(?1, branche), ignore = COALESCE(?2, ignore) WHERE id = ?3",
        (branche, ignore.flatten(), fichier),
    )?;
    Ok(())
}

// --- Personnes désignées par un choix ---

pub fn designer(connexion: &Connection, fichier: i64, xref: &str, identite: &Identite) -> Resultat<Id> {
    connexion.execute(
        "INSERT INTO personnes (fichier, xref, identite) VALUES (?1, ?2, ?3) ON CONFLICT (fichier, xref) DO UPDATE SET identite = excluded.identite",
        (fichier, xref, json::ecrire(identite)?),
    )?;
    designee(connexion, fichier, xref)?.ok_or_else(|| Erreur::Panne("désignation perdue".to_owned()))
}

/// Choix qui porte sur cette fiche.
pub fn designee(connexion: &Connection, fichier: i64, xref: &str) -> Resultat<Option<Id>> {
    Ok(connexion.query_row("SELECT id FROM personnes WHERE fichier = ?1 AND xref = ?2", (fichier, xref), |l| l.get(0)).optional()?)
}

/// (référence, fichier, identifiant) de toutes les personnes désignées.
pub fn fiches_designees(connexion: &Connection) -> Resultat<Vec<(Id, i64, String)>> {
    lister(connexion, "SELECT id, fichier, xref FROM personnes ORDER BY id", [], |l| Ok((l.get(0)?, l.get(1)?, l.get(2)?)))
}

pub fn identite(connexion: &Connection, reference: Id) -> Resultat<Option<Identite>> {
    let texte: Option<String> = connexion.query_row("SELECT identite FROM personnes WHERE id = ?1", [reference], |l| l.get(0)).optional()?;
    Ok(texte.map(|t| serde_json::from_str(&t)).transpose()?)
}

/// Personnes utilisées par au moins un choix, avec leur identité.
pub fn designees(connexion: &Connection) -> Resultat<Vec<Designee>> {
    let requete = "SELECT id, fichier, xref, identite FROM personnes WHERE id IN (SELECT a FROM rapprochements UNION SELECT b FROM rapprochements \
                   UNION SELECT personne FROM valeurs) OR id = ?1 ORDER BY id";
    lister(connexion, requete, [centrale(connexion)?], |l| Ok((l.get(0)?, l.get(1)?, l.get(2)?, l.get::<_, String>(3)?)))?
        .into_iter()
        .map(|(reference, fichier, xref, identite)| Ok(Designee { reference, fichier, xref, identite: serde_json::from_str(&identite)? }))
        .collect()
}

/// Rattache un choix à une autre fiche (export renuméroté). Si cette fiche était déjà désignée, les deux désignations n'en font qu'une.
fn redesigner(connexion: &Connection, personne: Id, fichier: i64, xref: &str, identite: &Identite) -> Resultat<()> {
    if let Some(autre) = designee(connexion, fichier, xref)?.filter(|a| *a != personne) {
        connexion.execute("UPDATE OR IGNORE valeurs SET personne = ?1 WHERE personne = ?2", (personne, autre))?;
        let siens = lister(connexion, "SELECT a, b, meme FROM rapprochements WHERE ?1 IN (a, b)", [autre], |l| {
            Ok((l.get(0)?, l.get(1)?, l.get::<_, bool>(2)?))
        })?;
        for (a, b, meme) in siens {
            let [a, b]: [Id; 2] = [a, b].map(|p| if p == autre { personne } else { p });
            if a != b {
                connexion.execute("INSERT OR IGNORE INTO rapprochements VALUES (?1, ?2, ?3)", (a.min(b), a.max(b), meme))?;
            }
        }
        if centrale(connexion)? == Some(autre) {
            ecrire_reglage(connexion, "centrale", &personne)?;
        }
        oublier(connexion, autre)?;
    }
    connexion
        .execute("UPDATE personnes SET fichier = ?1, xref = ?2, identite = ?3 WHERE id = ?4", (fichier, xref, json::ecrire(identite)?, personne))?;
    Ok(())
}

/// Fait suivre tous les choix à la numérotation d'une nouvelle base. Dans la transaction de l'appelant.
///
/// Les anciens identifiants sont tous libérés d'abord : l'export a pu les donner à d'autres personnes. Un choix perdu garde le sien, marqué
/// (« @I5@ 12 », l'espace étant impossible dans un identifiant) : il aide encore à retrouver la personne, sans désigner la fiche qui porte ce
/// numéro aujourd'hui.
pub fn redesigner_toutes(connexion: &Connection, fiches: &[(Id, i64, &str, Identite)], perdues: &[Id]) -> Resultat<()> {
    let mut liberer = connexion.prepare("UPDATE personnes SET xref = xref || ' ' || id WHERE id = ?1 AND instr(xref, ' ') = 0")?;
    for personne in fiches.iter().map(|f| f.0).chain(perdues.iter().copied()) {
        liberer.execute([personne])?;
    }
    for (personne, fichier, xref, identite) in fiches {
        redesigner(connexion, *personne, *fichier, xref, identite)?;
    }
    Ok(())
}

fn oublier(connexion: &Connection, personne: Id) -> Resultat<()> {
    connexion.execute("DELETE FROM rapprochements WHERE ?1 IN (a, b)", [personne])?;
    connexion.execute("DELETE FROM valeurs WHERE personne = ?1", [personne])?;
    connexion.execute("DELETE FROM personnes WHERE id = ?1", [personne])?;
    Ok(())
}

/// Décision de l'utilisateur sur un choix orphelin.
pub fn rattacher(connexion: &mut Connection, personne: Id, fichier: i64, xref: &str, identite: &Identite) -> Resultat<()> {
    let transaction = ecrire(connexion)?;
    if !transaction.prepare("SELECT 1 FROM personnes WHERE id = ?1")?.exists([personne])? {
        return introuvable("Choix inconnu");
    }
    redesigner(&transaction, personne, fichier, xref, identite)?;
    nouvelle_version(&transaction)?;
    Ok(transaction.commit()?)
}

/// Supprime tous les choix qui portent sur cette personne.
pub fn abandonner(connexion: &mut Connection, personne: Id) -> Resultat<()> {
    let transaction = ecrire(connexion)?;
    if centrale(&transaction)? == Some(personne) {
        transaction.execute("DELETE FROM reglages WHERE cle = 'centrale'", [])?;
    }
    oublier(&transaction, personne)?;
    nouvelle_version(&transaction)?;
    Ok(transaction.commit()?)
}

// --- Fusions et valeurs retenues ---

/// Même personne, personnes différentes, ou décision retirée (None). Dans la transaction de l'appelant.
pub fn decider(connexion: &Connection, a: Id, b: Id, meme: Option<bool>) -> Resultat<()> {
    let (a, b) = (a.min(b), a.max(b));
    match meme {
        None => connexion.execute("DELETE FROM rapprochements WHERE a = ?1 AND b = ?2", (a, b))?,
        Some(meme) => connexion.execute("INSERT OR REPLACE INTO rapprochements VALUES (?1, ?2, ?3)", (a, b, meme))?,
    };
    nouvelle_version(connexion)
}

pub fn rapprochements(connexion: &Connection) -> Resultat<Vec<(Id, Id, bool)>> {
    lister(connexion, "SELECT a, b, meme FROM rapprochements", [], |l| Ok((l.get(0)?, l.get(1)?, l.get(2)?)))
}

/// (personne désignée, champ) : pour ce champ, c'est la valeur du fichier de cette personne qui s'affiche.
pub fn valeurs(connexion: &Connection) -> Resultat<Vec<(Id, String)>> {
    lister(connexion, "SELECT personne, champ FROM valeurs", [], |l| Ok((l.get(0)?, l.get(1)?)))
}

pub fn retenir_valeur(connexion: &mut Connection, personne: Id, champ: &str, rivales: &[Id]) -> Resultat<()> {
    let transaction = ecrire(connexion)?;
    for rivale in rivales {
        transaction.execute("DELETE FROM valeurs WHERE personne = ?1 AND champ = ?2", (rivale, champ))?;
    }
    transaction.execute("INSERT OR IGNORE INTO valeurs VALUES (?1, ?2)", (personne, champ))?;
    Ok(transaction.commit()?)
}

// --- Lieux corrigés ---

/// Commune (clé de calculs/localisation) → position choisie ; None si elle est volontairement laissée hors de la carte.
pub fn lieux(connexion: &Connection) -> Resultat<Table<String, Option<Point>>> {
    let lignes = lister(connexion, "SELECT cle, latitude, longitude FROM lieux", [], |l| {
        let (latitude, longitude): (Option<f64>, Option<f64>) = (l.get(1)?, l.get(2)?);
        Ok((l.get(0)?, latitude.zip(longitude)))
    })?;
    Ok(lignes.into_iter().collect())
}

pub enum Correction {
    Position(Point),
    /// Laissé hors de la carte.
    Ecarte,
    /// Correction retirée.
    Aucune,
}

impl Correction {
    /// [latitude, longitude], « ecarte », ou null.
    pub fn lire(point: &Value) -> Resultat<Self> {
        match point {
            Value::Null => return Ok(Self::Aucune),
            Value::String(s) if s == "ecarte" => return Ok(Self::Ecarte),
            Value::Array(p) if p.len() == 2 => {
                if let (Some(latitude), Some(longitude)) = (p[0].as_f64(), p[1].as_f64())
                    && (-90.0..=90.0).contains(&latitude)
                    && (-180.0..=180.0).contains(&longitude)
                {
                    return Ok(Self::Position((latitude, longitude)));
                }
            }
            _ => {}
        }
        refus("Position invalide")
    }
}

pub fn corriger_lieux(connexion: &mut Connection, corrections: &[(String, Correction)]) -> Resultat<()> {
    let transaction = ecrire(connexion)?;
    for (cle, correction) in corrections {
        let point = match correction {
            Correction::Aucune => {
                transaction.execute("DELETE FROM lieux WHERE cle = ?1", [cle])?;
                continue;
            }
            Correction::Ecarte => None,
            Correction::Position(p) => Some(*p),
        };
        transaction.execute("INSERT OR REPLACE INTO lieux VALUES (?1, ?2, ?3)", (cle, point.map(|p| p.0), point.map(|p| p.1)))?;
    }
    Ok(transaction.commit()?)
}

// --- Écritures regroupées ---

/// Variante → valeur qui la représente ; None si l'utilisateur a décidé de les garder séparées.
pub fn regroupements(connexion: &Connection, domaine: &str) -> Resultat<Table<String, Option<String>>> {
    Ok(lister(connexion, "SELECT variante, vers FROM regroupements WHERE domaine = ?1 ORDER BY variante", [domaine], |l| Ok((l.get(0)?, l.get(1)?)))?
        .into_iter()
        .collect())
}

/// `retenues` : variante → valeur qui la représente, ou None pour les garder séparées ; `retirees` : décisions oubliées.
pub fn regrouper(connexion: &mut Connection, domaine: &str, retenues: &[(&str, Option<&str>)], retirees: &[&str]) -> Resultat<()> {
    let transaction = ecrire(connexion)?;
    for (variante, vers) in retenues {
        transaction.execute("INSERT OR REPLACE INTO regroupements VALUES (?1, ?2, ?3)", (domaine, variante, vers))?;
    }
    for variante in retirees {
        transaction.execute("DELETE FROM regroupements WHERE domaine = ?1 AND variante = ?2", (domaine, variante))?;
    }
    Ok(transaction.commit()?)
}

// --- Réglages ---

#[derive(Clone, Copy, Serialize)]
pub struct Reglages {
    /// Âge au-delà duquel une personne sans décès connu n'est plus présumée vivante.
    pub seuil_vivant: i64,
    pub fratries: bool,
    pub conjoints: bool,
    /// Carte : en deçà, en kilomètres, la personne est restée sur place.
    pub distance_min: i64,
}

pub fn lire_reglage(connexion: &Connection, cle: &str) -> Resultat<Option<Value>> {
    let texte: Option<String> = connexion.query_row("SELECT valeur FROM reglages WHERE cle = ?1", [cle], |l| l.get(0)).optional()?;
    Ok(texte.map(|t| serde_json::from_str(&t)).transpose()?)
}

pub fn ecrire_reglage(connexion: &Connection, cle: &str, valeur: &impl Serialize) -> Resultat<()> {
    connexion.execute("INSERT OR REPLACE INTO reglages VALUES (?1, ?2)", (cle, json::ecrire_ascii(valeur)?))?;
    Ok(())
}

pub fn reglages(connexion: &Connection) -> Resultat<Reglages> {
    let nombre = |cle, defaut| Ok::<_, Erreur>(lire_reglage(connexion, cle)?.and_then(|v| v.as_i64()).unwrap_or(defaut));
    let choix = |cle, defaut| Ok::<_, Erreur>(lire_reglage(connexion, cle)?.and_then(|v| v.as_bool()).unwrap_or(defaut));
    Ok(Reglages {
        seuil_vivant: nombre("seuil_vivant", 105)?,
        fratries: choix("fratries", false)?,
        conjoints: choix("conjoints", true)?,
        distance_min: nombre("distance_min", 10)?,
    })
}

pub fn modifier_reglages(connexion: &mut Connection, champs: &Map<String, Value>) -> Resultat<Reglages> {
    for (cle, valeur) in champs {
        let entre = |mini, maxi| valeur.as_i64().is_some_and(|v| (mini..=maxi).contains(&v));
        match cle.as_str() {
            "seuil_vivant" if !entre(80, 130) => return refus("Seuil des vivants présumés : de 80 à 130 ans"),
            "distance_min" if !entre(1, 500) => return refus("Distance minimale : de 1 à 500 km"),
            "seuil_vivant" | "distance_min" => {}
            "fratries" | "conjoints" if valeur.is_boolean() => {}
            _ => return refus(format!("Réglage inconnu ou invalide : {cle}")),
        }
    }
    let transaction = ecrire(connexion)?;
    for (cle, valeur) in champs {
        ecrire_reglage(&transaction, cle, valeur)?;
    }
    transaction.commit()?;
    reglages(connexion)
}

/// Personne désignée comme centrale.
fn centrale(connexion: &Connection) -> Resultat<Option<Id>> {
    Ok(lire_reglage(connexion, "centrale")?.and_then(|v| v.as_i64()))
}

/// Fiche (fichier, identifiant) de la personne centrale.
pub fn designation_centrale(connexion: &Connection) -> Resultat<Option<(i64, String)>> {
    Ok(connexion.query_row("SELECT fichier, xref FROM personnes WHERE id = ?1", [centrale(connexion)?], |l| Ok((l.get(0)?, l.get(1)?))).optional()?)
}

pub fn definir_centrale(connexion: &Connection, personne: Id) -> Resultat<()> {
    ecrire_reglage(connexion, "centrale", &personne)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Les choix faits quand chaque fichier avait une couleur sont gardés, sans elle ; un nouveau fichier peut s'ajouter.
    #[test]
    fn base_d_une_version_precedente() {
        let mut base = Connection::open_in_memory().unwrap();
        base.execute_batch(&SCHEMA.replace("branche TEXT NOT NULL,", "branche TEXT NOT NULL, teinte TEXT NOT NULL,")).unwrap();
        base.execute("INSERT INTO fichiers (nom, branche, teinte, ignore) VALUES ('MOREL.ged', 'Les Morel', 'violet', 1)", []).unwrap();
        for _ in 0..2 {
            retirer_teintes(&mut base).unwrap(); // la seconde fois, il n'y a plus rien à faire
            let gardes: Vec<_> = fichiers(&base).unwrap().into_iter().map(|f| (f.id, f.nom, f.branche, f.ignore)).collect();
            assert_eq!(gardes, [(1, "MOREL.ged".to_owned(), "Les Morel".to_owned(), true)]);
        }
        assert_eq!(ajouter_fichier(&base, "VASSEUR.ged", false).unwrap(), 2);
    }
}
