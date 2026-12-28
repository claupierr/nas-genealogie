//! Lectures de l'arbre pour l'affichage : personnes, événements de toute la base, recherche. La fiche complète d'une personne : `fiche`.

use jiff::ZonedDateTime;
use rusqlite::{Connection, OptionalExtension, Row, params_from_iter};
use serde::Serialize;

use crate::erreur::{Resultat, introuvable};
use crate::gedcom::dates::Precision;
use crate::rapprochement::texte::neutraliser;
use crate::tables::{Id, Table};
use crate::texte::{entier, mots};

const RECHERCHE_MAX: usize = 50;
const MOTS_MAX: usize = 8;
const CARTE: &str =
    "p.id, p.ref, p.nom, p.prenoms, p.sexe, p.branche, p.naissance, p.signe_naissance, p.lieu_naissance, p.deces, p.signe_deces, p.deces_connu";

/// Ce que l'application montre d'une personne partout où elle la cite.
#[derive(Clone, Debug, Serialize)]
pub struct Carte {
    #[serde(rename = "ref")]
    pub reference: String,
    pub nom: String,
    pub prenoms: String,
    pub sexe: String,
    pub branche: i64,
    pub naissance: Option<i64>,
    pub signe_naissance: String,
    pub lieu_naissance: String,
    pub deces: Option<i64>,
    pub signe_deces: String,
    /// Présumé : sans décès ni inhumation, et né (ou estimé né) il y a moins d'années que le seuil choisi.
    pub vivant: bool,
    pub deces_connu: bool,
}

pub fn annee_en_cours() -> i64 {
    i64::from(ZonedDateTime::now().year())
}

fn carte(l: &Row, seuil_vivant: i64) -> rusqlite::Result<(Id, Carte)> {
    let (naissance, deces_connu): (Option<i64>, bool) = (l.get(6)?, l.get(11)?);
    let carte = Carte {
        reference: l.get(1)?,
        nom: l.get(2)?,
        prenoms: l.get(3)?,
        sexe: l.get(4)?,
        branche: l.get(5)?,
        naissance,
        signe_naissance: l.get(7)?,
        lieu_naissance: l.get(8)?,
        deces: l.get(9)?,
        signe_deces: l.get(10)?,
        vivant: !deces_connu && naissance.is_some_and(|n| annee_en_cours() - n < seuil_vivant),
        deces_connu,
    };
    Ok((l.get(0)?, carte))
}

/// Personne d'une adresse « fichier-identifiant » ; celle de n'importe laquelle de ses fiches réunies convient.
pub fn trouver(connexion: &Connection, reference: &str) -> Resultat<Id> {
    let trouvee =
        match reference.split_once('-').and_then(|(fichier, xref)| Some((entier(fichier).filter(|f| *f < 1_000_000_000)?, format!("@{xref}@")))) {
            Some(fiche) => connexion.query_row("SELECT personne FROM individus WHERE fichier = ?1 AND xref = ?2", fiche, |l| l.get(0)).optional()?,
            None => None,
        };
    match trouvee {
        Some(p) => Ok(p),
        None => introuvable("Personne inconnue dans la base actuelle"),
    }
}

/// Personne centrale par défaut : celle désignée, sinon un descendant récent du couple de jonction, sinon la première du fichier.
pub fn centrale(connexion: &Connection, designation: Option<(i64, String)>) -> Resultat<Option<String>> {
    let designee = match designation {
        Some(fiche) => connexion
            .query_row("SELECT ref FROM personnes WHERE id = (SELECT personne FROM individus WHERE fichier = ?1 AND xref = ?2)", fiche, |l| l.get(0))
            .optional()?,
        None => None,
    };
    match designee {
        Some(d) => Ok(Some(d)),
        None => Ok(connexion.query_row("SELECT ref FROM personnes ORDER BY branche <> 0, id LIMIT 1", [], |l| l.get(0)).optional()?),
    }
}

pub fn toutes(connexion: &Connection, seuil_vivant: i64) -> Resultat<Table<Id, Carte>> {
    let requete = format!("SELECT {CARTE} FROM personnes p ORDER BY p.id");
    Ok(connexion.prepare(&requete)?.query_map([], |l| carte(l, seuil_vivant))?.collect::<Result<_, _>>()?)
}

pub fn cartes(connexion: &Connection, personnes: &[Id], seuil_vivant: i64) -> Resultat<Table<Id, Carte>> {
    let requete = format!("SELECT {CARTE} FROM personnes p WHERE p.id IN (SELECT value FROM json_each(?1))");
    Ok(connexion.prepare(&requete)?.query_map([serde_json::to_string(personnes)?], |l| carte(l, seuil_vivant))?.collect::<Result<_, _>>()?)
}

#[derive(Clone, Copy, Serialize)]
pub struct Annees {
    premiere: i64,
    debut: i64,
}

/// Pour la frise : première naissance, et début de l'échelle. Celle-ci laisse de côté les quelques personnes les plus anciennes (1 sur 200),
/// qui prendraient à elles seules le quart de la piste.
pub fn annees(connexion: &Connection) -> Resultat<Option<Annees>> {
    let (premiere, nombre): (Option<i64>, i64) =
        connexion.query_row("SELECT min(naissance), count(*) FROM personnes WHERE naissance IS NOT NULL", [], |l| Ok((l.get(0)?, l.get(1)?)))?;
    let Some(premiere) = premiere else { return Ok(None) };
    let debut: i64 = connexion.query_row(
        "SELECT naissance FROM personnes WHERE naissance IS NOT NULL ORDER BY naissance LIMIT 1 OFFSET ?1",
        [nombre / 200],
        |l| l.get(0),
    )?;
    Ok(Some(Annees { premiere, debut: premiere.max(debut.div_euclid(10) * 10) }))
}

// --- Carte et statistiques ---

pub struct Lieu {
    pub id: Id,
    pub commune: String,
    pub code: String,
    pub departement: String,
    pub pays: String,
    pub latitude: Option<f64>,
    pub longitude: Option<f64>,
}

pub fn lieux(connexion: &Connection) -> Resultat<Vec<Lieu>> {
    let lire = |l: &Row| {
        Ok(Lieu {
            id: l.get(0)?,
            commune: l.get(1)?,
            code: l.get(2)?,
            departement: l.get(3)?,
            pays: l.get(4)?,
            latitude: l.get(5)?,
            longitude: l.get(6)?,
        })
    };
    let requete = "SELECT id, commune, code, departement, pays, latitude, longitude FROM lieux ORDER BY id";
    Ok(connexion.prepare(requete)?.query_map([], lire)?.collect::<Result<_, _>>()?)
}

/// À qui un événement arrive.
pub enum Sujet {
    Personne(Id),
    Couple(Id),
}

pub struct Evenement {
    pub sujet: Sujet,
    pub type_: String,
    pub debut: Option<String>,
    pub fin: Option<String>,
    pub precision: Precision,
    pub lieu: Option<Id>,
}

/// Tous les événements, ceux d'une personne puis ceux d'un couple.
pub fn evenements(connexion: &Connection, mut lire: impl FnMut(Evenement)) -> Resultat<()> {
    let sources: [(&str, fn(Id) -> Sujet); 2] = [
        ("i.personne, {} JOIN individus i ON i.id = e.individu", Sujet::Personne),
        ("u.couple, {} JOIN unions u ON u.id = e.union_id", Sujet::Couple),
    ];
    for (source, sujet) in sources {
        let requete = format!("SELECT {} ORDER BY e.id", source.replace("{}", "e.type, e.debut, e.fin, e.precision, e.lieu FROM evenements e"));
        let mut demande = connexion.prepare(&requete)?;
        let mut lignes = demande.query([])?;
        while let Some(l) = lignes.next()? {
            lire(Evenement {
                sujet: sujet(l.get(0)?),
                type_: l.get(1)?,
                debut: l.get(2)?,
                fin: l.get(3)?,
                precision: Precision::lire(l.get_ref(4)?.as_str()?),
                lieu: l.get(5)?,
            });
        }
    }
    Ok(())
}

/// (personne, texte) de chaque métier, dans l'ordre des fichiers.
pub fn metiers(connexion: &Connection) -> Resultat<Vec<(Id, String)>> {
    let requete = "SELECT i.personne, e.valeur FROM evenements e JOIN individus i ON i.id = e.individu WHERE e.type = 'OCCU' ORDER BY e.id";
    Ok(connexion.prepare(requete)?.query_map([], |l| Ok((l.get(0)?, l.get(1)?)))?.collect::<Result<_, _>>()?)
}

// --- Recherche ---

/// Chaque mot est le début d'un prénom, d'un nom ou d'une commune de naissance. D'abord ceux dont les mots sont des noms ou prénoms entiers,
/// puis les plus récents.
pub fn rechercher(connexion: &Connection, texte: &str, seuil_vivant: i64) -> Resultat<Vec<Carte>> {
    let neutre = neutraliser(texte);
    let cherches: Vec<&str> = mots(&neutre).take(MOTS_MAX).collect();
    if cherches.is_empty() {
        return Ok(Vec::new());
    }
    let demande = cherches.iter().map(|m| format!("\"{m}\"*")).collect::<Vec<_>>().join(" AND ");
    let entiers = vec!["((' ' || r.nom || ' ' || r.prenoms || ' ') LIKE ?)"; cherches.len()].join(" + ");
    let requete = format!(
        "SELECT {CARTE} FROM recherche r JOIN personnes p ON p.id = r.rowid WHERE recherche MATCH ? ORDER BY {entiers} DESC, p.naissance DESC, p.id LIMIT {RECHERCHE_MAX}"
    );
    let parametres = std::iter::once(demande).chain(cherches.iter().map(|m| format!("% {m} %")));
    Ok(connexion.prepare(&requete)?.query_map(params_from_iter(parametres), |l| carte(l, seuil_vivant).map(|(_, c)| c))?.collect::<Result<_, _>>()?)
}

#[cfg(test)]
pub mod essais {
    use super::*;

    /// Personne inventée dont seules les années comptent.
    pub fn carte(naissance: Option<i64>, deces: Option<i64>) -> Carte {
        Carte {
            reference: String::new(),
            nom: String::new(),
            prenoms: String::new(),
            sexe: "M".to_owned(),
            branche: 1,
            naissance,
            signe_naissance: String::new(),
            lieu_naissance: String::new(),
            deces,
            signe_deces: String::new(),
            vivant: false,
            deces_connu: deces.is_some(),
        }
    }

    /// Une personne isolée, trois siècles avant les autres, n'étire pas la frise.
    #[test]
    fn debut_de_la_frise() {
        let base = Connection::open_in_memory().unwrap();
        base.execute_batch("CREATE TABLE personnes (naissance INTEGER)").unwrap();
        assert!(annees(&base).unwrap().is_none());
        let mut ajouter = base.prepare("INSERT INTO personnes VALUES (?1)").unwrap();
        for naissance in [Some(1418), None].into_iter().chain((0..1000).map(|k| Some(1587 + k / 5))) {
            ajouter.execute([naissance]).unwrap();
        }
        let trouvees = annees(&base).unwrap().unwrap();
        assert_eq!((trouvees.premiere, trouvees.debut), (1418, 1580));
    }
}
