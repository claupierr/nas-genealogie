"""Base de l'arbre : données des fichiers (individus, événements, unions), puis ce qui en est dérivé (personnes réunies, couples, recherche)."""

import sqlite3
from pathlib import Path

VERSION = 1

# Données telles que lues, rattachées à leur fichier : deux fichiers peuvent donner le même identifiant à deux personnes.
SCHEMA_FICHIERS = """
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
"""
INDEX_FICHIERS = """
CREATE INDEX evenements_individu ON evenements (individu) WHERE individu IS NOT NULL;
CREATE INDEX evenements_union ON evenements (union_id) WHERE union_id IS NOT NULL;
CREATE INDEX enfants_individu ON enfants (individu);
"""

# Dérivé des fichiers et des choix : refait à chaque fusion.
SCHEMA_DERIVE = """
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
"""
INDEX_DERIVE = """
CREATE INDEX IF NOT EXISTS individus_personne ON individus (personne);
CREATE INDEX IF NOT EXISTS unions_couple ON unions (couple);
CREATE INDEX couples_pere ON couples (pere);
CREATE INDEX couples_mere ON couples (mere);
CREATE INDEX filiations_enfant ON filiations (enfant);
"""


def construire(chemin: Path) -> sqlite3.Connection:
    """Base en construction : sans journal ni synchronisation, elle ne sert qu'une fois terminée et contrôlée."""
    connexion = sqlite3.connect(chemin)
    connexion.executescript("PRAGMA journal_mode = OFF; PRAGMA synchronous = OFF; PRAGMA cache_size = -64000;")
    return connexion


def creer(chemin: Path) -> sqlite3.Connection:
    """Base vide, à construire."""
    chemin.unlink(missing_ok=True)
    connexion = construire(chemin)
    connexion.executescript(SCHEMA_FICHIERS)
    ecrire_meta(connexion, "version", VERSION)
    return connexion


def ouvrir(chemin: Path, ecriture: bool = False) -> sqlite3.Connection:
    connexion = sqlite3.connect(f"{chemin.resolve().as_uri()}?mode={'rw' if ecriture else 'ro'}", uri=True, check_same_thread=False)
    connexion.row_factory = sqlite3.Row
    return connexion


def ecrire_meta(connexion, cle: str, valeur) -> None:
    connexion.execute("INSERT OR REPLACE INTO meta VALUES (?, ?)", (cle, str(valeur)))


def lire_meta(connexion, cle: str, defaut: str = "") -> str:
    ligne = connexion.execute("SELECT valeur FROM meta WHERE cle = ?", (cle,)).fetchone()
    return ligne[0] if ligne else defaut
