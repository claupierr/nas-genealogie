//! Routes de la gestion des données : état, fichiers et branches, rafraîchissement, compte rendu, réglages.

use rusqlite::{Connection, Row};
use serde::Serialize;
use serde_json::{Map, Value, json};

use super::commun::{Application, Demande, Reponse, fait, rendre};
use crate::erreur::{Erreur, Resultat, dire_disque};
use crate::importation::moteur::{Decisions, Releve};
use crate::stockage::consultation::{self, Annees};
use crate::stockage::{arbre, choix, session};
use crate::tables::Id;

fn source_illisible(erreur: Erreur) -> Erreur {
    match erreur {
        Erreur::Disque(e) => Erreur::Refus(format!("Dossier source illisible : {}", dire_disque(&e))),
        autre => autre,
    }
}

/// La personne de la session, sauf si la base en service ne la connaît plus.
fn encore_connue(base: &Connection, session: &Map<String, Value>) -> Resultat<Value> {
    let Some(Value::String(reference)) = session.get("personne") else { return Ok(Value::Null) };
    match consultation::trouver(base, reference) {
        Ok(_) => Ok(Value::from(reference.as_str())),
        Err(Erreur::Introuvable(_)) => Ok(Value::Null),
        Err(e) => Err(e),
    }
}

#[derive(Serialize)]
struct Branche {
    id: i64,
    nom: String,
}

#[derive(Serialize)]
struct Etat {
    base: bool,
    tache: crate::importation::moteur::Etat,
    reglages: choix::Reglages,
    session: Map<String, Value>,
    a_appliquer: bool,
    branches: Vec<Branche>,
    #[serde(skip_serializing_if = "Option::is_none")]
    source_modifiee: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    source_erreur: Option<String>,
    #[serde(flatten)]
    en_service: Option<EnService>,
}

#[derive(Serialize)]
struct EnService {
    date: Option<String>,
    centrale: Option<String>,
    annees: Option<Annees>,
    jonction: bool,
}

/// Couple qui réunit deux familles, s'il y en a un.
fn jonction(base: &Connection) -> Resultat<Option<(Id, Id)>> {
    Ok(arbre::lire_meta(base, "jonction")?.map_or(Ok(None), |j| serde_json::from_str(&j))?)
}

/// Ce dont chaque page a besoin à l'ouverture.
pub fn lire_etat(app: &Application, _: &Demande) -> Resultat<Reponse> {
    let choisis = app.choix()?;
    let (source_modifiee, source_erreur) = match app.moteur.comparer_dossier(&choisis).map_err(source_illisible) {
        Ok(releve) => (Some(releve.change), None),
        Err(Erreur::Refus(raison)) => (None, Some(raison)),
        Err(e) => return Err(e),
    };
    let mut etat = Etat {
        base: app.emplacements.base.exists(),
        tache: app.moteur.etat(),
        reglages: choix::reglages(&choisis)?,
        session: session::lire(&choisis)?,
        a_appliquer: false,
        branches: choix::fichiers(&choisis)?.into_iter().filter(|f| !f.ignore).map(|f| Branche { id: f.id, nom: f.branche }).collect(),
        source_modifiee,
        source_erreur,
        en_service: None,
    };
    if etat.base {
        let base = app.base()?;
        etat.session.insert("personne".to_owned(), encore_connue(&base, &etat.session)?);
        etat.a_appliquer = arbre::lire_meta(&base, "version_choix")?.and_then(|v| v.parse().ok()).unwrap_or(0) != choix::version(&choisis)?;
        etat.en_service = Some(EnService {
            date: arbre::lire_meta(&base, "date")?,
            centrale: consultation::centrale(&base, choix::designation_centrale(&choisis)?)?,
            annees: app.memoire.annees(&base)?,
            jonction: jonction(&base)?.is_some(),
        });
    }
    rendre(&etat)
}

#[derive(Serialize)]
struct Nommee {
    #[serde(rename = "ref")]
    reference: String,
    nom: String,
    prenoms: String,
}

#[derive(Serialize)]
struct Anomalie {
    #[serde(rename = "type")]
    type_: String,
    detail: String,
    #[serde(flatten)]
    personne: Nommee,
}

#[derive(Serialize)]
struct FichierLu {
    id: i64,
    nom: String,
    #[serde(flatten)]
    compte_rendu: Map<String, Value>,
}

#[derive(Serialize)]
struct CompteRendu {
    date: Option<String>,
    /// On peut revenir à la base d'avant.
    precedente: bool,
    personnes: i64,
    fichiers: Vec<FichierLu>,
    jonction: Option<[Nommee; 2]>,
    anomalies: Vec<Anomalie>,
}

/// Compte rendu de la base en service.
pub fn lire_donnees(app: &Application, _: &Demande) -> Resultat<Reponse> {
    let base = app.base()?;
    let nommee = |l: &Row, k: usize| Ok::<_, rusqlite::Error>(Nommee { reference: l.get(k)?, nom: l.get(k + 1)?, prenoms: l.get(k + 2)? });
    let personne = |p: Id| base.query_row("SELECT ref, nom, prenoms FROM personnes WHERE id = ?1", [p], |l| nommee(l, 0));
    let mut fichiers = Vec::new();
    let mut demande = base.prepare("SELECT id, nom, compte_rendu FROM fichiers ORDER BY id")?;
    let mut lignes = demande.query([])?;
    while let Some(l) = lignes.next()? {
        fichiers.push(FichierLu { id: l.get(0)?, nom: l.get(1)?, compte_rendu: serde_json::from_str(l.get_ref(2)?.as_str()?)? });
    }
    let requete = "SELECT type, detail, ref, nom, prenoms FROM anomalies JOIN personnes ON personnes.id = personne ORDER BY type, anomalies.id";
    rendre(&CompteRendu {
        date: arbre::lire_meta(&base, "date")?,
        precedente: app.emplacements.base_precedente.exists(),
        personnes: base.query_row("SELECT COUNT(*) FROM personnes", [], |l| l.get(0))?,
        fichiers,
        jonction: jonction(&base)?.map(|(pere, mere)| Ok::<_, Erreur>([personne(pere)?, personne(mere)?])).transpose()?,
        anomalies: base
            .prepare(requete)?
            .query_map([], |l| Ok(Anomalie { type_: l.get(0)?, detail: l.get(1)?, personne: nommee(l, 2)? }))?
            .collect::<Result<_, _>>()?,
    })
}

#[derive(Serialize)]
struct Dossier {
    dossier: String,
    #[serde(flatten)]
    releve: Releve,
}

pub fn lister_fichiers(app: &Application, _: &Demande) -> Resultat<Reponse> {
    let releve = app.moteur.comparer_dossier(&app.choix()?).map_err(source_illisible)?;
    rendre(&Dossier { dossier: app.emplacements.source.display().to_string(), releve })
}

pub fn modifier_fichier(app: &Application, d: &Demande) -> Resultat<Reponse> {
    choix::modifier_fichier(&mut app.choix()?, d.numero()?, d.objet()?)?;
    fait()
}

pub fn rafraichir(app: &Application, d: &Demande) -> Resultat<Reponse> {
    let decisions = if matches!(d.corps, None | Some(Value::Null)) { Decisions::default() } else { Decisions::lire(d.objet()?)? };
    rendre(&app.moteur.rafraichir(&decisions).map_err(source_illisible)?)
}

pub fn confirmer(app: &Application, d: &Demande) -> Resultat<Reponse> {
    app.moteur.confirmer(d.champ_oui("accepter")?)?;
    fait()
}

pub fn revenir(app: &Application, _: &Demande) -> Resultat<Reponse> {
    app.moteur.revenir()?;
    fait()
}

pub fn modifier_reglages(app: &Application, d: &Demande) -> Resultat<Reponse> {
    rendre(&choix::modifier_reglages(&mut app.choix()?, d.objet()?)?)
}

pub fn modifier_session(app: &Application, d: &Demande) -> Resultat<Reponse> {
    rendre(&json!(session::modifier(&mut app.choix()?, d.objet()?.clone())?))
}
