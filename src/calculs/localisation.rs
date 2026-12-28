//! Où se trouve chaque commune citée : coordonnées du fichier, contrôlées, ou correction de l'utilisateur.
//!
//! Un logiciel de généalogie place parfois une commune sur son homonyme, à l'autre bout du pays. Une position qui contredit le département n'est
//! donc pas montrée : elle est « à vérifier », comme les communes sans position. Rien n'est corrigé d'office, une position est au plus proposée.

use crate::rapprochement::texte::neutraliser;
use crate::stockage::choix::Point;
use crate::stockage::consultation::Lieu;
use crate::stockage::referentiels::Ville;
use crate::tables::{Ensemble, Id, Table, mediane, premier_max};

/// Kilomètres : une commune plus éloignée du centre de son département…
const LOIN_DU_CENTRE: f64 = 100.0;
/// … et de toutes ses autres communes connues n'y est sans doute pas.
const LOIN_DES_AUTRES: f64 = 50.0;
/// En deçà, un département n'est pas assez connu pour contredire une position.
const COMMUNES_MIN: usize = 3;

/// Une commune, quels que soient le quartier ou le hameau cités avec elle.
#[derive(Debug)]
pub struct Site {
    /// La même d'un export à l'autre : une correction la désigne.
    pub cle: String,
    pub commune: String,
    pub code: String,
    pub departement: String,
    pub pays: String,
    /// Position donnée par le fichier.
    pub lu: Option<Point>,
}

impl Site {
    /// Nom et pays du département, comparables.
    fn departement(&self) -> (String, String) {
        (neutraliser(&self.departement), neutraliser(&self.pays))
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Etat {
    Fichier,
    Corrige,
    Absent,
    Douteux,
    Ecarte,
}

impl Etat {
    pub fn nom(self) -> &'static str {
        match self {
            Self::Fichier => "fichier",
            Self::Corrige => "corrige",
            Self::Absent => "absent",
            Self::Douteux => "douteux",
            Self::Ecarte => "ecarte",
        }
    }

    pub fn a_verifier(self) -> bool {
        matches!(self, Self::Absent | Self::Douteux)
    }
}

pub struct Situation {
    pub point: Option<Point>,
    pub etat: Etat,
}

/// Kilomètres à vol d'oiseau.
pub fn distance(a: Point, b: Point) -> f64 {
    let (la, lb) = (a.0.to_radians(), b.0.to_radians());
    let h = ((lb - la) / 2.0).sin().powi(2) + la.cos() * lb.cos() * ((b.1 - a.1).to_radians() / 2.0).sin().powi(2);
    12742.0 * h.sqrt().min(1.0).asin()
}

fn centre(points: &[Point]) -> Option<Point> {
    Some((mediane(points.iter().map(|p| p.0).collect())?, mediane(points.iter().map(|p| p.1).collect())?))
}

/// (communes, lieu → rang de sa commune).
pub fn reunir(lieux: Vec<Lieu>) -> (Vec<Site>, Table<Id, usize>) {
    let mut sites: Table<String, Site> = Table::default();
    let mut site_de = Table::default();
    for l in lieux {
        let cle = [&l.commune, &l.code, &l.departement, &l.pays].map(|c| neutraliser(c)).join("|");
        let lu = l.latitude.zip(l.longitude);
        let site = sites.entry(cle);
        site_de.insert(l.id, site.index());
        let cle = site.key().clone();
        let site = site.or_insert(Site { cle, commune: l.commune, code: l.code, departement: l.departement, pays: l.pays, lu });
        site.lu = site.lu.or(lu);
    }
    (sites.into_values().collect(), site_de)
}

/// Rangs des communes dont la position contredit le département.
fn douteuses(sites: &[Site]) -> Ensemble<usize> {
    let mut departements: Table<(String, String), Vec<(usize, Point)>> = Table::default();
    for (k, s) in sites.iter().enumerate().filter(|(_, s)| !s.departement.is_empty()) {
        if let Some(point) = s.lu {
            departements.entry(s.departement()).or_default().push((k, point));
        }
    }
    let mut douteuses = Ensemble::default();
    for communes in departements.values().filter(|c| c.len() >= COMMUNES_MIN) {
        let points: Vec<Point> = communes.iter().map(|(_, p)| *p).collect();
        let Some(centre) = centre(&points) else { continue };
        let isolee = |k: usize, p: Point| communes.iter().all(|(j, q)| *j == k || distance(p, *q) > LOIN_DES_AUTRES);
        douteuses.extend(communes.iter().filter(|(k, p)| distance(*p, centre) > LOIN_DU_CENTRE && isolee(*k, *p)).map(|(k, _)| *k));
    }
    douteuses
}

/// `corrections` : clé → position choisie, ou None pour une commune volontairement laissée hors de la carte.
pub fn situer(sites: &[Site], corrections: &Table<String, Option<Point>>) -> Vec<Situation> {
    let douteuses = douteuses(sites);
    let situer = |(k, s): (usize, &Site)| match (corrections.get(&s.cle), s.lu) {
        (Some(Some(point)), _) => Situation { point: Some(*point), etat: Etat::Corrige },
        (Some(None), _) => Situation { point: None, etat: Etat::Ecarte },
        (None, None) => Situation { point: None, etat: Etat::Absent },
        (None, Some(_)) if douteuses.contains(&k) => Situation { point: None, etat: Etat::Douteux },
        (None, lu) => Situation { point: lu, etat: Etat::Fichier },
    };
    sites.iter().enumerate().map(situer).collect()
}

/// Position probable d'une commune à vérifier, avec sa raison. Aucune si plusieurs lieux conviennent.
pub struct Propositions<'a> {
    iso_de: &'a Table<String, String>,
    /// (pays, code) → communes situées.
    par_code: Table<(String, &'a str), Vec<(&'a str, Point)>>,
    par_departement: Table<(String, String), Vec<Point>>,
    /// (pays, nom) → villes du monde.
    par_nom: Table<(&'a str, &'a str), Vec<Point>>,
}

impl<'a> Propositions<'a> {
    pub fn nouvelles(sites: &'a [Site], situations: &[Situation], villes: &'a [Ville], iso_de: &'a Table<String, String>) -> Self {
        let mut p = Self { iso_de, par_code: Table::default(), par_departement: Table::default(), par_nom: Table::default() };
        for (s, situation) in sites.iter().zip(situations) {
            let Some(point) = situation.point else { continue };
            if !s.code.is_empty() {
                p.par_code.entry((neutraliser(&s.pays), &s.code)).or_default().push((&s.commune, point));
            }
            if !s.departement.is_empty() {
                p.par_departement.entry(s.departement()).or_default().push(point);
            }
        }
        for v in villes {
            p.par_nom.entry((&v.iso, &v.neutre)).or_default().push(v.point);
        }
        p
    }

    /// Milieu des communes connues du département : où regarder, sans prétendre que la commune s'y trouve.
    pub fn alentours(&self, site: &Site) -> Option<Point> {
        centre(self.par_departement.get(&site.departement()).filter(|_| !site.departement.is_empty())?)
    }

    pub fn pour(&self, site: &Site) -> Option<(Point, String)> {
        let pays = neutraliser(&site.pays);
        if let Some(voisines) = self.par_code.get(&(pays.clone(), site.code.as_str())).filter(|_| !site.code.is_empty()) {
            let nom = format!("{} ", neutraliser(&site.commune));
            // « La Rochelle-Notre Dame » : La Rochelle
            let contenues = voisines.iter().filter(|(commune, _)| nom.starts_with(&format!("{} ", neutraliser(commune))));
            if let Some((commune, point)) = premier_max(contenues, |(commune, _)| commune.chars().count()) {
                return Some((*point, format!("comme {commune}")));
            }
            // une vraie commune, au plus près des autres
            let eloignement = |p: Point| voisines.iter().map(|(_, q)| distance(p, *q)).sum::<f64>();
            let (commune, point) = premier_max(voisines, |(_, p)| -eloignement(*p))?;
            return Some((*point, format!("près de {commune}, même code postal")));
        }
        let iso = self.iso_de.get(&pays)?;
        match self.par_nom.get(&(iso.as_str(), neutraliser(&site.commune).as_str()))?[..] {
            [seule] => Some((seule, "ville du même nom, la seule de ce pays".to_owned())),
            _ => None,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn site(commune: &str, code: &str, departement: &str, lu: Option<Point>) -> Site {
        Site { cle: neutraliser(commune), commune: commune.into(), code: code.into(), departement: departement.into(), pays: "France".into(), lu }
    }

    #[test]
    fn une_homonyme_lointaine_est_douteuse() {
        let sites = [
            site("Lyon", "69001", "Rhône", Some((45.76, 4.84))),
            site("Bron", "69500", "Rhône", Some((45.73, 4.91))),
            site("Givors", "69700", "Rhône", Some((45.59, 4.77))),
            site("Oullins", "69001", "Rhône", Some((50.0, 2.0))),
        ];
        let situations = situer(&sites, &Table::from_iter([("bron".to_owned(), None)]));
        assert_eq!(situations.iter().map(|s| s.etat).collect::<Vec<_>>(), [Etat::Fichier, Etat::Ecarte, Etat::Fichier, Etat::Douteux]);
        let iso = Table::default();
        let propositions = Propositions::nouvelles(&sites, &situations, &[], &iso);
        assert_eq!(propositions.pour(&sites[3]), Some(((45.76, 4.84), "près de Lyon, même code postal".to_owned())));
        assert_eq!(propositions.pour(&site("Lyon-Vaise", "69001", "", None)).unwrap().1, "comme Lyon");
        assert_eq!(propositions.pour(&site("Paris", "75000", "", None)), None);
    }

    #[test]
    fn distances() {
        assert!((distance((45.76, 4.84), (48.86, 2.35)) - 392.0).abs() < 2.0);
        assert_eq!(distance((45.0, 4.0), (45.0, 4.0)), 0.0);
    }

    const LYON: Point = (45.75, 4.85);
    const VILLEURBANNE: Point = (45.77, 4.88);
    const PARIS: Point = (48.85, 2.35);

    fn rhone() -> [Site; 7] {
        [
            site("Lyon", "69000", "Rhône", Some(LYON)),
            site("Villeurbanne", "69100", "Rhône", Some(VILLEURBANNE)),
            site("Tarare", "69170", "Rhône", Some((45.9, 4.43))),
            site("Bron", "69500", "Rhône", Some(PARIS)),
            site("Lyon-Saint Jean", "69000", "Rhône", None),
            site("Oullins", "69600", "Rhône", None),
            site("Vaise", "69100", "Rhône", None),
        ]
    }

    #[test]
    fn position_contraire_au_departement() {
        let situations = situer(&rhone(), &Table::default());
        let etats: Vec<Etat> = situations.iter().map(|s| s.etat).collect();
        assert_eq!(etats, [Etat::Fichier, Etat::Fichier, Etat::Fichier, Etat::Douteux, Etat::Absent, Etat::Absent, Etat::Absent]);
        assert_eq!(situations[3].point, None); // jamais dessinée avant d'être vérifiée
        assert!(situer(&rhone()[2..4], &Table::default()).iter().all(|s| s.etat == Etat::Fichier)); // département trop peu connu pour trancher
        let corrections = Table::from_iter([("bron".to_owned(), Some(VILLEURBANNE)), ("lyon".to_owned(), Some(PARIS)), ("oullins".to_owned(), None)]);
        let situations = situer(&rhone(), &corrections);
        assert_eq!(
            [3, 0, 5].map(|k| (situations[k].point, situations[k].etat)),
            [(Some(VILLEURBANNE), Etat::Corrige), (Some(PARIS), Etat::Corrige), (None, Etat::Ecarte)]
        );
    }

    #[test]
    fn rien_n_est_propose_au_hasard() {
        let ville = |nom: &str, iso: &str, point| Ville { nom: nom.into(), neutre: neutraliser(nom), iso: iso.into(), point };
        let villes = [
            ville("Rome", "IT", (41.9, 12.5)),
            ville("Tripoli", "LY", (32.9, 13.2)),
            ville("Tripoli", "LB", (34.4, 35.8)),
            ville("Santa Cruz", "ES", (1.0, 1.0)),
            ville("Santa Cruz", "ES", (2.0, 2.0)),
        ];
        let iso_de = [("italie", "IT"), ("liban", "LB"), ("espagne", "ES")].into_iter().map(|(p, i)| (p.to_owned(), i.to_owned())).collect();
        let sites = rhone();
        let p = Propositions::nouvelles(&sites, &situer(&sites, &Table::default()), &villes, &iso_de);
        assert_eq!(p.pour(&sites[4]), Some((LYON, "comme Lyon".to_owned())));
        assert_eq!(p.pour(&sites[6]), Some((VILLEURBANNE, "près de Villeurbanne, même code postal".to_owned())));
        assert_eq!(p.pour(&sites[5]), None);
        assert!(distance(p.alentours(&sites[5]).unwrap(), LYON) < 30.0);
        let ailleurs = |commune: &str, pays: &str| p.pour(&Site { pays: pays.into(), ..site(commune, "", "", None) }).map(|(point, _)| point);
        assert_eq!((ailleurs("ROME", "ITALIE"), ailleurs("Tripoli", "LIBAN")), (Some((41.9, 12.5)), Some((34.4, 35.8))));
        assert_eq!((ailleurs("Santa Cruz", "ESPAGNE"), ailleurs("Rome", "")), (None, None)); // homonymes, ou pays inconnu
    }
}
