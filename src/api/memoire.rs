//! Calculs longs gardés en mémoire tant que la base ne change pas et que l'on s'en sert : liens de famille, faits de la carte, statistiques.

use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};

use rusqlite::Connection;

use crate::allocation;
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

/// Oublie un calcul. À faire avant de le remplacer : l'ancien et le nouveau ne sont pas en mémoire ensemble.
fn oublier<T>(calcul: &mut Option<T>) {
    if calcul.take().is_some() {
        allocation::rendre();
    }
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
    /// Fin de la dernière demande qui s'en est servie.
    servi: Instant,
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
            oublier(&mut self.gens);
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
        oublier(&mut gens.statistiques);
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
        let vivants = mesures::naissances_des_vivants(&gens.population.personnes, &attestes.faits);
        let faites = Arc::new(Statistiques::nouvelles(gens.population.clone(), graphe, mesurees, vivants));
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
            oublier(&mut garde);
            let graphe = Arc::new(Graphe::lire(base)?);
            *garde = Some(Deduit { marque, graphe, coefficients: None, attestes: None, gens: None, servi: Instant::now() });
        }
        let deduit = garde.as_mut().expect("posé à l'instant");
        let rendu = faire(deduit);
        deduit.servi = Instant::now();
        rendu
    }

    /// Oublie tout si rien n'a servi depuis ce délai ; la prochaine demande refera les calculs dont elle a besoin.
    pub fn oublier_apres(&self, delai: Duration) {
        let mut garde = self.verrou();
        if garde.as_ref().is_some_and(|d| d.servi.elapsed() >= delai) {
            oublier(&mut garde);
        }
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn oubliee_seulement_quand_elle_ne_sert_plus() {
        let base = Connection::open_in_memory().unwrap();
        base.execute_batch(
            "CREATE TABLE meta (cle TEXT, valeur TEXT);
             CREATE TABLE couples (id INTEGER, pere INTEGER, mere INTEGER, annee INTEGER);
             CREATE TABLE filiations (couple INTEGER, enfant INTEGER, rang INTEGER);
             CREATE TABLE unions (id INTEGER, couple INTEGER);
             CREATE TABLE evenements (union_id INTEGER, type TEXT);
             INSERT INTO couples VALUES (1, 2, 3, 1800);
             INSERT INTO filiations VALUES (1, 4, 0);",
        )
        .unwrap();
        let memoire = Memoire::default();
        memoire.oublier_apres(Duration::ZERO); // rien encore : sans effet
        let premier = memoire.graphe(&base).unwrap();
        memoire.oublier_apres(Duration::from_secs(3600));
        assert!(Arc::ptr_eq(&premier, &memoire.graphe(&base).unwrap()));
        memoire.oublier_apres(Duration::ZERO);
        let refait = memoire.graphe(&base).unwrap();
        assert!(!Arc::ptr_eq(&premier, &refait));
        // une demande en cours garde les siens jusqu'au bout
        assert_eq!([&premier, &refait].map(|g| g.enfants(2).collect::<Vec<_>>()), [[4], [4]]);
    }
}
