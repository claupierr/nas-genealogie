//! Routes des lieux à vérifier : liste, recherche d'une position, corrections.

use std::cmp::Reverse;

use serde::Serialize;
use serde_json::Value;

use super::commun::{Application, Demande, Reponse, fait, rendre};
use crate::calculs::deplacements::Type;
use crate::calculs::localisation::{self, Etat, Propositions};
use crate::erreur::{Resultat, introuvable};
use crate::rapprochement::texte::neutraliser;
use crate::stockage::choix::{self, Correction, Point};
use crate::stockage::referentiels;
use crate::tables::{Ensemble, Id, Table};
use crate::texte::joindre;

const TROUVES_MAX: usize = 30;

#[derive(Serialize)]
struct Proposition {
    point: Point,
    motif: String,
}

#[derive(Serialize)]
struct Ligne<'a> {
    cle: &'a str,
    commune: &'a str,
    code: &'a str,
    departement: &'a str,
    pays: &'a str,
    etat: &'static str,
    point: Option<Point>,
    /// Position donnée par le fichier.
    lu: Option<Point>,
    personnes: usize,
    alentours: Option<Point>,
    proposition: Option<Proposition>,
}

/// Communes à vérifier ou déjà corrigées, celles qui concernent le plus de personnes d'abord.
pub fn lister(app: &Application, _: &Demande) -> Resultat<Reponse> {
    let (base, choisis) = app.bases()?;
    let attestes = app.memoire.attestes(&base)?;
    let situations = localisation::situer(&attestes.sites, &choix::lieux(&choisis)?);
    let propositions = Propositions::nouvelles(&attestes.sites, &situations, &referentiels::VILLES, &referentiels::ISO_DE);
    let mut concernees: Table<usize, Ensemble<Id>> = Table::default();
    for (p, siens) in &attestes.faits {
        for site in siens.iter().filter(|f| f.type_ != Type::Enfant).filter_map(|f| f.site).filter(|s| situations[*s].etat != Etat::Fichier) {
            concernees.entry(site).or_default().insert(*p);
        }
    }
    let ligne = |(k, personnes): (usize, Ensemble<Id>)| {
        let (s, situation) = (&attestes.sites[k], &situations[k]);
        let proposition = if situation.etat.a_verifier() { propositions.pour(s) } else { None };
        Ligne {
            cle: &s.cle,
            commune: &s.commune,
            code: &s.code,
            departement: &s.departement,
            pays: &s.pays,
            etat: situation.etat.nom(),
            point: situation.point,
            lu: s.lu,
            personnes: personnes.len(),
            alentours: propositions.alentours(s),
            proposition: proposition.map(|(point, motif)| Proposition { point, motif }),
        }
    };
    let mut lignes: Vec<Ligne> = concernees.into_iter().map(ligne).collect();
    lignes.sort_by_key(|l| (Reverse(l.personnes), l.cle));
    rendre(&lignes)
}

#[derive(Serialize)]
struct Trouve<'a> {
    nom: &'a str,
    precision: String,
    point: Point,
}

/// Communes de l'arbre déjà situées, puis villes du monde, dont le nom commence par ce texte.
pub fn rechercher(app: &Application, d: &Demande) -> Resultat<Reponse> {
    let texte = neutraliser(d.exige("q")?);
    let (base, choisis) = app.bases()?;
    if texte.is_empty() {
        return rendre(&[(); 0]);
    }
    let attestes = app.memoire.attestes(&base)?;
    let situations = localisation::situer(&attestes.sites, &choix::lieux(&choisis)?);
    // exact : ce nom, et non un plus long
    let mut trouves: Vec<(bool, Trouve)> = Vec::new();
    for (s, situation) in attestes.sites.iter().zip(&situations) {
        let neutre = neutraliser(&s.commune);
        if let Some(point) = situation.point.filter(|_| neutre.starts_with(&texte)) {
            let precision = joindre([s.departement.as_str(), &s.pays].into_iter().filter(|m| !m.is_empty()), ", ");
            trouves.push((neutre == texte, Trouve { nom: &s.commune, precision, point }));
        }
    }
    for v in referentiels::VILLES.iter().filter(|v| v.neutre.starts_with(&texte)) {
        let precision = referentiels::PAYS.get(&v.iso).unwrap_or(&v.iso).clone();
        trouves.push((v.neutre == texte, Trouve { nom: &v.nom, precision, point: v.point }));
    }
    trouves.sort_by_key(|(exact, _)| !exact);
    rendre(&trouves.into_iter().take(TROUVES_MAX).map(|(_, t)| t).collect::<Vec<_>>())
}

/// [{cle, point}] : voir stockage/choix. S'applique à toutes les occurrences de la commune, sans rafraîchissement.
pub fn corriger(app: &Application, d: &Demande) -> Resultat<Reponse> {
    let demandees = d.champ_objets("corrections")?;
    let (base, mut choisis) = app.bases()?;
    let attestes = app.memoire.attestes(&base)?;
    let connues: Ensemble<&str> = attestes.sites.iter().map(|s| s.cle.as_str()).collect();
    let mut cles = Vec::new();
    for c in &demandees {
        match c.get("cle").and_then(Value::as_str).filter(|cle| connues.contains(cle)) {
            Some(cle) => cles.push(cle.to_owned()),
            None => return introuvable("Lieu inconnu dans la base actuelle"),
        }
    }
    let points = demandees.iter().map(|c| Correction::lire(c.get("point").unwrap_or(&Value::Null)));
    let corrections = cles.into_iter().zip(points).map(|(cle, point)| Ok((cle, point?))).collect::<Resultat<Vec<_>>>()?;
    choix::corriger_lieux(&mut choisis, &corrections)?;
    fait()
}
