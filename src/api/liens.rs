//! Routes qui suivent les liens de famille de proche en proche : parenté, dessin du lien entre deux personnes, parents apparentés.

use rusqlite::Connection;
use serde::Serialize;

use super::commun::{Application, Demande, Lignee, Reponse, rendre};
use crate::calculs::consanguinite::{self, Branches};
use crate::calculs::{liaison, parente};
use crate::erreur::Resultat;
use crate::stockage::choix;
use crate::stockage::consultation::{self, Carte};
use crate::stockage::graphe::Graphe;
use crate::tables::{Id, Table};

fn extremites(base: &Connection, d: &Demande) -> Resultat<(Id, Id)> {
    let (de, a) = (d.exige("de")?, d.exige("a")?);
    Ok((consultation::trouver(base, de)?, consultation::trouver(base, a)?))
}

#[derive(Serialize)]
struct Etape<'a> {
    lien: &'a str,
    personne: &'a Carte,
}

type Cartes = Table<Id, Carte>;

/// Un lien de sang entre deux personnes.
#[derive(Serialize)]
struct Branche<'a> {
    /// Ce que la première est pour la seconde.
    lien: String,
    /// Générations de chacune aux ancêtres communs.
    montees: i64,
    descentes: i64,
    /// Un ancêtre, ou un couple.
    ancetres: Vec<&'a Carte>,
    /// Références, de la première à la seconde.
    chemin: Vec<&'a str>,
}

/// Personnes que citent ces branches.
fn citees(b: &Branches) -> impl Iterator<Item = Id> {
    b.trouvees.iter().flat_map(|b| b.ancetres.iter().copied().chain(b.chemin()))
}

fn presenter<'a>(graphe: &Graphe, b: &Branches, (a, z): (Id, Id), cartes: &'a Cartes) -> Vec<Branche<'a>> {
    let presenter = |b: &consanguinite::Branche| Branche {
        lien: parente::nom_du_lien(graphe, (a, z), b.montees(), b.descentes(), cartes[&a].sexe == "F"),
        montees: b.montees(),
        descentes: b.descentes(),
        ancetres: b.ancetres.iter().map(|p| &cartes[p]).collect(),
        chemin: b.chemin().map(|p| cartes[&p].reference.as_str()).collect(),
    };
    b.trouvees.iter().map(presenter).collect()
}

#[derive(Default, Serialize)]
struct Parente<'a> {
    etapes: Vec<Etape<'a>>,
    chemin: Vec<&'a Carte>,
    /// Lien de sang, quand le chemin le plus court passe par une union.
    sang: Option<String>,
    /// Tous leurs liens de sang, du plus proche au plus lointain ; seulement les premiers s'ils sont très nombreux.
    branches: Vec<Branche<'a>>,
    total: usize,
}

/// Ce que `de` est pour `a` : étapes nommées, chemin complet.
pub fn lire_parente(app: &Application, d: &Demande) -> Resultat<Reponse> {
    let (base, choisis) = app.bases()?;
    let (depart, arrivee) = extremites(&base, d)?;
    let graphe = app.memoire.graphe(&base)?;
    let suite = liaison::chemin(&graphe, depart, arrivee);
    if suite.len() < 2 {
        return rendre(&Parente::default());
    }
    let branches = consanguinite::branches(&graphe, depart, arrivee);
    let concernees: Vec<Id> = suite.iter().copied().chain(citees(&branches)).collect();
    let cartes = consultation::cartes(&base, &concernees, choix::reglages(&choisis)?.seuil_vivant)?;
    let femme = |p: Id| cartes[&p].sexe == "F";
    let etapes = parente::decrire(&graphe, &suite, femme);
    let sang = if etapes.iter().any(|e| e.alliance) { parente::par_le_sang(&graphe, depart, arrivee, femme(depart)) } else { None };
    rendre(&Parente {
        etapes: etapes.iter().map(|e| Etape { lien: &e.lien, personne: &cartes[&e.personne] }).collect(),
        chemin: suite.iter().map(|p| &cartes[p]).collect(),
        sang,
        branches: presenter(&graphe, &branches, (depart, arrivee), &cartes),
        total: branches.total,
    })
}

#[derive(Serialize)]
struct Consanguinite<'a> {
    /// Nul si ses parents n'ont aucun ancêtre commun connu.
    coefficient: Option<f64>,
    /// Avec celle de ses ancêtres, diluée de moitié à chaque génération.
    transmise: Option<f64>,
    pere: Option<&'a Carte>,
    mere: Option<&'a Carte>,
    /// Du père à la mère.
    branches: Vec<Branche<'a>>,
    total: usize,
    /// Ses ancêtres dont les parents sont apparentés, des plus proches aux plus lointains, et leur coefficient.
    ancetres: Vec<(&'a Carte, f64)>,
}

/// Ses parents ont-ils des ancêtres communs, et lesquels.
pub fn lire_consanguinite(app: &Application, d: &Demande) -> Resultat<Reponse> {
    let (base, choisis) = app.bases()?;
    let personne = consultation::trouver(&base, &d.chemin)?;
    let (graphe, coefficients) = (app.memoire.graphe(&base)?, app.memoire.coefficients(&base)?);
    let (pere, mere) = graphe.pere_et_mere(personne).unwrap_or_default();
    let branches = pere.zip(mere).map(|(p, m)| consanguinite::branches(&graphe, p, m)).unwrap_or_default();
    let ancetres: Vec<(Id, f64)> = graphe.seuls(personne, true).into_iter().filter_map(|p| Some((p, coefficients.de(p)?))).collect();
    let concernees: Vec<Id> = [pere, mere].into_iter().flatten().chain(citees(&branches)).chain(ancetres.iter().map(|(p, _)| *p)).collect();
    let cartes = consultation::cartes(&base, &concernees, choix::reglages(&choisis)?.seuil_vivant)?;
    let carte = |p: Id| &cartes[&p];
    rendre(&Consanguinite {
        coefficient: coefficients.de(personne),
        transmise: coefficients.transmise(personne),
        pere: pere.map(carte),
        mere: mere.map(carte),
        branches: pere.zip(mere).map(|parents| presenter(&graphe, &branches, parents, &cartes)).unwrap_or_default(),
        total: branches.total,
        ancetres: ancetres.iter().map(|(p, c)| (carte(*p), *c)).collect(),
    })
}

#[derive(Serialize)]
struct Liaison<'a> {
    #[serde(flatten)]
    lignee: Lignee<'a>,
    /// De `de` à `a`, vide si rien ne les relie.
    chemin: Vec<usize>,
    /// Ce que `a` est pour `de` : [lien, personne].
    etapes: Vec<(String, usize)>,
    /// 1 vers un parent, -1 vers un enfant, 0 vers un conjoint.
    pas: Vec<i8>,
    /// Dans l'ordre de `pas` : ce conjoint l'est par un mariage enregistré.
    maries: Vec<bool>,
    /// [enfant, père, mère]
    parents: Vec<(usize, Option<usize>, Option<usize>)>,
    /// Tous leurs liens de sang : pour chacun, de `de` à l'ancêtre commun, puis de `a` au même ancêtre.
    branches: Vec<[Vec<usize>; 2]>,
    /// Il peut y en avoir davantage que dans `branches`.
    total: usize,
}

/// De quoi suivre le lien dans l'arbre de la première. Une personne est désignée par son rang dans `personnes`.
pub fn lire_liaison(app: &Application, d: &Demande) -> Resultat<Reponse> {
    let (base, choisis) = app.bases()?;
    let (depart, arrivee) = extremites(&base, d)?;
    let graphe = app.memoire.graphe(&base)?;
    let trouve = liaison::relier(&graphe, depart, arrivee);
    let (statistiques, coefficients) = (app.memoire.lignees(&base, &choisis)?, app.memoire.coefficients(&base)?);
    let rang = |p: Id| trouve.personnes.get_index_of(&p);
    let retour: Vec<Id> = trouve.chemin.iter().rev().copied().collect();
    let cartes = consultation::cartes(&base, &retour, choix::reglages(&choisis)?.seuil_vivant)?;
    let etapes = parente::decrire(&graphe, &retour, |p| cartes[&p].sexe == "F");
    rendre(&Liaison {
        lignee: Lignee::de(&trouve.personnes, &statistiques, &coefficients),
        chemin: trouve.chemin.iter().filter_map(|p| rang(*p)).collect(),
        etapes: etapes.into_iter().filter_map(|e| Some((e.lien, rang(e.personne)?))).collect(),
        pas: trouve.pas.iter().map(|p| p.nombre()).collect(),
        maries: trouve.chemin.windows(2).map(|p| graphe.maries(p[0], p[1])).collect(),
        parents: trouve.parents.iter().filter_map(|(p, (pere, mere))| Some((rang(*p)?, pere.and_then(rang), mere.and_then(rang)))).collect(),
        branches: trouve.branches.iter().map(|b| b.lignes.each_ref().map(|l| l.iter().filter_map(|p| rang(*p)).collect())).collect(),
        total: trouve.total,
    })
}
