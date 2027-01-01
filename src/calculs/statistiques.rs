//! Statistiques d'une lignée : compter et lister partent des mêmes éléments, si bien qu'un nombre affiché est toujours la longueur de la liste
//! qu'il ouvre. Ce qui est compté : `mesures`.

use std::cmp::Reverse;
use std::sync::{Arc, Mutex, PoisonError};

use serde::Serialize;

use super::evolutions::{self, Point};
use super::libelles::Cle;
use super::mesures::{COUPLES, MORTALITE, Mesure, Mesures};
use super::variantes::Domaine;
use super::vies::{Population, situee};
use crate::stockage::consultation::Carte;
use crate::stockage::graphe::Graphe;
use crate::tables::{Ensemble, Id, Table};

const ANS_PAR_TRANCHE: i64 = 50;
/// Par mesure ; la suite se demande.
const LIGNES: usize = 50;
/// Mesures filtrées gardées en mémoire.
const CHIFFRES_GARDES: usize = 500;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Sens {
    Ascendants,
    Descendants,
    /// Les uns et les autres, et la personne.
    Lignee,
    /// Tout le monde.
    Base,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub struct Filtre {
    /// 0 pour toute la base : les nombres gardés servent alors quelle que soit la personne choisie.
    pub focus: Id,
    pub sens: Sens,
    pub de: Option<i64>,
    pub a: Option<i64>,
    /// « F » ou « M ».
    pub sexe: Option<&'static str>,
    /// Fichier d'où vient la personne, 0 pour la descendance commune (calculs/branches).
    pub branche: Option<i64>,
}

/// Frères et sœurs des ascendants de la personne, sans elle.
fn fratries_des_ascendants(graphe: &Graphe, focus: Id) -> Ensemble<Id> {
    let mut fratries = graphe.freres_et_soeurs(&graphe.seuls(focus, true));
    fratries.shift_remove(&focus);
    fratries
}

/// Les personnes que compte un sens, dans les filtres ; `fratries` : les frères et sœurs des ascendants, à leur place. Mêmes règles que
/// page/src/donnees/filtres.ts : la période est celle où la personne a vécu.
fn retenir(population: &Population, graphe: &Graphe, f: &Filtre, fratries: bool) -> Ensemble<Id> {
    let mut lignee: Ensemble<Id> = match f.sens {
        Sens::Base => population.personnes.keys().copied().collect(),
        Sens::Descendants => graphe.seuls(f.focus, false),
        Sens::Ascendants if fratries => fratries_des_ascendants(graphe, f.focus),
        Sens::Ascendants => graphe.seuls(f.focus, true),
        Sens::Lignee if fratries => fratries_des_ascendants(graphe, f.focus).into_iter().chain(graphe.seuls(f.focus, false)).collect(),
        Sens::Lignee => graphe.lignee(f.focus, false),
    };
    lignee.retain(|p| {
        let periode = || population.vies.get(p).is_some_and(|v| f.a.is_none_or(|a| v.debut <= a) && f.de.is_none_or(|de| v.fin >= de));
        let personne = &population.personnes[p];
        f.sexe.is_none_or(|s| personne.sexe == s) && f.branche.is_none_or(|b| personne.branche == b) && (f.de.is_none() && f.a.is_none() || periode())
    });
    lignee
}

/// Ce qu'ouvre un nombre : une valeur, une période, et pour un nom une commune de naissance. Sans rien : tous les éléments renseignés.
#[derive(Clone, Copy, Default)]
pub struct Critere<'c> {
    pub cle: Option<&'c str>,
    pub tranche: Option<i64>,
    pub commune: Option<&'c str>,
    /// Tous les éléments concernés, renseignés ou non.
    pub base: bool,
}

#[derive(Clone, Serialize)]
pub struct Libelle {
    pub cle: Cle,
    pub libelle: String,
    pub precision: String,
}

#[derive(Clone, Serialize)]
pub struct Ligne {
    #[serde(flatten)]
    pub valeur: Libelle,
    pub n: usize,
    /// Pour un nom : année et signe de sa première apparition.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub depuis: Option<Option<(i64, String)>>,
}

/// Noms dans l'ordre de leur première apparition ; ceux qui n'ont aucune date à la fin.
pub fn par_anciennete(mut lignes: Vec<Ligne>) -> Vec<Ligne> {
    lignes.sort_by_cached_key(|l| l.depuis.clone().flatten().unwrap_or((9999, String::new())));
    lignes
}

#[derive(Serialize)]
struct Periode {
    tranche: i64,
    #[serde(flatten)]
    valeur: Libelle,
    n: usize,
}

#[derive(Serialize)]
struct Section {
    sexe: Option<&'static str>,
    lignes: Vec<Ligne>,
    #[serde(skip_serializing_if = "Option::is_none")]
    anciennete: Option<Vec<Ligne>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    periodes: Option<Vec<Periode>>,
}

#[derive(Serialize)]
pub struct Chiffres {
    connus: usize,
    base: usize,
    differents: usize,
    sections: Vec<Section>,
    #[serde(skip_serializing_if = "Option::is_none")]
    moities: Option<Table<&'static str, i64>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    evolution: Option<Vec<Point>>,
}

/// Chacun compté une fois, même atteint par plusieurs branches.
#[derive(Debug, PartialEq, Eq, Serialize)]
pub struct Effectif {
    total: usize,
    /// Dans les filtres.
    retenus: usize,
}

/// Élément, et la personne qui le représente.
type Element = (Id, Id);

/// Élément → première année de sa période.
type Tranches = Table<Id, i64>;

fn periode(annee: i64) -> i64 {
    annee.div_euclid(ANS_PAR_TRANCHE) * ANS_PAR_TRANCHE
}

pub struct Statistiques {
    pub population: Population,
    pub graphe: Arc<Graphe>,
    pub mesures: Mesures,
    nes: Tranches,
    morts: Tranches,
    /// Des mesures qui ont leur propre année.
    propres: Table<&'static str, Tranches>,
    chiffres: Mutex<Table<(&'static str, Filtre), Arc<Chiffres>>>,
    /// Celles du dernier filtre : une page demande ses mesures une à une.
    retenues: Mutex<Table<(Filtre, bool), Arc<Ensemble<Id>>>>,
}

impl Statistiques {
    pub fn nouvelles(population: Population, graphe: Arc<Graphe>, mesures: Mesures) -> Self {
        let tranches = |lire: fn(&Carte) -> (Option<i64>, &str)| -> Tranches {
            population
                .personnes
                .iter()
                .map(|(p, d)| (*p, lire(d)))
                .filter(|(_, (_, signe))| situee(signe))
                .filter_map(|(p, (annee, _))| Some((p, periode(annee?))))
                .collect()
        };
        Self {
            nes: tranches(|d| (d.naissance, &d.signe_naissance)),
            morts: tranches(|d| (d.deces, &d.signe_deces)),
            propres: mesures
                .iter()
                .filter_map(|(nom, m)| Some((*nom, m.annees.as_ref()?.iter().map(|(e, a)| (*e, periode(*a))).collect())))
                .collect(),
            population,
            graphe,
            mesures,
            chiffres: Mutex::default(),
            retenues: Mutex::default(),
        }
    }

    /// Nom de la mesure tel que la table le garde, et la mesure.
    fn mesure(&self, nom: &str) -> (&'static str, &Mesure) {
        let (nom, mesure) = self.mesures.get_key_value(nom).expect("mesure connue, vérifiée par la route");
        (nom, mesure)
    }

    pub fn retenues(&self, filtre: &Filtre, fratries: bool) -> Arc<Ensemble<Id>> {
        let mut gardees = self.retenues.lock().unwrap_or_else(PoisonError::into_inner);
        gardees.retain(|(f, _), _| f == filtre);
        gardees.entry((*filtre, fratries)).or_insert_with(|| Arc::new(retenir(&self.population, &self.graphe, filtre, fratries))).clone()
    }

    /// Ascendants, ou descendants, de la personne du filtre.
    pub fn effectif(&self, filtre: &Filtre, sens: Sens) -> Effectif {
        let seuls = Filtre { sens, ..*filtre };
        Effectif {
            total: self.graphe.seuls(filtre.focus, sens == Sens::Ascendants).len(),
            retenus: retenir(&self.population, &self.graphe, &seuls, false).len(),
        }
    }

    pub fn chiffres(&self, nom: &str, filtre: &Filtre) -> Arc<Chiffres> {
        let cle = (self.mesure(nom).0, *filtre);
        let gardes = || self.chiffres.lock().unwrap_or_else(PoisonError::into_inner);
        if let Some(connus) = gardes().get(&cle) {
            return connus.clone();
        }
        let comptes = Arc::new(self.compter(nom, filtre)); // sans le verrou : une autre page peut lire les siens
        let mut gardes = gardes();
        if gardes.len() >= CHIFFRES_GARDES {
            gardes.clear();
        }
        gardes.insert(cle, comptes.clone());
        comptes
    }

    /// Un couple est représenté par le premier des deux que les filtres retiennent. La période d'un âge ou d'un nombre d'enfants est celle du
    /// décès, du mariage… : sans cela, les enfants morts juste avant elle manqueraient, mais pas leurs frères survivants.
    fn elements(&self, nom: &str, filtre: &Filtre, base: bool) -> Vec<Element> {
        let (nom, mesure) = self.mesure(nom);
        let retenues = self.retenues(filtre, nom == MORTALITE);
        let candidats: Box<dyn Iterator<Item = Id> + '_> = match &mesure.base {
            _ if !base => Box::new(mesure.valeurs.keys().copied()),
            Some(b) => Box::new(b.iter().copied()),
            None => Box::new(retenues.iter().copied()),
        };
        let porteur = |e: Id| {
            if nom == COUPLES { self.graphe.couples[&e].parents().find(|p| retenues.contains(p)) } else { Some(e).filter(|p| retenues.contains(p)) }
        };
        let trouves = candidats.filter_map(|e| Some((e, porteur(e)?)));
        match &mesure.annees {
            Some(annees) if filtre.de.is_some() || filtre.a.is_some() => {
                let bornes = filtre.de.unwrap_or(0)..=filtre.a.filter(|a| *a != 0).unwrap_or(9999);
                trouves.filter(|(e, _)| annees.get(e).map_or(base, |a| bornes.contains(a))).collect()
            }
            _ => trouves.collect(),
        }
    }

    /// Élément → première année de sa période, si sa date est assez sûre.
    pub fn tranches(&self, nom: &str) -> &Tranches {
        self.propres.get(nom).unwrap_or(if self.mesure(nom).1.au_deces { &self.morts } else { &self.nes })
    }

    pub fn libelle(&self, nom: &str, cle: &str) -> Libelle {
        let mesure = self.mesure(nom).1;
        let (cle, libelle) = mesure.libelles.get_key_value(cle).map_or_else(|| (cle.into(), cle.to_owned()), |(c, l)| (c.clone(), l.clone()));
        Libelle { libelle, precision: mesure.precisions.get(&cle).cloned().unwrap_or_default(), cle }
    }

    fn compter(&self, nom: &str, filtre: &Filtre) -> Chiffres {
        let (nom, mesure) = self.mesure(nom);
        let elements = self.elements(nom, filtre, false);
        let du_sexe = |sexe: &str| elements.iter().filter(|(_, p)| self.population.personnes[p].sexe == sexe).copied().collect::<Vec<_>>();
        let section = |sexe, siens: &[Element]| {
            let lignes = self.classer(nom, siens);
            Section {
                sexe,
                anciennete: (nom == Domaine::Noms.nom()).then(|| premieres(par_anciennete(lignes.clone()))),
                lignes: premieres(lignes),
                periodes: mesure.par_periode.then(|| self.periodes(nom, siens)),
            }
        };
        let sections = if mesure.par_sexe {
            [Some("F"), Some("M")]
                .into_iter()
                .flatten()
                .map(|s| (s, du_sexe(s)))
                .filter(|(_, siens)| !siens.is_empty())
                .map(|(s, siens)| section(Some(s), &siens))
                .collect()
        } else {
            vec![section(None, &elements)]
        };
        // une mesure sans aucun nombre n'a pas de moitié
        let moities = mesure.nombres.as_ref().filter(|n| !n.is_empty()).map(|nombres| {
            let moitie = |siens: &[Element]| {
                let mut valeurs: Vec<i64> = siens.iter().map(|(e, _)| nombres[e]).collect();
                valeurs.sort_unstable();
                (!valeurs.is_empty()).then(|| evolutions::centile(&valeurs, 50))
            };
            [("F", moitie(&du_sexe("F"))), ("M", moitie(&du_sexe("M"))), ("tous", moitie(&elements))]
                .into_iter()
                .filter_map(|(s, m)| Some((s, m?)))
                .collect()
        });
        Chiffres {
            connus: elements.len(),
            base: self.elements(nom, filtre, true).len(),
            differents: elements.iter().flat_map(|(e, _)| &mesure.valeurs[e]).collect::<Ensemble<_>>().len(),
            sections,
            moities,
            evolution: (mesure.annees.is_some() || mesure.en_parts).then(|| self.evolution(nom, &elements)),
        }
    }

    fn evolution(&self, nom: &str, elements: &[Element]) -> Vec<Point> {
        let mesure = self.mesure(nom).1;
        let tranches = self.tranches(nom);
        let dates = elements.iter().filter_map(|(e, _)| Some((*tranches.get(e)?, e)));
        if let Some(nombres) = mesure.nombres.as_ref().filter(|n| !n.is_empty()) {
            return evolutions::decrire(grouper(dates.map(|(t, e)| (t, nombres[e]))));
        }
        let valeurs = grouper(dates.map(|(t, e)| (t, mesure.valeurs[e][0].clone())));
        if mesure.en_parts { evolutions::repartir(valeurs) } else { evolutions::taux(valeurs) }
    }

    /// Toutes les valeurs d'une mesure, avec leurs nombres.
    pub fn valeurs(&self, nom: &str, filtre: &Filtre) -> Vec<Ligne> {
        self.classer(nom, &self.elements(nom, filtre, false))
    }

    /// Valeurs et leurs nombres, de la plus à la moins fréquente (ou dans leur ordre propre) ; pour un nom, sa première apparition.
    fn classer(&self, nom: &str, elements: &[Element]) -> Vec<Ligne> {
        let (nom, mesure) = self.mesure(nom);
        let mut comptes: Table<&Cle, usize> = Table::default();
        for c in elements.iter().flat_map(|(e, _)| &mesure.valeurs[e]) {
            *comptes.entry(c).or_default() += 1;
        }
        let ordre: Vec<(&Cle, usize)> = if mesure.fixe {
            mesure.libelles.keys().map(|c| (c, comptes.get(c).copied().unwrap_or(0))).collect()
        } else {
            comptes.sort_unstable_by(|a, n, b, m| m.cmp(n).then_with(|| a.cmp(b)));
            comptes.into_iter().collect()
        };
        let premiers = (nom == Domaine::Noms.nom()).then(|| self.apparitions(mesure, elements));
        let ligne = |(cle, n): (&Cle, usize)| Ligne { valeur: self.libelle(nom, cle), n, depuis: premiers.as_ref().map(|p| p.get(cle).cloned()) };
        ordre.into_iter().map(ligne).collect()
    }

    fn apparitions<'m>(&self, mesure: &'m Mesure, elements: &[Element]) -> Table<&'m Cle, (i64, String)> {
        let mut premiers: Table<&Cle, (i64, String)> = Table::default();
        for (e, p) in elements.iter().filter(|(_, p)| self.nes.contains_key(p)) {
            let d = &self.population.personnes[p];
            let Some(naissance) = d.naissance else { continue };
            for c in &mesure.valeurs[e] {
                if premiers.get(c).is_none_or(|(connue, _)| naissance < *connue) {
                    premiers.insert(c, (naissance, d.signe_naissance.clone()));
                }
            }
        }
        premiers
    }

    /// Valeur la plus fréquente de chaque période, de la plus récente à la plus ancienne.
    fn periodes(&self, nom: &str, elements: &[Element]) -> Vec<Periode> {
        let (valeurs, tranches) = (&self.mesure(nom).1.valeurs, self.tranches(nom));
        let mut comptes: Table<(i64, &Cle), usize> = Table::default();
        for (e, _) in elements {
            if let Some(t) = tranches.get(e) {
                for c in &valeurs[e] {
                    *comptes.entry((*t, c)).or_default() += 1;
                }
            }
        }
        let mut premieres: Table<i64, (Reverse<usize>, &Cle)> = Table::default();
        for ((t, c), n) in comptes {
            let candidate = (Reverse(n), c);
            let retenue = premieres.entry(t).or_insert(candidate);
            *retenue = candidate.min(*retenue);
        }
        premieres.sort_unstable_by(|a, _, b, _| b.cmp(a));
        premieres.into_iter().map(|(tranche, (n, c))| Periode { tranche, valeur: self.libelle(nom, c), n: n.0 }).collect()
    }

    /// Ce qu'un nombre a compté, du plus ancien au plus récent.
    pub fn lister(&self, nom: &str, filtre: &Filtre, critere: &Critere) -> Vec<Element> {
        let (valeurs, communes, tranches) = (&self.mesure(nom).1.valeurs, &self.mesures["communes_naissance"].valeurs, self.tranches(nom));
        let a = |valeurs: &Table<Id, Vec<Cle>>, element: Id, cle: &str| valeurs.get(&element).is_some_and(|v| v.iter().any(|c| &**c == cle));
        let mut trouves = self.elements(nom, filtre, critere.base);
        trouves.retain(|(e, p)| {
            critere.cle.is_none_or(|c| a(valeurs, *e, c))
                && critere.commune.is_none_or(|c| a(communes, *p, c))
                && critere.tranche.is_none_or(|t| tranches.get(e) == Some(&t))
        });
        let rang = |(e, p): &Element| {
            let d = &self.population.personnes[p];
            (d.naissance.is_none(), d.naissance, &d.nom, &d.prenoms, *e, *p)
        };
        trouves.sort_unstable_by(|a, b| rang(a).cmp(&rang(b)));
        trouves
    }
}

fn premieres(mut lignes: Vec<Ligne>) -> Vec<Ligne> {
    lignes.truncate(LIGNES);
    lignes
}

fn grouper<V>(paires: impl Iterator<Item = (i64, V)>) -> Table<i64, Vec<V>> {
    let mut groupes: Table<i64, Vec<V>> = Table::default();
    for (tranche, v) in paires {
        groupes.entry(tranche).or_default().push(v);
    }
    groupes
}
