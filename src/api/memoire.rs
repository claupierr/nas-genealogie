//! Calculs longs gardés en mémoire tant que la base ne change pas : liens de famille, faits de la carte, statistiques.

use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use rusqlite::Connection;

use crate::calculs::consanguinite::Coefficients;
use crate::calculs::deplacements::{self, Faits};
use crate::calculs::libelles::Domaines;
use crate::calculs::localisation::{self, Site};
use crate::calculs::mesures::{self, Textes};
use crate::calculs::statistiques::Statistiques;
use crate::calculs::variantes::{DOMAINES, Regroupements};
use crate::calculs::vies::{self, Population};
use crate::erreur::Resultat;
use crate::stockage::choix::{self, Point};
use crate::stockage::consultation::{self, Annees, annee_en_cours};
use crate::stockage::graphe::Graphe;
use crate::stockage::{arbre, referentiels};
use crate::tables::Table;

/// Distingue une base de toute autre. Lue par la connexion : pendant une bascule, elle peut encore lire l'ancienne base.
type Marque = [Option<String>; 3];

fn marque(base: &Connection) -> Resultat<Marque> {
    Ok([arbre::lire_meta(base, "construction")?, arbre::lire_meta(base, "date")?, arbre::lire_meta(base, "version_choix")?])
}

/// Communes citées, et faits de chaque personne. Les positions n'y sont pas : elles suivent les corrections de l'utilisateur.
pub struct Attestes {
    pub sites: Vec<Site>,
    pub faits: Faits,
}

/// Ce dont dépendent les vivants présumés et les durées de vie, en plus de la base.
#[derive(PartialEq)]
struct Situation {
    seuil_vivant: i64,
    annee: i64,
    /// Valeurs retenues depuis la dernière construction.
    retouche: Option<String>,
}

/// Choix de l'utilisateur dont dépendent les mesures.
#[derive(PartialEq)]
struct ChoixDesMesures {
    regroupements: [Regroupements; DOMAINES.len()],
    lieux: Table<String, Option<Point>>,
}

struct Gens {
    situation: Situation,
    population: Population,
    textes: Option<Arc<Textes>>,
    statistiques: Option<(ChoixDesMesures, Arc<Statistiques>)>,
}

/// Tout ce qui se déduit d'une base.
struct Deduit {
    marque: Marque,
    graphe: Arc<Graphe>,
    coefficients: Option<Arc<Coefficients>>,
    attestes: Option<Arc<Attestes>>,
    gens: Option<Gens>,
}

impl Deduit {
    fn attestes(&mut self, base: &Connection) -> Resultat<Arc<Attestes>> {
        if let Some(connus) = &self.attestes {
            return Ok(connus.clone());
        }
        let (sites, site_de) = localisation::reunir(consultation::lieux(base)?);
        let faits = deplacements::rassembler(base, &site_de, &self.graphe)?;
        Ok(self.attestes.insert(Arc::new(Attestes { sites, faits })).clone())
    }

    /// Personnes et durées de vie, communes à tous les calculs.
    fn gens(&mut self, base: &Connection, choisis: &Connection) -> Resultat<&mut Gens> {
        let situation = Situation {
            seuil_vivant: choix::reglages(choisis)?.seuil_vivant,
            annee: annee_en_cours(),
            retouche: arbre::lire_meta(base, "retouche")?,
        };
        if self.gens.as_ref().is_none_or(|g| g.situation != situation) {
            let personnes = consultation::toutes(base, situation.seuil_vivant)?;
            let vies = vies::situer(&personnes, &self.graphe, situation.annee);
            let population = Population { personnes: Arc::new(personnes), vies: Arc::new(vies) };
            self.gens = Some(Gens { situation, population, textes: None, statistiques: None });
        }
        Ok(self.gens.as_mut().expect("posé à l'instant"))
    }

    /// Refaites aussi quand l'utilisateur regroupe des écritures ou corrige un lieu.
    fn statistiques(&mut self, base: &Connection, choisis: &Connection) -> Resultat<Arc<Statistiques>> {
        let lire = |k: usize| Ok::<_, crate::erreur::Erreur>(Regroupements(choix::regroupements(choisis, DOMAINES[k].nom())?));
        let actuels = ChoixDesMesures { regroupements: [lire(0)?, lire(1)?, lire(2)?], lieux: choix::lieux(choisis)? };
        if let Some((_, connues)) = self.gens(base, choisis)?.statistiques.as_ref().filter(|(faits_avec, _)| *faits_avec == actuels) {
            return Ok(connues.clone());
        }
        let (graphe, attestes) = (self.graphe.clone(), self.attestes(base)?);
        let gens = self.gens(base, choisis)?;
        let textes = gens.textes(base)?;
        let sources = mesures::Sources {
            personnes: &gens.population.personnes,
            graphe: &graphe,
            textes: &textes,
            faits: &attestes.faits,
            sites: &attestes.sites,
            points: &positions(&attestes.sites, &actuels.lieux),
            annee: gens.situation.annee,
        };
        let mesurees = mesures::mesurer(&sources, &actuels.regroupements, &Domaines::nouveaux(&referentiels::DOMAINES));
        let faites = Arc::new(Statistiques::nouvelles(gens.population.clone(), graphe, mesurees));
        gens.statistiques = Some((actuels, faites.clone()));
        Ok(faites)
    }
}

impl Gens {
    fn textes(&mut self, base: &Connection) -> Resultat<Arc<Textes>> {
        if let Some(connus) = &self.textes {
            return Ok(connus.clone());
        }
        let lus = Textes::lire(&self.population.personnes, consultation::metiers(base)?, |cle| referentiels::ISO_DE.contains_key(cle));
        Ok(self.textes.insert(Arc::new(lus)).clone())
    }
}

/// Position retenue de chaque commune.
fn positions(sites: &[Site], corrections: &Table<String, Option<Point>>) -> Vec<Option<Point>> {
    localisation::situer(sites, corrections).into_iter().map(|s| s.point).collect()
}

/// Position retenue de chaque commune, corrections comprises.
pub fn points_de(sites: &[Site], choisis: &Connection) -> Resultat<Vec<Option<Point>>> {
    Ok(positions(sites, &choix::lieux(choisis)?))
}

#[derive(Default)]
pub struct Memoire {
    /// Deux demandes simultanées ne font le calcul qu'une fois.
    deduit: Mutex<Option<Deduit>>,
    annees: Mutex<Option<(Marque, Option<Annees>)>>,
}

impl Memoire {
    fn verrou(&self) -> MutexGuard<'_, Option<Deduit>> {
        self.deduit.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Ce qui se déduit de cette base ; tout est oublié si elle a changé.
    fn avec<R>(&self, base: &Connection, faire: impl FnOnce(&mut Deduit) -> Resultat<R>) -> Resultat<R> {
        let mut garde = self.verrou();
        let marque = marque(base)?;
        if garde.as_ref().is_none_or(|d| d.marque != marque) {
            *garde = None; // l'ancienne mémoire est rendue avant de prendre la nouvelle
            *garde = Some(Deduit { marque, graphe: Arc::new(Graphe::lire(base)?), coefficients: None, attestes: None, gens: None });
        }
        faire(garde.as_mut().expect("posé à l'instant"))
    }

    /// Sans le verrou des calculs : chaque page le demande à l'ouverture, et n'a pas à attendre un calcul long.
    pub fn annees(&self, base: &Connection) -> Resultat<Option<Annees>> {
        let mut connues = self.annees.lock().unwrap_or_else(PoisonError::into_inner);
        let marque = marque(base)?;
        if let Some((_, annees)) = connues.as_ref().filter(|(m, _)| *m == marque) {
            return Ok(*annees);
        }
        let annees = consultation::annees(base)?;
        *connues = Some((marque, annees));
        Ok(annees)
    }

    pub fn graphe(&self, base: &Connection) -> Resultat<Arc<Graphe>> {
        self.avec(base, |d| Ok(d.graphe.clone()))
    }

    /// Consanguinité de toute la base.
    pub fn coefficients(&self, base: &Connection) -> Resultat<Arc<Coefficients>> {
        self.avec(base, |d| Ok(d.coefficients.get_or_insert_with(|| Arc::new(Coefficients::calculer(&d.graphe))).clone()))
    }

    pub fn population(&self, base: &Connection, choisis: &Connection) -> Resultat<Population> {
        self.avec(base, |d| Ok(d.gens(base, choisis)?.population.clone()))
    }

    pub fn attestes(&self, base: &Connection) -> Resultat<Arc<Attestes>> {
        self.avec(base, |d| d.attestes(base))
    }

    /// Personnes, et leurs prénoms, noms et métiers tels qu'écrits.
    pub fn textes(&self, base: &Connection, choisis: &Connection) -> Resultat<(Population, Arc<Textes>)> {
        self.avec(base, |d| {
            let gens = d.gens(base, choisis)?;
            Ok((gens.population.clone(), gens.textes(base)?))
        })
    }

    /// Mesures de toute la base.
    pub fn statistiques(&self, base: &Connection, choisis: &Connection) -> Resultat<Arc<Statistiques>> {
        self.avec(base, |d| d.statistiques(base, choisis))
    }

    /// Mesures qui colorent l'arbre et la constellation : celles déjà faites, même d'avant un regroupement d'écritures ; l'arbre n'attend pas
    /// leur calcul.
    pub fn lignees(&self, base: &Connection, choisis: &Connection) -> Resultat<Arc<Statistiques>> {
        self.avec(base, |d| match &d.gens(base, choisis)?.statistiques {
            Some((_, faites)) => Ok(faites.clone()),
            None => d.statistiques(base, choisis),
        })
    }
}
