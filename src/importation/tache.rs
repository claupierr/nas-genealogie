//! Construction d'une base, dans un processus à part : la mémoire est rendue à la fin, et l'application reste fluide pendant le calcul.
//!
//! Lancé par `moteur` : le plan arrive en JSON sur l'entrée standard, l'avancement et le résultat sortent en JSON, une ligne par message.

use std::path::PathBuf;
use std::{fs, io};

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use super::comparaison::{self, Bilan};
use super::construction;
use crate::calculs::derivation;
use crate::erreur::{Erreur, Resultat, refus};
use crate::stockage::{arbre, choix};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Action {
    /// Base neuve depuis les .ged, comparée à la base en service.
    Construire,
    /// Mêmes fichiers, nouveaux choix.
    Rederiver,
}

#[derive(Serialize, Deserialize)]
pub struct Source {
    pub id: i64,
    pub nom: String,
    pub chemin: PathBuf,
}

#[derive(Serialize, Deserialize)]
pub struct Plan {
    pub action: Action,
    pub nouvelle: PathBuf,
    pub actuelle: PathBuf,
    pub choix: PathBuf,
    #[serde(default)]
    pub date: String,
    #[serde(default)]
    pub fichiers: Vec<Source>,
}

#[derive(Serialize)]
struct Bilans {
    bilan: Vec<Bilan>,
    orphelins: i64,
}

fn dire(message: &Value) {
    println!("{message}");
}

fn avancer(etape: &str, part: Option<f64>) {
    dire(&json!({ "etape": etape, "part": part }));
}

fn construire(plan: &Plan) -> Resultat<Value> {
    let mut connexion = arbre::creer(&plan.nouvelle)?;
    let lecture = connexion.transaction()?;
    for f in &plan.fichiers {
        avancer(&format!("Lecture de {}", f.nom), Some(0.0));
        construction::importer(&lecture, f.id, &f.nom, &fs::read(&f.chemin)?, |etape, part| avancer(etape, Some(part))).map_err(|e| match e {
            Erreur::Refus(m) => Erreur::Refus(format!("{} : {m}", f.nom)),
            autre => autre,
        })?;
    }
    arbre::indexer_fichiers(&lecture)?;
    lecture.commit()?;
    derivation::deriver(&mut connexion, &choix::ouvrir(&plan.choix)?, |etape| avancer(etape, None))?;
    arbre::ecrire_meta(&connexion, "date", &plan.date)?;
    avancer("Contrôle", None);
    if connexion.query_row("PRAGMA quick_check", [], |l| l.get::<_, String>(0))? != "ok" {
        return refus("la base construite est abîmée (disque plein ou défaillant ?)");
    }
    let bilan = if plan.actuelle.exists() { comparaison::comparer(&arbre::ouvrir(&plan.actuelle)?, &connexion)? } else { Vec::new() };
    let orphelins = connexion.query_row("SELECT COUNT(*) FROM resolutions WHERE etat = 'douteuse'", [], |l| l.get(0))?;
    Ok(serde_json::to_value(Bilans { bilan, orphelins })?)
}

fn rederiver(plan: &Plan) -> Resultat<Value> {
    fs::copy(&plan.actuelle, &plan.nouvelle)?;
    derivation::deriver(&mut arbre::construire(&plan.nouvelle)?, &choix::ouvrir(&plan.choix)?, |etape| avancer(etape, None))?;
    Ok(json!({}))
}

/// Sous-commande `construire`. Faux si le calcul a échoué ; la raison est alors le dernier message.
pub fn executer() -> bool {
    let faire = || {
        let plan: Plan = serde_json::from_reader(io::stdin().lock())?;
        match plan.action {
            Action::Construire => construire(&plan),
            Action::Rederiver => rederiver(&plan),
        }
    };
    let fait = faire();
    dire(&match &fait {
        Ok(resultat) => json!({ "resultat": resultat }),
        Err(erreur) => json!({ "erreur": erreur.to_string() }),
    });
    fait.is_ok()
}
