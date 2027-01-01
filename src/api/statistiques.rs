//! Routes des statistiques : nombres par mesure, toutes les valeurs d'une mesure, personnes que compte un nombre.

use std::cmp::Reverse;
use std::sync::Arc;

use rusqlite::Connection;
use serde::Serialize;
use serde_json::{Map, Value};

use super::commun::{Application, CHAMPS_PERSONNE, Demande, Ligne, Reponse, SENS, personne_focus, rendre};
use crate::calculs::libelles::Cle;
use crate::calculs::mesures::COUPLES;
use crate::calculs::statistiques::{self as calcul, Chiffres, Critere, Effectif, Filtre, Libelle, Sens, Statistiques, par_anciennete};
use crate::calculs::variantes::{Domaine, Regroupements};
use crate::erreur::{Erreur, Resultat, introuvable};
use crate::rapprochement::texte::neutraliser;
use crate::stockage::choix;
use crate::tables::{Id, Table};

/// Lignes envoyées à la fois.
const PAGE: usize = 100;
/// Communes associées à un nom.
const COMMUNES: usize = 8;
const COMMUNE_DE_NAISSANCE: &str = "communes_naissance";

fn domaine_de(mesure: &str) -> Option<Domaine> {
    match mesure {
        "prenoms" | "prenoms_tous" | "transmis" | "transmis_tous" => Some(Domaine::Prenoms),
        "noms" => Some(Domaine::Noms),
        "metiers" | "metiers_repris" => Some(Domaine::Metiers),
        _ => None,
    }
}

/// `focus` : personne dont on compte les ascendants, les descendants, ou toute la lignée.
fn filtre(base: &Connection, choisis: &Connection, d: &Demande) -> Resultat<Filtre> {
    let sens = d.parmi("sens", &SENS)?.unwrap_or(Sens::Ascendants);
    Ok(Filtre {
        sens,
        de: d.entier("de")?,
        a: d.entier("a")?,
        sexe: d.parmi("sexe", &[("F", "F"), ("M", "M")])?,
        branche: d.entier("branche")?,
        focus: if sens == Sens::Base { 0 } else { personne_focus(base, choisis, d.texte("focus"))? },
    })
}

fn connue<'d>(statistiques: &Statistiques, mesure: &'d str) -> Resultat<&'d str> {
    if statistiques.mesures.contains_key(mesure) { Ok(mesure) } else { introuvable(format!("Statistique inconnue : {mesure}")) }
}

#[derive(Serialize)]
struct Nombres<'a> {
    focus: Map<String, Value>,
    /// Retenues en tout.
    personnes: usize,
    /// Avec la lignée entière.
    #[serde(skip_serializing_if = "Option::is_none")]
    ascendants: Option<Effectif>,
    #[serde(skip_serializing_if = "Option::is_none")]
    descendants: Option<Effectif>,
    mesures: Table<&'a str, Arc<Chiffres>>,
}

/// Nombres de chaque mesure demandée, et la personne dont c'est la lignée.
pub fn lire(app: &Application, d: &Demande) -> Resultat<Reponse> {
    let (base, choisis) = app.bases()?;
    let filtre = filtre(&base, &choisis, d)?;
    if d.texte("mesure").is_none() {
        return Err(Erreur::MalFormee("mesure : manquante".to_owned()));
    }
    let s = app.memoire.statistiques(&base, &choisis)?;
    let valeurs = serde_json::to_value(Ligne::de(&s.population, personne_focus(&base, &choisis, d.texte("focus"))?))?;
    let effectif = |sens| (filtre.sens == Sens::Lignee).then(|| s.effectif(&filtre, sens));
    rendre(&Nombres {
        focus: CHAMPS_PERSONNE.map(str::to_owned).into_iter().zip(valeurs.as_array().into_iter().flatten().cloned()).collect(),
        personnes: s.retenues(&filtre, false).len(),
        ascendants: effectif(Sens::Ascendants),
        descendants: effectif(Sens::Descendants),
        mesures: d.liste("mesure").map(|nom| Ok((nom, s.chiffres(connue(&s, nom)?, &filtre)))).collect::<Resultat<_>>()?,
    })
}

#[derive(Clone, Copy, PartialEq)]
enum Tri {
    Nombre,
    Anciennete,
}

#[derive(Serialize)]
struct Valeurs {
    total: usize,
    lignes: Vec<calcul::Ligne>,
}

/// Valeurs d'une mesure, par pages. `q` : début d'un mot de la valeur. `tri=anciennete` : noms dans l'ordre de leur première apparition.
pub fn lire_valeurs(app: &Application, d: &Demande) -> Resultat<Reponse> {
    let (mesure, debut) = (d.exige("mesure")?, d.debut()?);
    let tri = d.parmi("tri", &[("nombre", Tri::Nombre), ("anciennete", Tri::Anciennete)])?.unwrap_or(Tri::Nombre);
    let (base, choisis) = app.bases()?;
    let filtre = filtre(&base, &choisis, d)?;
    let s = app.memoire.statistiques(&base, &choisis)?;
    let (mut lignes, cherche) = (s.valeurs(connue(&s, mesure)?, &filtre), neutraliser(d.texte("q").unwrap_or_default()));
    if !cherche.is_empty() {
        let debut_de_mot = format!(" {cherche}");
        lignes.retain(|l| format!(" {}", neutraliser(&l.valeur.libelle)).contains(&debut_de_mot));
    }
    if tri == Tri::Anciennete && mesure == Domaine::Noms.nom() {
        lignes = par_anciennete(lignes);
    }
    rendre(&Valeurs { total: lignes.len(), lignes: lignes.into_iter().skip(debut).take(PAGE).collect() })
}

#[derive(Serialize)]
struct Commune {
    #[serde(flatten)]
    valeur: Libelle,
    n: usize,
}

#[derive(Serialize)]
struct Liste<'a> {
    total: usize,
    champs_personne: [&'static str; CHAMPS_PERSONNE.len()],
    /// Une personne, ou les deux d'un couple.
    lignes: Vec<Vec<Ligne<'a>>>,
    #[serde(flatten)]
    details: Option<Details>,
}

/// Avec la première page seulement.
#[derive(Serialize)]
struct Details {
    /// (période, éléments)
    evolution: Vec<(i64, usize)>,
    #[serde(flatten)]
    valeur: Option<Libelle>,
    /// Écritures réunies sous cette valeur.
    #[serde(skip_serializing_if = "Option::is_none")]
    variantes: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    commune: Option<String>,
    /// Où un nom est le plus porté.
    #[serde(skip_serializing_if = "Option::is_none")]
    communes: Option<Vec<Commune>>,
}

/// Personnes (ou couples) que compte un nombre, par pages ; avec la première, leur évolution, et pour un nom ses communes.
pub fn lister(app: &Application, d: &Demande) -> Resultat<Reponse> {
    let (mesure, debut) = (d.exige("mesure")?, d.debut()?);
    let critere = Critere { cle: d.texte("cle"), tranche: d.entier("tranche")?, commune: d.texte("commune"), base: d.oui("ensemble")? };
    let (base, choisis) = app.bases()?;
    let filtre = filtre(&base, &choisis, d)?;
    let s = app.memoire.statistiques(&base, &choisis)?;
    let trouves = s.lister(connue(&s, mesure)?, &filtre, &critere);
    let ligne = |(e, p): &(Id, Id)| {
        let personnes: Vec<Id> = if mesure == COUPLES { s.graphe.couples[e].parents().collect() } else { vec![*p] };
        personnes.into_iter().map(|p| Ligne::de(&s.population, p)).collect()
    };
    rendre(&Liste {
        total: trouves.len(),
        champs_personne: CHAMPS_PERSONNE,
        lignes: trouves.iter().skip(debut).take(PAGE).map(ligne).collect(),
        details: if debut == 0 { Some(detailler(&s, mesure, &filtre, &critere, &trouves, &choisis)?) } else { None },
    })
}

fn detailler(s: &Statistiques, mesure: &str, filtre: &Filtre, critere: &Critere, trouves: &[(Id, Id)], choisis: &Connection) -> Resultat<Details> {
    let toutes_periodes = critere.tranche.map(|_| s.lister(mesure, filtre, &Critere { tranche: None, ..*critere }));
    let tranches = s.tranches(mesure);
    let mut evolution = compter(toutes_periodes.as_deref().unwrap_or(trouves).iter().filter_map(|(e, _)| tranches.get(e).copied()));
    evolution.sort_unstable();
    let variantes = match critere.cle.zip(domaine_de(mesure)) {
        Some((cle, domaine)) => {
            let regroupements = Regroupements(choix::regroupements(choisis, domaine.nom())?);
            let reunies = regroupements.0.keys().filter(|v| *v != cle && regroupements.suivre(v) == cle);
            Some(reunies.map(|v| s.libelle(mesure, v).libelle).collect())
        }
        None => None,
    };
    let communes = critere.cle.filter(|_| mesure == Domaine::Noms.nom()).map(|_| {
        let lieux = &s.mesures[COMMUNE_DE_NAISSANCE].valeurs;
        let mut comptees: Vec<(&Cle, usize)> = compter(trouves.iter().filter_map(|(_, p)| lieux.get(p)?.first()));
        comptees.sort_unstable_by_key(|(c, n)| (Reverse(*n), *c));
        comptees.into_iter().take(COMMUNES).map(|(c, n)| Commune { valeur: s.libelle(COMMUNE_DE_NAISSANCE, c), n }).collect()
    });
    Ok(Details {
        evolution,
        valeur: critere.cle.map(|cle| s.libelle(mesure, cle)),
        variantes,
        commune: critere.commune.map(|c| s.libelle(COMMUNE_DE_NAISSANCE, c).libelle),
        communes,
    })
}

fn compter<C: std::hash::Hash + Eq>(elements: impl Iterator<Item = C>) -> Vec<(C, usize)> {
    let mut comptes: Table<C, usize> = Table::default();
    for e in elements {
        *comptes.entry(e).or_default() += 1;
    }
    comptes.into_iter().collect()
}
