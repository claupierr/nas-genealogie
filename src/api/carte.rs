//! Routes de la carte des migrations : déplacements et lieux d'un périmètre, personnes d'un lieu, parcours d'une personne.

use rusqlite::Connection;
use serde::Serialize;

use super::commun::{Application, CHAMPS_PERSONNE, Demande, Ligne, Reponse, personne_focus, rendre};
use super::memoire::points_de;
use crate::calculs::deplacements::{self, Faits, Type};
use crate::erreur::{Resultat, introuvable};
use crate::stockage::graphe::Graphe;
use crate::stockage::{choix, consultation};
use crate::tables::{Ensemble, Id, Table};

#[derive(Clone, Copy)]
enum Perimetre {
    Directe,
    Famille,
    Tous,
    Ascendants,
    Descendants,
    Lignee,
}

const PERIMETRES: [(&str, Perimetre); 6] = [
    ("directe", Perimetre::Directe),
    ("famille", Perimetre::Famille),
    ("tous", Perimetre::Tous),
    ("ascendants", Perimetre::Ascendants),
    ("descendants", Perimetre::Descendants),
    ("lignee", Perimetre::Lignee),
];

/// Personnes du périmètre demandé, triées. `autour` : celle dont on montre les ascendants, les descendants, ou les deux.
fn personnes(base: &Connection, choisis: &Connection, d: &Demande, graphe: &Graphe, faits: &Faits) -> Resultat<Vec<Id>> {
    let perimetre = d.parmi("perimetre", &PERIMETRES)?.unwrap_or(Perimetre::Directe);
    let autour = personne_focus(base, choisis, d.texte("autour"))?;
    let lignee = |fratries| Ok::<_, crate::erreur::Erreur>(graphe.lignee(personne_focus(base, choisis, None)?, fratries));
    let mut trouvees: Vec<Id> = match perimetre {
        Perimetre::Tous => faits.keys().copied().collect(),
        Perimetre::Ascendants => graphe.seuls(autour, true).into_iter().collect(),
        Perimetre::Descendants => graphe.seuls(autour, false).into_iter().collect(),
        Perimetre::Lignee => graphe.lignee(autour, false).into_iter().collect(),
        Perimetre::Directe => lignee(false)?.into_iter().collect(),
        Perimetre::Famille => lignee(true)?.into_iter().collect(),
    };
    trouvees.sort_unstable();
    Ok(trouvees)
}

/// Rang de cet élément dans la liste, où il est ajouté s'il n'y est pas.
fn numero<C: std::hash::Hash + Eq>(rangs: &mut Ensemble<C>, element: C) -> usize {
    rangs.insert_full(element).0
}

#[derive(Default, Serialize)]
struct Absents {
    sans_lieu: usize,
    a_verifier: usize,
    sans_date: usize,
}

#[derive(Serialize)]
struct Carte<'a> {
    champs_personne: [&'static str; CHAMPS_PERSONNE.len()],
    personnes: Vec<Ligne<'a>>,
    champs_site: [&'static str; 6],
    sites: Vec<(&'a str, &'a str, &'a str, &'a str, f64, f64)>,
    champs_trajet: [&'static str; 5],
    trajets: Vec<(usize, usize, usize, Option<i64>, &'static str)>,
    champs_compte: [&'static str; 5],
    comptes: Vec<(usize, i64, i64, &'static str, usize)>,
    absents: Absents,
    distance_min: i64,
}

/// Déplacements et faits par commune et par année. Listes compactes : `champs…` donne le sens de chaque position.
pub fn lire_carte(app: &Application, d: &Demande) -> Resultat<Reponse> {
    let (base, choisis) = app.bases()?;
    let (graphe, attestes, population) = (app.memoire.graphe(&base)?, app.memoire.attestes(&base)?, app.memoire.population(&base, &choisis)?);
    let (points, distance_min) = (points_de(&attestes.sites, &choisis)?, choix::reglages(&choisis)?.distance_min);
    let (mut les_sites, mut mobiles): (Ensemble<usize>, Ensemble<Id>) = Default::default();
    let (mut trajets, mut absents) = (Vec::new(), Absents::default());
    let mut comptes: Table<(usize, i64, i64, &str), usize> = Table::default();
    for p in personnes(&base, &choisis, d, &graphe, &attestes.faits)? {
        let Some(siens) = attestes.faits.get(&p) else { continue };
        let branche = population.personnes[&p].branche;
        for f in siens.iter().filter(|f| f.type_ != Type::Enfant) {
            // un enfant est déjà compté par sa propre naissance
            match (f.site, f.site.and_then(|s| points[s]), f.annee) {
                (None, ..) => absents.sans_lieu += 1,
                (Some(_), None, _) => absents.a_verifier += 1,
                (.., None) => absents.sans_date += 1,
                (Some(site), Some(_), Some(annee)) => {
                    let type_ = match f.type_ {
                        Type::Naissance => "naissance",
                        Type::Deces => "deces",
                        _ => "",
                    };
                    *comptes.entry((numero(&mut les_sites, site), annee, branche, type_)).or_default() += 1;
                }
            }
        }
        for (quitte, atteint, f) in deplacements::deplacements(siens, &points, distance_min as f64) {
            trajets.push((numero(&mut mobiles, p), numero(&mut les_sites, quitte), numero(&mut les_sites, atteint), f.annee, f.signe));
        }
    }
    trajets.sort_by_key(|t| (t.3, t.0));
    let site = |k: &usize| {
        let (s, (latitude, longitude)) = (&attestes.sites[*k], points[*k]?);
        Some((s.cle.as_str(), s.commune.as_str(), s.departement.as_str(), s.pays.as_str(), latitude, longitude))
    };
    rendre(&Carte {
        champs_personne: CHAMPS_PERSONNE,
        personnes: mobiles.iter().map(|p| Ligne::de(&population, *p)).collect(),
        champs_site: ["cle", "commune", "departement", "pays", "latitude", "longitude"],
        sites: les_sites.iter().filter_map(site).collect(),
        champs_trajet: ["personne", "de", "a", "annee", "signe"],
        trajets,
        champs_compte: ["site", "annee", "branche", "type", "n"],
        comptes: comptes.into_iter().map(|((site, annee, branche, type_), n)| (site, annee, branche, type_, n)).collect(),
        absents,
        distance_min,
    })
}

#[derive(Serialize)]
struct PersonnesDuLieu<'a> {
    commune: &'a str,
    champs_personne: [&'static str; CHAMPS_PERSONNE.len()],
    personnes: Vec<Ligne<'a>>,
    /// [rang dans `personnes`, type, année, signe]
    faits: Vec<(usize, Type, Option<i64>, &'static str)>,
}

/// Personnes concernées par une commune, un fait par ligne.
pub fn lire_lieu(app: &Application, d: &Demande) -> Resultat<Reponse> {
    let cle = d.exige("cle")?;
    let (base, choisis) = app.bases()?;
    let (graphe, attestes) = (app.memoire.graphe(&base)?, app.memoire.attestes(&base)?);
    let personnes = personnes(&base, &choisis, d, &graphe, &attestes.faits)?;
    let Some(site) = attestes.sites.iter().position(|s| s.cle == cle) else {
        return introuvable("Lieu inconnu dans la base actuelle");
    };
    let (mut rangs, mut faits) = (Ensemble::default(), Vec::new());
    for p in personnes {
        for f in attestes.faits.get(&p).into_iter().flatten().filter(|f| f.site == Some(site) && f.type_ != Type::Enfant) {
            faits.push((numero(&mut rangs, p), f.type_, f.annee, f.signe));
        }
    }
    let population = app.memoire.population(&base, &choisis)?;
    rendre(&PersonnesDuLieu {
        commune: &attestes.sites[site].commune,
        champs_personne: CHAMPS_PERSONNE,
        personnes: rangs.iter().map(|p| Ligne::de(&population, *p)).collect(),
        faits,
    })
}

#[derive(Serialize)]
struct FaitDit {
    #[serde(rename = "type")]
    type_: Type,
    annee: Option<i64>,
    signe: &'static str,
}

#[derive(Serialize)]
struct Etape<'a> {
    cle: &'a str,
    commune: &'a str,
    latitude: f64,
    longitude: f64,
    faits: Vec<FaitDit>,
}

/// Lieux successifs où une personne est attestée ; les faits successifs dans une même commune n'en font qu'un.
pub fn lire_parcours(app: &Application, d: &Demande) -> Resultat<Reponse> {
    let (base, choisis) = app.bases()?;
    let personne = consultation::trouver(&base, &d.chemin)?;
    let attestes = app.memoire.attestes(&base)?;
    let points = points_de(&attestes.sites, &choisis)?;
    let mut etapes: Vec<Etape> = Vec::new();
    for (f, site, (latitude, longitude)) in deplacements::parcours(attestes.faits.get(&personne).map_or(&[], Vec::as_slice), &points) {
        let s = &attestes.sites[site];
        if etapes.last().is_none_or(|e| e.cle != s.cle) {
            etapes.push(Etape { cle: &s.cle, commune: &s.commune, latitude, longitude, faits: Vec::new() });
        }
        if let Some(etape) = etapes.last_mut() {
            etape.faits.push(FaitDit { type_: f.type_, annee: f.annee, signe: f.signe });
        }
    }
    rendre(&etapes)
}
