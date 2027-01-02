//! Outils communs des routes : ce qu'une demande contient, bases ouvertes le temps d'une demande, personnes citées et leur présentation.

use std::sync::Arc;

use jiff::ZonedDateTime;
use rusqlite::Connection;
use serde::ser::SerializeSeq;
use serde::{Serialize, Serializer};
use serde_json::{Map, Value};

use super::memoire::Memoire;
use crate::calculs::consanguinite::Coefficients;
use crate::calculs::deplacements::Fait;
use crate::calculs::profil::{self, Profil};
use crate::calculs::statistiques::{Sens, Statistiques};
use crate::calculs::vies::Population;
use crate::configuration::Emplacements;
use crate::erreur::{Erreur, Resultat, introuvable};
use crate::importation::moteur::Moteur;
use crate::stockage::consultation::{self, Carte};
use crate::stockage::{arbre, choix};
use crate::tables::Id;
use crate::texte::entier;

/// Partagée par toutes les demandes.
pub struct Application {
    pub emplacements: Arc<Emplacements>,
    pub memoire: Arc<Memoire>,
    pub moteur: Arc<Moteur>,
}

impl Application {
    /// L'arbre en service, en lecture.
    pub fn base(&self) -> Resultat<Connection> {
        if !self.emplacements.base.exists() {
            return introuvable("Aucune donnée importée : ouvrir Gestion des données et rafraîchir");
        }
        arbre::ouvrir(&self.emplacements.base)
    }

    pub fn choix(&self) -> Resultat<Connection> {
        choix::ouvrir(&self.emplacements.choix)
    }

    pub fn bases(&self) -> Resultat<(Connection, Connection)> {
        Ok((self.base()?, self.choix()?))
    }
}

/// Faits de la carte, mesures des statistiques et parents apparentés, calculés d'avance : la première ouverture n'attend pas.
pub fn preparer(emplacements: &Emplacements, memoire: &Memoire) -> Resultat<()> {
    if emplacements.base.exists() {
        let base = arbre::ouvrir(&emplacements.base)?;
        memoire.coefficients(&base)?;
        memoire.statistiques(&base, &choix::ouvrir(&emplacements.choix)?)?;
    }
    Ok(())
}

/// Réponse JSON, déjà écrite.
pub struct Reponse(pub Vec<u8>);

pub fn rendre(valeur: &impl Serialize) -> Resultat<Reponse> {
    Ok(Reponse(serde_json::to_vec(valeur)?))
}

/// L'écriture est faite, il n'y a rien à en dire.
pub fn fait() -> Resultat<Reponse> {
    Ok(Reponse(b"{}".to_vec()))
}

fn mal_formee<T>(message: String) -> Resultat<T> {
    Err(Erreur::MalFormee(message))
}

/// Ce que la page envoie, avant tout contrôle.
pub struct Demande {
    /// Partie variable de l'adresse.
    pub chemin: String,
    pub parametres: Vec<(String, String)>,
    /// None sans corps, ou s'il n'est pas du JSON.
    pub corps: Option<Value>,
}

impl Demande {
    pub fn numero(&self) -> Resultat<i64> {
        entier(&self.chemin).map_or_else(|| mal_formee(format!("nombre attendu : {}", self.chemin)), Ok)
    }

    /// Paramètre de l'adresse ; le dernier, s'il est répété.
    pub fn texte(&self, nom: &str) -> Option<&str> {
        self.parametres.iter().rev().find(|(cle, _)| cle == nom).map(|(_, valeur)| valeur.as_str())
    }

    pub fn exige(&self, nom: &str) -> Resultat<&str> {
        self.texte(nom).map_or_else(|| mal_formee(format!("{nom} : manquant")), Ok)
    }

    pub fn liste(&self, nom: &str) -> impl Iterator<Item = &str> {
        self.parametres.iter().filter(move |(cle, _)| cle == nom).map(|(_, valeur)| valeur.as_str())
    }

    pub fn entier(&self, nom: &str) -> Resultat<Option<i64>> {
        self.texte(nom).map(|v| entier(v).map_or_else(|| mal_formee(format!("{nom} : nombre attendu")), Ok)).transpose()
    }

    /// Rang de la première ligne voulue.
    pub fn debut(&self) -> Resultat<usize> {
        self.entier("debut")?.map_or(Ok(0), |d| usize::try_from(d).or_else(|_| mal_formee("debut : négatif".to_owned())))
    }

    pub fn oui(&self, nom: &str) -> Resultat<bool> {
        match self.texte(nom).unwrap_or("0").to_ascii_lowercase().as_str() {
            "1" | "true" | "on" | "yes" => Ok(true),
            "0" | "false" | "off" | "no" => Ok(false),
            _ => mal_formee(format!("{nom} : oui ou non attendu")),
        }
    }

    /// Paramètre à valeurs connues ; None s'il est absent.
    pub fn parmi<T: Copy>(&self, nom: &str, valeurs: &[(&str, T)]) -> Resultat<Option<T>> {
        let lire =
            |v: &str| valeurs.iter().find(|(connue, _)| *connue == v).map_or_else(|| mal_formee(format!("{nom} : valeur inconnue")), |(_, t)| Ok(*t));
        self.texte(nom).map(lire).transpose()
    }

    pub fn objet(&self) -> Resultat<&Map<String, Value>> {
        self.corps.as_ref().and_then(Value::as_object).map_or_else(|| mal_formee("objet JSON attendu".to_owned()), Ok)
    }

    /// Champ obligatoire du corps.
    pub fn champ(&self, nom: &str) -> Resultat<&Value> {
        self.objet()?.get(nom).map_or_else(|| mal_formee(format!("{nom} : manquant")), Ok)
    }

    pub fn champ_texte(&self, nom: &str) -> Resultat<&str> {
        self.champ(nom)?.as_str().map_or_else(|| mal_formee(format!("{nom} : texte attendu")), Ok)
    }

    pub fn champ_entier(&self, nom: &str) -> Resultat<i64> {
        self.champ(nom)?.as_i64().map_or_else(|| mal_formee(format!("{nom} : nombre attendu")), Ok)
    }

    pub fn champ_oui(&self, nom: &str) -> Resultat<bool> {
        self.champ(nom)?.as_bool().map_or_else(|| mal_formee(format!("{nom} : vrai ou faux attendu")), Ok)
    }

    /// Champ obligatoire du corps, liste d'objets.
    pub fn champ_objets(&self, nom: &str) -> Resultat<Vec<&Map<String, Value>>> {
        let objets = self.champ(nom)?.as_array().and_then(|l| l.iter().map(Value::as_object).collect());
        objets.map_or_else(|| mal_formee(format!("{nom} : liste d'objets attendue")), Ok)
    }
}

pub const SENS: [(&str, Sens); 4] =
    [("ascendants", Sens::Ascendants), ("descendants", Sens::Descendants), ("lignee", Sens::Lignee), ("base", Sens::Base)];

/// Personne demandée ; à défaut, la personne centrale.
pub fn personne_focus(base: &Connection, choisis: &Connection, reference: Option<&str>) -> Resultat<Id> {
    match reference.filter(|r| !r.is_empty()) {
        Some(r) => consultation::trouver(base, r),
        None => consultation::trouver(base, &consultation::centrale(base, choix::designation_centrale(choisis)?)?.unwrap_or_default()),
    }
}

/// `fin` : fin de vie, connue ou estimée (calculs/vies).
pub const CHAMPS_PERSONNE: [&str; 13] = [
    "ref",
    "nom",
    "prenoms",
    "sexe",
    "branche",
    "naissance",
    "signe_naissance",
    "lieu_naissance",
    "deces",
    "signe_deces",
    "deces_connu",
    "vivant",
    "fin",
];

/// Personne en liste compacte, dans l'ordre de `CHAMPS_PERSONNE`, puis de `profil::CHAMPS` s'il est donné.
pub struct Ligne<'a> {
    carte: &'a Carte,
    fin: Option<i64>,
    profil: Option<Profil<'a>>,
}

impl<'a> Ligne<'a> {
    pub fn de(population: &'a Population, personne: Id) -> Self {
        Self { carte: &population.personnes[&personne], fin: population.vies.get(&personne).map(|v| v.fin), profil: None }
    }
}

impl Serialize for Ligne<'_> {
    fn serialize<S: Serializer>(&self, sortie: S) -> Result<S::Ok, S::Error> {
        let (c, mut s) = (self.carte, sortie.serialize_seq(None)?);
        s.serialize_element(&c.reference)?;
        s.serialize_element(&c.nom)?;
        s.serialize_element(&c.prenoms)?;
        s.serialize_element(&c.sexe)?;
        s.serialize_element(&c.branche)?;
        s.serialize_element(&c.naissance)?;
        s.serialize_element(&c.signe_naissance)?;
        s.serialize_element(&c.lieu_naissance)?;
        s.serialize_element(&c.deces)?;
        s.serialize_element(&c.signe_deces)?;
        s.serialize_element(&c.deces_connu)?;
        s.serialize_element(&c.vivant)?;
        s.serialize_element(&self.fin)?;
        if let Some(p) = &self.profil {
            s.serialize_element(&p.metier)?;
            s.serialize_element(&p.domaine)?;
            s.serialize_element(&p.duree)?;
            s.serialize_element(&p.mariage)?;
            s.serialize_element(&p.enfants)?;
            s.serialize_element(&p.freres)?;
            s.serialize_element(&p.survivants)?;
            s.serialize_element(&p.consanguinite)?;
            s.serialize_element(&p.transmise)?;
        }
        s.end()
    }
}

/// `champs` et `personnes` d'un dessin, dans l'ordre reçu : l'arbre et la constellation colorent selon les derniers champs.
#[derive(Serialize)]
pub struct Lignee<'a> {
    champs: Vec<&'static str>,
    personnes: Vec<Ligne<'a>>,
}

impl<'a> Lignee<'a> {
    pub fn de(personnes: impl IntoIterator<Item = &'a Id>, statistiques: &'a Statistiques, coefficients: &Coefficients) -> Self {
        let (s, aujourdhui) = (statistiques, Fait::le(ZonedDateTime::now().date()));
        let ligne = |p: &Id| Ligne { profil: Some(profil::decrire(s, coefficients, &aujourdhui, *p)), ..Ligne::de(&s.population, *p) };
        Self { champs: CHAMPS_PERSONNE.into_iter().chain(profil::CHAMPS).collect(), personnes: personnes.into_iter().map(ligne).collect() }
    }
}
