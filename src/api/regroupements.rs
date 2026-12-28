//! Routes des écritures à regrouper : variantes proposées d'un prénom, d'un nom ou d'un métier, et décisions de l'utilisateur.

use std::cmp::Reverse;
use std::sync::Arc;

use rusqlite::Connection;
use serde::Serialize;
use serde_json::Value;

use super::commun::{Application, Demande, Reponse, fait, rendre};
use crate::calculs::libelles::Cle;
use crate::calculs::mesures::Textes;
use crate::calculs::variantes::{self, Domaine, Effectifs, Regroupements};
use crate::calculs::vies::Population;
use crate::erreur::{Erreur, Resultat, introuvable, refus};
use crate::stockage::choix;
use crate::tables::{Table, premier_max};
use crate::texte::{joindre, mots};

fn domaine(nom: &str) -> Resultat<Domaine> {
    Domaine::lire(nom).ok_or_else(|| Erreur::MalFormee("domaine : valeur inconnue".to_owned()))
}

/// Valeurs telles qu'écrites, et nombre de personnes pour chacune.
struct Ecritures {
    population: Population,
    textes: Arc<Textes>,
    effectifs: Effectifs,
}

impl Ecritures {
    fn lire(app: &Application, base: &Connection, choisis: &Connection, domaine: Domaine) -> Resultat<Self> {
        let (population, textes) = app.memoire.textes(base, choisis)?;
        let ecrits = textes.de(domaine);
        let mut effectifs = ecrits.effectifs();
        if domaine == Domaine::Prenoms {
            for (paire, n) in variantes::paires(&ecrits.cles, &effectifs) {
                *effectifs.entry(paire).or_default() += n;
            }
        }
        Ok(Self { population, textes, effectifs })
    }

    /// Prénom → sexe de ceux qui le portent le plus souvent.
    fn sexes(&self) -> Table<Cle, String> {
        let mut comptes: Table<Cle, Table<&str, usize>> = Table::default();
        for (p, siennes) in &self.textes.de(Domaine::Prenoms).cles {
            for c in siennes {
                *comptes.entry(c.clone()).or_default().entry(self.population.personnes[p].sexe.as_str()).or_default() += 1;
            }
        }
        let dominant = |mut n: Table<&str, usize>| {
            n.sort_unstable_keys();
            premier_max(n, |(_, n)| *n).map_or_else(String::new, |(sexe, _)| sexe.to_owned())
        };
        comptes.into_iter().map(|(c, n)| (c, dominant(n))).collect()
    }
}

#[derive(Serialize)]
struct Ecriture {
    cle: String,
    libelle: String,
    n: i64,
}

#[derive(Serialize)]
struct Ligne {
    variante: Ecriture,
    vers: Option<Ecriture>,
    /// None, « reunie » ou « separee ».
    decision: Option<&'static str>,
}

/// Variantes proposées ou déjà décidées, celles qui concernent le plus de personnes d'abord.
pub fn lister(app: &Application, d: &Demande) -> Resultat<Reponse> {
    let domaine = domaine(d.exige("domaine")?)?;
    let (base, choisis) = app.bases()?;
    let ecritures = Ecritures::lire(app, &base, &choisis, domaine)?;
    let regroupements = Regroupements(choix::regroupements(&choisis, domaine.nom())?);
    let sexes = if domaine == Domaine::Prenoms { ecritures.sexes() } else { Table::default() };
    let formes = &ecritures.textes.de(domaine).formes;
    let dite = |cle: &str| {
        let forme = |c: &str| formes.get(c).filter(|f| !f.is_empty()).cloned();
        let par_mots = || joindre(mots(cle).map(|m| formes.get(m).map_or(m, String::as_str)), " ");
        Ecriture { cle: cle.to_owned(), libelle: forme(cle).unwrap_or_else(par_mots), n: ecritures.effectifs.get(cle).copied().unwrap_or(0) }
    };
    let proposees = variantes::proposer(domaine, &ecritures.effectifs, &regroupements, &sexes).into_iter();
    let mut lignes: Vec<Ligne> = proposees.map(|p| Ligne { variante: dite(&p.variante), vers: Some(dite(&p.vers)), decision: None }).collect();
    for (variante, vers) in regroupements.0.iter().filter(|(v, _)| ecritures.effectifs.contains_key(v.as_str())) {
        lignes.push(Ligne {
            variante: dite(variante),
            vers: vers.as_deref().map(dite),
            decision: Some(if vers.is_some() { "reunie" } else { "separee" }),
        });
    }
    lignes.sort_by(|a, b| (Reverse(a.variante.n), &a.variante.cle).cmp(&(Reverse(b.variante.n), &b.variante.cle)));
    rendre(&lignes)
}

/// [{variante, vers}] : `vers` la valeur qui représente la variante, null pour les garder séparées ; sans `vers`, la décision est retirée.
pub fn decider(app: &Application, d: &Demande) -> Resultat<Reponse> {
    let (domaine, decisions) = (domaine(d.champ_texte("domaine")?)?, d.champ_objets("decisions")?);
    let (base, mut choisis) = app.bases()?;
    let connues = Ecritures::lire(app, &base, &choisis, domaine)?.effectifs;
    let mut actuels = Regroupements(choix::regroupements(&choisis, domaine.nom())?);
    let (mut retenues, mut retirees) = (Vec::new(), Vec::new());
    for decision in decisions {
        let (variante, vers) = match (decision.get("variante"), decision.get("vers")) {
            (Some(Value::String(variante)), Some(Value::String(vers))) => (variante.as_str(), Some(vers.as_str())),
            (Some(Value::String(variante)), None | Some(Value::Null)) => (variante.as_str(), None),
            _ => return refus("variante et vers : textes attendus"),
        };
        if !connues.contains_key(variante) && !actuels.0.contains_key(variante) || vers.is_some_and(|v| !connues.contains_key(v)) {
            return introuvable("Écriture inconnue dans la base actuelle");
        }
        actuels.0.insert(variante.to_owned(), vers.map(str::to_owned));
        if vers.is_some_and(|v| actuels.suivre(v) == variante) {
            return refus("Ces deux écritures se renverraient l'une à l'autre");
        }
        if decision.contains_key("vers") {
            retenues.push((variante, vers));
        } else {
            retirees.push(variante);
        }
    }
    choix::regrouper(&mut choisis, domaine.nom(), &retenues, &retirees)?;
    fait()
}
