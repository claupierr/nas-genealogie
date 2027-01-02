//! Faits datés et localisés de chaque personne, et déplacements qu'ils attestent.
//!
//! Un déplacement relie deux faits successifs d'une même personne, dans deux communes assez éloignées. Sa date est celle du second : on sait
//! seulement que la personne était là cette année-là, pas quand elle a quitté le lieu précédent.

use jiff::civil::Date;
use rusqlite::Connection;
use serde::Serialize;

use super::localisation::distance;
use crate::erreur::Resultat;
use crate::gedcom::dates;
use crate::stockage::choix::Point;
use crate::stockage::consultation::{Evenement, Sujet, evenements};
use crate::stockage::graphe::Graphe;
use crate::tables::{Ensemble, Id, Table};

/// Dans l'ordre où deux faits de même date se suivent.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Type {
    Autre,
    Deces,
    Enfant,
    Naissance,
    Union,
}

#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub struct Fait {
    pub type_: Type,
    /// Date de classement, vide si inconnue.
    pub ordre: String,
    pub annee: Option<i64>,
    /// « v » vers, « av » avant, « ap » après.
    pub signe: &'static str,
    /// Rang de la commune.
    pub site: Option<usize>,
}

impl Fait {
    /// Un jour, où il ne se passe rien : ce jour même, pour un âge.
    pub fn le(jour: Date) -> Self {
        Self { type_: Type::Autre, ordre: jour.to_string(), annee: Some(jour.year().into()), signe: "", site: None }
    }
}

pub type Faits = Table<Id, Vec<Fait>>;

fn type_de(etiquette: &str) -> Type {
    match etiquette {
        "BIRT" | "BAPM" | "CHR" => Type::Naissance,
        "DEAT" | "BURI" => Type::Deces,
        "MARR" | "MARC" => Type::Union,
        _ => Type::Autre,
    }
}

fn lire(e: &Evenement, type_: Type, site_de: &Table<Id, usize>) -> Fait {
    let annee = dates::annee(e.debut.as_deref(), e.fin.as_deref(), e.precision);
    let signe = e.precision.signe();
    Fait {
        type_,
        ordre: match (annee, &e.debut) {
            (Some(a), _) if !signe.is_empty() => format!("{a:04}-01-01"),
            (_, debut) => debut.clone().unwrap_or_default(),
        },
        annee,
        signe,
        site: e.lieu.and_then(|l| site_de.get(&l).copied()),
    }
}

/// La naissance d'abord, même si sa date n'est qu'approchée ; à date égale, le décès en dernier. Le reste départage toujours de même.
fn rang(f: &Fait) -> impl Ord + use<> {
    let ordre = if f.ordre.is_empty() { "9999".to_owned() } else { f.ordre.clone() };
    (f.type_ != Type::Naissance, ordre, f.type_ == Type::Deces, f.type_, f.site, f.signe)
}

/// Personne → ses faits dans l'ordre, naissances d'enfants comprises.
pub fn rassembler(connexion: &Connection, site_de: &Table<Id, usize>, graphe: &Graphe) -> Resultat<Faits> {
    // un même événement donné par deux fichiers ne compte qu'une fois
    let mut faits: Table<Id, Ensemble<Fait>> = Table::default();
    // un seul fait par naissance ou décès : celui qui a un lieu et une date, l'acte lui-même avant le baptême ou l'inhumation (un corps ramené
    // au village n'est pas un déplacement)
    let mut uniques: Table<(Id, Type), ((bool, bool, bool), Fait)> = Table::default();
    evenements(connexion, |e| {
        let type_ = type_de(&e.type_);
        if type_ == Type::Autre && e.lieu.is_none() {
            return; // un métier ou un titre ne dit rien du lieu
        }
        let fait = lire(&e, type_, site_de);
        match e.sujet {
            Sujet::Personne(p) if matches!(type_, Type::Naissance | Type::Deces) => {
                let qualite = (fait.site.is_some(), fait.annee.is_some(), !matches!(e.type_.as_str(), "BAPM" | "CHR" | "BURI"));
                match uniques.get_mut(&(p, type_)) {
                    Some(connu) if qualite <= connu.0 => {}
                    Some(connu) => *connu = (qualite, fait),
                    None => {
                        uniques.insert((p, type_), (qualite, fait));
                    }
                }
            }
            Sujet::Personne(p) => {
                faits.entry(p).or_default().insert(fait);
            }
            Sujet::Couple(c) => {
                for p in graphe.couples[&c].parents() {
                    faits.entry(p).or_default().insert(fait.clone());
                }
            }
        }
    })?;
    for ((p, _), (_, fait)) in &uniques {
        faits.entry(*p).or_default().insert(fait.clone());
    }
    for couple in graphe.couples.values() {
        for e in &couple.enfants {
            if let Some((_, naissance)) = uniques.get(&(*e, Type::Naissance)).filter(|(_, n)| n.site.is_some() && n.annee.is_some()) {
                for p in couple.parents() {
                    faits.entry(p).or_default().insert(Fait { type_: Type::Enfant, ..naissance.clone() });
                }
            }
        }
    }
    let trier = |siens: Ensemble<Fait>| {
        let mut siens: Vec<Fait> = siens.into_iter().collect();
        siens.sort_by_cached_key(rang);
        siens
    };
    Ok(faits.into_iter().map(|(p, siens)| (p, trier(siens))).collect())
}

/// Fait daté et localisé : (fait, commune, position).
type Etape<'f> = (&'f Fait, usize, Point);

/// Faits datés et localisés, jusqu'au décès : un enfant né ensuite ne déplace pas son père.
pub fn parcours<'f>(faits: &'f [Fait], points: &[Option<Point>]) -> Vec<Etape<'f>> {
    let jusqu_au_deces = faits.iter().position(|f| f.type_ == Type::Deces && f.annee.is_some()).map_or(faits.len(), |k| k + 1);
    faits[..jusqu_au_deces].iter().filter(|f| f.annee.is_some()).filter_map(|f| Some((f, f.site?, points[f.site?]?))).collect()
}

/// (commune quittée, commune atteinte, fait qui l'atteste). En deçà de `minimum` km, la personne est restée sur place.
pub fn deplacements<'f>(faits: &'f [Fait], points: &[Option<Point>], minimum: f64) -> Vec<(usize, usize, &'f Fait)> {
    let (mut trouves, mut ici): (Vec<_>, Option<(usize, Point)>) = (Vec::new(), None);
    for (f, site, point) in parcours(faits, points) {
        match ici {
            Some((quitte, depart)) if site != quitte && distance(depart, point) >= minimum => trouves.push((quitte, site, f)),
            Some(_) => continue,
            None => {}
        }
        ici = Some((site, point));
    }
    trouves
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fait(type_: Type, annee: i64, site: usize) -> Fait {
        Fait { type_, ordre: format!("{annee}-01-01"), annee: Some(annee), signe: "", site: Some(site) }
    }

    #[test]
    fn un_enfant_ne_apres_le_deces_ne_deplace_pas() {
        let points = [Some((45.0, 4.0)), Some((45.01, 4.0)), Some((48.0, 2.0)), None];
        let faits = [
            fait(Type::Naissance, 1800, 0),
            fait(Type::Autre, 1810, 1),
            fait(Type::Autre, 1815, 3),
            fait(Type::Union, 1820, 2),
            fait(Type::Deces, 1840, 2),
            fait(Type::Enfant, 1841, 0),
        ];
        let trouves: Vec<_> = deplacements(&faits, &points, 10.0).into_iter().map(|(a, b, f)| (a, b, f.annee)).collect();
        assert_eq!(trouves, [(0, 2, Some(1820))]);
        assert_eq!(parcours(&faits, &points).len(), 4);
    }

    #[test]
    fn suite_de_deplacements() {
        const LIEUX: [Option<Point>; 5] = [Some((45.75, 4.85)), Some((45.77, 4.88)), Some((48.85, 2.35)), Some((50.29, 2.78)), None];
        let suite =
            |faits: &[Fait], minimum| deplacements(faits, &LIEUX, minimum).into_iter().map(|(a, b, f)| (a, b, f.annee.unwrap())).collect::<Vec<_>>();
        let faits = [fait(Type::Naissance, 1800, 0), fait(Type::Union, 1825, 2), fait(Type::Enfant, 1826, 2), fait(Type::Deces, 1870, 0)];
        assert_eq!(suite(&faits, 10.0), [(0, 2, 1825), (2, 0, 1870)]);
        let faits = [fait(Type::Naissance, 1800, 0), fait(Type::Union, 1825, 1), fait(Type::Deces, 1870, 2)];
        assert_eq!(suite(&faits, 10.0), [(0, 2, 1870)]);
        assert_eq!(suite(&faits, 1.0), [(0, 1, 1825), (1, 2, 1870)]);
        let sans_lieu = Fait { site: None, ..fait(Type::Union, 1826, 0) };
        let sans_date = Fait { annee: None, ordre: String::new(), ..fait(Type::Union, 0, 3) };
        let faits = [fait(Type::Naissance, 1800, 0), fait(Type::Union, 1825, 4), sans_lieu, sans_date, fait(Type::Deces, 1870, 2)];
        assert_eq!(suite(&faits, 10.0), [(0, 2, 1870)]);
    }

    /// Faits d'une personne, d'après ses événements (type, début, fin, précision, lieu).
    fn faits_de(evenements: &[(&str, Option<&str>, Option<&str>, &str, Option<Id>)]) -> Vec<Fait> {
        let base = Connection::open_in_memory().unwrap();
        let tables = "CREATE TABLE individus (id, personne); INSERT INTO individus VALUES (1, 1); CREATE TABLE unions (id, couple); \
                      CREATE TABLE evenements (id INTEGER PRIMARY KEY, individu, union_id, type, debut, fin, precision, lieu)";
        base.execute_batch(tables).unwrap();
        for e in evenements {
            base.execute("INSERT INTO evenements (individu, type, debut, fin, precision, lieu) VALUES (1, ?1, ?2, ?3, ?4, ?5)", *e).unwrap();
        }
        let graphe = crate::stockage::graphe::essais::graphe(&[]);
        rassembler(&base, &Table::from_iter([(1, 0), (2, 1)]), &graphe).unwrap().swap_remove(&1).unwrap()
    }

    /// La naissance avant le baptême ; l'inhumation seulement parce que le décès n'a pas de lieu.
    #[test]
    fn un_seul_fait_par_naissance_ou_deces() {
        let jour = |type_, date, lieu| (type_, date, date, "jour", lieu);
        let faits = faits_de(&[
            jour("BAPM", Some("1800-01-03"), Some(2)),
            jour("BIRT", Some("1800-01-01"), Some(1)),
            jour("BURI", Some("1850-01-05"), Some(2)),
            jour("OCCU", None, None),
            jour("DEAT", Some("1850-01-02"), None),
            jour("BIRT", Some("1800-01-01"), Some(1)),
        ]);
        assert_eq!(faits.iter().map(|f| (f.type_, f.site)).collect::<Vec<_>>(), [(Type::Naissance, Some(0)), (Type::Deces, Some(1))]);
    }

    /// « Vers 1768 » : 1768 et non le début de l'intervalle ; la naissance passe avant un fait plus tôt dans l'année.
    #[test]
    fn annee_approchee() {
        let faits = faits_de(&[
            ("CENS", Some("1767-01-01"), Some("1767-12-31"), "annee", Some(1)),
            ("BIRT", Some("1763-01-02"), Some("1773-12-30"), "approximative", Some(1)),
            ("DEAT", None, Some("1799-12-31"), "avant", Some(1)),
        ]);
        let lus: Vec<_> = faits.iter().map(|f| (f.type_, f.annee, f.signe)).collect();
        assert_eq!(lus, [(Type::Naissance, Some(1768), "v"), (Type::Autre, Some(1767), ""), (Type::Deces, Some(1800), "av")]);
    }
}
