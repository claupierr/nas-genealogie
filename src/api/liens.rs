//! Routes qui suivent les liens de famille de proche en proche : parenté, dessin du lien entre deux personnes.

use rusqlite::Connection;
use serde::Serialize;

use super::commun::{Application, Demande, Lignee, Reponse, rendre};
use crate::calculs::{liaison, parente};
use crate::erreur::Resultat;
use crate::stockage::choix;
use crate::stockage::consultation::{self, Carte};
use crate::tables::Id;

fn extremites(base: &Connection, d: &Demande) -> Resultat<(Id, Id)> {
    let (de, a) = (d.exige("de")?, d.exige("a")?);
    Ok((consultation::trouver(base, de)?, consultation::trouver(base, a)?))
}

#[derive(Serialize)]
struct Etape<'a> {
    lien: &'a str,
    personne: &'a Carte,
}

#[derive(Default, Serialize)]
struct Parente<'a> {
    etapes: Vec<Etape<'a>>,
    chemin: Vec<&'a Carte>,
    /// Lien de sang, quand le chemin le plus court passe par une union.
    sang: Option<String>,
}

/// Ce que `de` est pour `a` : étapes nommées, chemin complet.
pub fn lire_parente(app: &Application, d: &Demande) -> Resultat<Reponse> {
    let (base, choisis) = app.bases()?;
    let (depart, arrivee) = extremites(&base, d)?;
    let graphe = app.memoire.graphe(&base)?;
    let suite = parente::chemin(&graphe, depart, arrivee);
    if suite.len() < 2 {
        return rendre(&Parente::default());
    }
    let cartes = consultation::cartes(&base, &suite, choix::reglages(&choisis)?.seuil_vivant)?;
    let femme = |p: Id| cartes[&p].sexe == "F";
    let etapes = parente::decrire(&graphe, &suite, femme);
    let sang = if etapes.iter().any(|e| e.alliance) { parente::par_le_sang(&graphe, depart, arrivee, femme(depart)) } else { None };
    rendre(&Parente {
        etapes: etapes.iter().map(|e| Etape { lien: &e.lien, personne: &cartes[&e.personne] }).collect(),
        chemin: suite.iter().map(|p| &cartes[p]).collect(),
        sang,
    })
}

#[derive(Serialize)]
struct Liaison<'a> {
    #[serde(flatten)]
    lignee: Lignee<'a>,
    /// De `de` à `a`, vide si rien ne les relie.
    chemin: Vec<usize>,
    /// 1 vers un parent, -1 vers un enfant, 0 vers un conjoint.
    pas: Vec<i8>,
    /// [enfant, père, mère]
    parents: Vec<(usize, Option<usize>, Option<usize>)>,
    /// Ils ont un ancêtre commun.
    sang: bool,
}

/// De quoi dessiner le lien. Une personne est désignée par son rang dans `personnes`.
pub fn lire_liaison(app: &Application, d: &Demande) -> Resultat<Reponse> {
    let (base, choisis) = app.bases()?;
    let (depart, arrivee) = extremites(&base, d)?;
    let trouve = liaison::relier(&*app.memoire.graphe(&base)?, depart, arrivee);
    let statistiques = app.memoire.lignees(&base, &choisis)?;
    let rang = |p: Id| trouve.personnes.get_index_of(&p);
    rendre(&Liaison {
        lignee: Lignee::de(&trouve.personnes, &statistiques),
        chemin: trouve.chemin.iter().filter_map(|p| rang(*p)).collect(),
        pas: trouve.pas.iter().map(|p| p.nombre()).collect(),
        parents: trouve.parents.iter().filter_map(|(p, (pere, mere))| Some((rang(*p)?, pere.and_then(rang), mere.and_then(rang)))).collect(),
        sang: trouve.sang,
    })
}
