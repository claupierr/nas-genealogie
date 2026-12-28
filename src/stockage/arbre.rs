//! Base de l'arbre : données des fichiers (individus, événements, unions), puis ce qui en est dérivé (personnes réunies, couples, recherche).

use std::path::Path;

use rusqlite::{Connection, OpenFlags, OptionalExtension};

use super::bascule;
use crate::erreur::Resultat;

const VERSION: i64 = 1;

/// Données telles que lues, rattachées à leur fichier : deux fichiers peuvent donner le même identifiant à deux personnes.
const SCHEMA_FICHIERS: &str = r#"
CREATE TABLE meta (cle TEXT PRIMARY KEY, valeur TEXT NOT NULL) WITHOUT ROWID;
CREATE TABLE fichiers (id INTEGER PRIMARY KEY, nom TEXT NOT NULL, empreinte TEXT NOT NULL, compte_rendu TEXT NOT NULL);
CREATE TABLE lieux (id INTEGER PRIMARY KEY, libelle TEXT NOT NULL UNIQUE, commune TEXT NOT NULL, code TEXT NOT NULL,
    departement TEXT NOT NULL, region TEXT NOT NULL, pays TEXT NOT NULL, subdivision TEXT NOT NULL, latitude REAL, longitude REAL);
CREATE TABLE individus (id INTEGER PRIMARY KEY, fichier INTEGER NOT NULL, xref TEXT NOT NULL, nom TEXT NOT NULL, prenoms TEXT NOT NULL,
    sexe TEXT NOT NULL, filiation TEXT NOT NULL, details TEXT NOT NULL, empreinte TEXT NOT NULL, personne INTEGER,
    UNIQUE (fichier, xref));
CREATE TABLE unions (id INTEGER PRIMARY KEY, fichier INTEGER NOT NULL, xref TEXT NOT NULL, mari INTEGER, femme INTEGER,
    details TEXT NOT NULL, couple INTEGER);
CREATE TABLE enfants (union_id INTEGER NOT NULL, individu INTEGER NOT NULL, rang INTEGER NOT NULL, filiation TEXT NOT NULL,
    PRIMARY KEY (union_id, individu)) WITHOUT ROWID;
CREATE TABLE evenements (id INTEGER PRIMARY KEY, individu INTEGER, union_id INTEGER, type TEXT NOT NULL, valeur TEXT NOT NULL,
    date TEXT NOT NULL, debut TEXT, fin TEXT, precision TEXT NOT NULL, lieu INTEGER, details TEXT NOT NULL);
CREATE TABLE textes (fichier INTEGER NOT NULL, xref TEXT NOT NULL, nature TEXT NOT NULL, contenu TEXT NOT NULL,
    PRIMARY KEY (fichier, xref)) WITHOUT ROWID;
"#;
const INDEX_FICHIERS: &str = "
CREATE INDEX evenements_individu ON evenements (individu) WHERE individu IS NOT NULL;
CREATE INDEX evenements_union ON evenements (union_id) WHERE union_id IS NOT NULL;
CREATE INDEX enfants_individu ON enfants (individu);
";

/// Dérivé des fichiers et des choix : refait à chaque fusion.
const SCHEMA_DERIVE: &str = r#"
DROP TABLE IF EXISTS personnes; DROP TABLE IF EXISTS couples; DROP TABLE IF EXISTS filiations; DROP TABLE IF EXISTS recherche;
DROP TABLE IF EXISTS communs; DROP TABLE IF EXISTS resolutions; DROP TABLE IF EXISTS anomalies;
CREATE TABLE personnes (id INTEGER PRIMARY KEY, ref TEXT NOT NULL UNIQUE, nom TEXT NOT NULL, prenoms TEXT NOT NULL, sexe TEXT NOT NULL,
    branche INTEGER NOT NULL,
    naissance INTEGER, signe_naissance TEXT NOT NULL, lieu_naissance TEXT NOT NULL,
    deces INTEGER, signe_deces TEXT NOT NULL, deces_connu INTEGER NOT NULL);
CREATE TABLE couples (id INTEGER PRIMARY KEY, pere INTEGER, mere INTEGER, annee INTEGER);
CREATE TABLE filiations (couple INTEGER NOT NULL, enfant INTEGER NOT NULL, rang INTEGER NOT NULL, filiation TEXT NOT NULL,
    PRIMARY KEY (couple, enfant)) WITHOUT ROWID;
CREATE VIRTUAL TABLE recherche USING fts5 (nom, prenoms, commune, tokenize = "unicode61 remove_diacritics 0", prefix = '2 3 4');
CREATE TABLE communs (a INTEGER NOT NULL, b INTEGER NOT NULL, score INTEGER NOT NULL, motifs TEXT NOT NULL, PRIMARY KEY (a, b)) WITHOUT ROWID;
CREATE TABLE resolutions (reference INTEGER PRIMARY KEY, individu INTEGER, etat TEXT NOT NULL, candidats TEXT NOT NULL);
CREATE TABLE anomalies (id INTEGER PRIMARY KEY, type TEXT NOT NULL, personne INTEGER NOT NULL, detail TEXT NOT NULL);
"#;
const INDEX_DERIVE: &str = "
CREATE INDEX IF NOT EXISTS individus_personne ON individus (personne);
CREATE INDEX IF NOT EXISTS unions_couple ON unions (couple);
CREATE INDEX couples_pere ON couples (pere);
CREATE INDEX couples_mere ON couples (mere);
CREATE INDEX filiations_enfant ON filiations (enfant);
";

/// Base en construction : sans journal ni synchronisation, elle ne sert qu'une fois terminée et contrôlée.
pub fn construire(chemin: &Path) -> Resultat<Connection> {
    let connexion = Connection::open(chemin)?;
    connexion.execute_batch("PRAGMA journal_mode = OFF; PRAGMA synchronous = OFF; PRAGMA cache_size = -64000;")?;
    Ok(connexion)
}

/// Base vide, à construire.
pub fn creer(chemin: &Path) -> Resultat<Connection> {
    bascule::effacer(chemin)?;
    let connexion = construire(chemin)?;
    connexion.execute_batch(SCHEMA_FICHIERS)?;
    ecrire_meta(&connexion, "version", VERSION)?;
    Ok(connexion)
}

pub fn indexer_fichiers(connexion: &Connection) -> Resultat<()> {
    Ok(connexion.execute_batch(INDEX_FICHIERS)?)
}

/// Tables dérivées, vidées.
pub fn preparer_derive(connexion: &Connection) -> Resultat<()> {
    Ok(connexion.execute_batch(SCHEMA_DERIVE)?)
}

pub fn indexer_derive(connexion: &Connection) -> Resultat<()> {
    Ok(connexion.execute_batch(INDEX_DERIVE)?)
}

/// La base doit exister : elle n'est jamais créée vide.
pub fn ouvrir(chemin: &Path) -> Resultat<Connection> {
    Ok(Connection::open_with_flags(chemin, OpenFlags::SQLITE_OPEN_READ_ONLY)?)
}

pub fn ouvrir_en_ecriture(chemin: &Path) -> Resultat<Connection> {
    Ok(Connection::open_with_flags(chemin, OpenFlags::SQLITE_OPEN_READ_WRITE)?)
}

pub fn ecrire_meta(connexion: &Connection, cle: &str, valeur: impl ToString) -> Resultat<()> {
    connexion.execute("INSERT OR REPLACE INTO meta VALUES (?1, ?2)", (cle, valeur.to_string()))?;
    Ok(())
}

pub fn lire_meta(connexion: &Connection, cle: &str) -> Resultat<Option<String>> {
    Ok(connexion.query_row("SELECT valeur FROM meta WHERE cle = ?1", [cle], |l| l.get(0)).optional()?)
}

/// Marque qui distingue une base, ou un de ses états, de toute autre.
pub fn marque_unique() -> Resultat<String> {
    let mut octets = [0u8; 16];
    getrandom::fill(&mut octets).map_err(|e| crate::erreur::Erreur::Panne(e.to_string()))?;
    Ok(octets.iter().map(|o| format!("{o:02x}")).collect())
}
