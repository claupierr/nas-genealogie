//! Dates GEDCOM : bornes grégoriennes (AAAA-MM-JJ), précision et texte français. Calendriers grégorien, julien et républicain.
//!
//! Le texte d'origine est gardé par l'appelant. Une date illisible donne la précision « texte », sans bornes : affichable, jamais calculée.

use std::sync::LazyLock;

use jiff::{Span, civil::Date};
use regex::Regex;

use crate::texte::{entier, resserrer, rogner};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Precision {
    /// Aucune date donnée.
    Aucune,
    Jour,
    Mois,
    Annee,
    Approximative,
    Intervalle,
    Avant,
    Apres,
    /// Illisible.
    Texte,
}

impl Precision {
    pub fn nom(self) -> &'static str {
        match self {
            Self::Aucune => "",
            Self::Jour => "jour",
            Self::Mois => "mois",
            Self::Annee => "annee",
            Self::Approximative => "approximative",
            Self::Intervalle => "intervalle",
            Self::Avant => "avant",
            Self::Apres => "apres",
            Self::Texte => "texte",
        }
    }

    pub fn lire(nom: &str) -> Self {
        [Self::Jour, Self::Mois, Self::Annee, Self::Approximative, Self::Intervalle, Self::Avant, Self::Apres, Self::Texte]
            .into_iter()
            .find(|p| p.nom() == nom)
            .unwrap_or(Self::Aucune)
    }

    /// Situe la date, et ne fait pas que la borner.
    pub fn connue(self) -> bool {
        matches!(self, Self::Jour | Self::Mois | Self::Annee | Self::Approximative | Self::Intervalle)
    }

    /// Devant l'année affichée ; vide si elle est sûre.
    pub fn signe(self) -> &'static str {
        match self {
            Self::Approximative | Self::Intervalle => "v",
            Self::Avant => "av",
            Self::Apres => "ap",
            _ => "",
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Bornes {
    pub debut: Option<String>,
    pub fin: Option<String>,
    pub precision: Precision,
}

impl Bornes {
    pub const SANS_DATE: Self = Self { debut: None, fin: None, precision: Precision::Aucune };
    const ILLISIBLE: Self = Self { debut: None, fin: None, precision: Precision::Texte };
}

/// « vers 1730 » : 5 ans de part et d'autre ; « vers mars 1730 » : un an.
const MARGE_ANNEE: i64 = 5 * 365;
const MARGE_FINE: i64 = 365;

const MOIS: [&str; 12] = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
const REPUBLICAINS: [&str; 13] = ["VEND", "BRUM", "FRIM", "NIVO", "PLUV", "VENT", "GERM", "FLOR", "PRAI", "MESS", "THER", "FRUC", "COMP"];
const MOIS_FR: [&str; 12] = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
const REPUBLICAINS_FR: [&str; 13] = [
    "vendémiaire",
    "brumaire",
    "frimaire",
    "nivôse",
    "pluviôse",
    "ventôse",
    "germinal",
    "floréal",
    "prairial",
    "messidor",
    "thermidor",
    "fructidor",
    "jour complémentaire",
];
const ROMAINS: [&str; 14] = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII", "XIII", "XIV"];

static CALENDRIER: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^(?:@#D([A-Z ]+)@|\b(GREGORIAN|JULIAN|FRENCH_R|HEBREW))\s*").expect("motif"));
static SIMPLE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^(?:(\d{1,2}) )?(?:([A-Z]{3,4}) )?(\d{1,4})(?:/(\d{2}))?$").expect("motif"));

#[derive(Clone, Copy, PartialEq, Eq)]
enum Calendrier {
    Gregorien,
    Julien,
    Republicain,
}

struct Simple {
    calendrier: Calendrier,
    annee: i64,
    mois: Option<i64>,
    jour: Option<i64>,
}

// --- Calendriers : jour ordinal (1 = 1er janvier de l'an 1) ---

const PREMIER: Date = Date::constant(1, 1, 1);

fn rang(date: Date) -> i64 {
    1 + i64::from((date - PREMIER).get_days())
}

fn ordinal(annee: i64, mois: i64, jour: i64) -> Option<i64> {
    let annee = i16::try_from(annee).ok().filter(|a| (1..=9999).contains(a))?;
    Date::new(annee, mois.try_into().ok()?, jour.try_into().ok()?).ok().map(rang)
}

fn jour_de(ordinal: i64) -> Option<Date> {
    PREMIER.checked_add(Span::new().try_days(ordinal - 1).ok()?).ok()
}

fn ordinal_julien(annee: i64, mois: i64, jour: i64) -> i64 {
    let a = (14 - mois) / 12;
    let (y, m) = (annee + 4800 - a, mois + 12 * a - 3);
    jour + (153 * m + 2) / 5 + 365 * y + y / 4 - 32083 - 1_721_425
}

/// An I, 1er vendémiaire : 22 septembre 1792 ; les ans III, VII et XI ont un sixième jour complémentaire.
fn ordinal_republicain(annee: i64, mois: i64, jour: i64) -> i64 {
    const VEILLE: i64 = 654_414; // 21 septembre 1792
    VEILLE + 365 * (annee - 1) + annee / 4 + 30 * (mois - 1) + jour
}

fn suivant(annee: i64, mois: i64) -> (i64, i64) {
    (annee + mois / 12, mois % 12 + 1)
}

/// Premier et dernier jour ordinal d'un jour, d'un mois ou d'une année ; None si la date n'existe pas.
fn etendue(date: &Simple) -> Option<(i64, i64)> {
    let (annee, mois) = (date.annee, date.mois);
    if date.calendrier == Calendrier::Republicain {
        if !(1..=14).contains(&annee) {
            return None;
        }
        let complementaires = if annee % 4 == 3 { 6 } else { 5 };
        let longueur = |mois| if mois == 13 { complementaires } else { 30 };
        if let (Some(mois), Some(jour)) = (mois, date.jour) {
            let ordinal = ordinal_republicain(annee, mois, jour);
            return (jour <= longueur(mois)).then_some((ordinal, ordinal));
        }
        let dernier = mois.unwrap_or(13);
        return Some((ordinal_republicain(annee, mois.unwrap_or(1), 1), ordinal_republicain(annee, dernier, longueur(dernier))));
    }
    if annee < 1 {
        return None;
    }
    let calculer = |a, m, j| if date.calendrier == Calendrier::Julien { Some(ordinal_julien(a, m, j)) } else { ordinal(a, m, j) };
    if let (Some(mois), Some(jour)) = (mois, date.jour) {
        let debut = calculer(annee, mois, jour)?;
        let (a, m) = suivant(annee, mois);
        let possible = date.calendrier != Calendrier::Julien || (1..=ordinal_julien(a, m, 1) - ordinal_julien(annee, mois, 1)).contains(&jour);
        return possible.then_some((debut, debut));
    }
    let (a, m) = suivant(annee, mois.unwrap_or(12));
    Some((calculer(annee, mois.unwrap_or(1), 1)?, calculer(a, m, 1)? - 1))
}

/// Calendrier annoncé et longueur de l'annonce. Some(None) : un calendrier que l'application ne lit pas.
fn calendrier_annonce(texte: &str) -> Option<(Option<Calendrier>, usize)> {
    let c = CALENDRIER.captures(texte)?;
    let nom = c.get(1).or(c.get(2)).map_or("", |m| m.as_str().trim());
    let calendrier = match nom {
        "GREGORIAN" => Some(Calendrier::Gregorien),
        "JULIAN" => Some(Calendrier::Julien),
        "FRENCH R" | "FRENCH_R" => Some(Calendrier::Republicain),
        _ => None,
    };
    Some((calendrier, c[0].len()))
}

/// Date sans qualificatif ; `calendrier` vaut si elle n'en annonce pas.
fn lire_simple(texte: &str, calendrier: Calendrier) -> Option<Simple> {
    let (calendrier, reste) = match calendrier_annonce(texte) {
        Some((annonce, longueur)) => (annonce?, &texte[longueur..]),
        None => (calendrier, texte),
    };
    let c = SIMPLE.captures(rogner(reste))?;
    let nombre = |k| c.get(k).and_then(|m| entier(m.as_str()));
    let noms = if calendrier == Calendrier::Republicain { &REPUBLICAINS[..] } else { &MOIS[..] };
    let mois = match c.get(2) {
        Some(nom) => Some(noms.iter().position(|n| *n == nom.as_str())? as i64 + 1),
        None => None,
    };
    let jour = nombre(1);
    if jour == Some(0) || jour.is_some() && mois.is_none() {
        return None;
    }
    let mut annee = nombre(3)?;
    if let Some(double) = nombre(4) {
        annee += 1; // 1699/00 : année ancien style (Pâques) puis nouveau style, retenue
        if annee % 100 != double {
            return None;
        }
    }
    Some(Simple { calendrier, annee, mois, jour })
}

/// (qualificatif, dates) : BET a AND b et FROM a TO b donnent deux dates.
fn decouper(texte: &str) -> (&str, Vec<&str>) {
    for (mot, milieu) in [("BET", " AND "), ("FROM", " TO ")] {
        if let Some((a, b)) =
            texte.strip_prefix(mot).and_then(|s| s.strip_prefix(' ')).filter(|_| texte.contains(milieu)).and_then(|s| s.split_once(milieu))
        {
            return (mot, vec![a, b]);
        }
    }
    for mot in ["ABT", "CAL", "EST", "BEF", "AFT", "FROM", "TO", "INT"] {
        if let Some(suite) = texte.strip_prefix(mot).and_then(|s| s.strip_prefix(' ')) {
            return (mot, vec![rogner(suite.split('(').next().unwrap_or_default())]);
        }
    }
    ("", vec![texte])
}

/// Dates lues l'une après l'autre : le calendrier de la première vaut pour la seconde.
fn lire_toutes(dates: &[&str]) -> Option<Vec<Simple>> {
    let mut calendrier = Calendrier::Gregorien;
    dates
        .iter()
        .map(|d| {
            let lue = lire_simple(d, calendrier)?;
            calendrier = lue.calendrier;
            Some(lue)
        })
        .collect()
}

/// None au-delà de l'an 9999, que la base ne sait pas classer.
fn iso(ordinal: i64) -> Option<String> {
    jour_de(ordinal.max(1)).filter(|d| d.year() <= 9999).map(|d| format!("{:04}-{:02}-{:02}", d.year(), d.month(), d.day()))
}

fn lire(texte: &str) -> Option<Bornes> {
    let texte = resserrer(&texte.to_uppercase());
    let (mot, dates) = decouper(&texte);
    let lues = lire_toutes(&dates)?;
    let (debut, fin) = etendue(&lues[0])?;
    let bornes = |debut: i64, fin: i64, precision| Some(Bornes { debut: Some(iso(debut)?), fin: Some(iso(fin)?), precision });
    if let Some(seconde) = lues.get(1) {
        let (_, fin) = etendue(seconde)?;
        return if fin >= debut { bornes(debut, fin, Precision::Intervalle) } else { None };
    }
    let precision = if lues[0].jour.is_some() {
        Precision::Jour
    } else if lues[0].mois.is_some() {
        Precision::Mois
    } else {
        Precision::Annee
    };
    match mot {
        "ABT" | "CAL" | "EST" => {
            let marge = if precision == Precision::Annee { MARGE_ANNEE } else { MARGE_FINE };
            bornes(debut - marge, fin + marge, Precision::Approximative)
        }
        "BEF" | "TO" => Some(Bornes { debut: None, fin: Some(iso(if mot == "BEF" { debut - 1 } else { fin })?), precision: Precision::Avant }),
        "AFT" | "FROM" => Some(Bornes { debut: Some(iso(if mot == "AFT" { fin + 1 } else { debut })?), fin: None, precision: Precision::Apres }),
        _ => bornes(debut, fin, precision),
    }
}

pub fn interpreter(texte: &str) -> Bornes {
    lire(texte).unwrap_or(Bornes::ILLISIBLE)
}

/// Jour ordinal d'une date de la base.
pub fn ordinal_iso(date: &str) -> Option<i64> {
    date.parse().ok().map(rang)
}

fn annee_iso(date: &str) -> Option<i64> {
    date.get(..4)?.parse().ok()
}

/// Année qui représente la date : milieu de l'intervalle, ou la borne seule pour « avant » et « après ».
pub fn annee(debut: Option<&str>, fin: Option<&str>, precision: Precision) -> Option<i64> {
    let decaler = |date: &str, jours: i64| jour_de((ordinal_iso(date)? + jours).max(1)).map(|d| i64::from(d.year()));
    match precision {
        Precision::Aucune | Precision::Texte => None,
        Precision::Avant => decaler(fin?, 1),
        Precision::Apres => decaler(debut?, -1),
        _ => milieu(debut?, fin?),
    }
}

/// Année au milieu de deux dates de la base.
pub fn milieu(debut: &str, fin: &str) -> Option<i64> {
    Some((annee_iso(debut)? + annee_iso(fin)?).div_euclid(2))
}

// --- Texte français ---

fn dire_gregorien(annee: i64, mois: Option<i64>, jour: Option<i64>) -> String {
    let jour = match jour {
        None => String::new(),
        Some(1) => "1er ".to_owned(),
        Some(j) => format!("{j} "),
    };
    match mois {
        Some(m) => format!("{jour}{} {annee}", MOIS_FR[m as usize - 1]),
        None => format!("{annee}"),
    }
}

fn dire_simple(date: &Simple) -> Option<String> {
    let gregorien = |a: i64| dire_gregorien(a, date.mois, date.jour);
    match date.calendrier {
        Calendrier::Gregorien => Some(gregorien(date.annee)),
        Calendrier::Julien => Some(gregorien(date.annee) + " (calendrier julien)"),
        Calendrier::Republicain => {
            let (debut, fin) = etendue(date)?;
            let (debut, fin) = (jour_de(debut)?, jour_de(fin)?);
            let (a, m, j) = (i64::from(debut.year()), i64::from(debut.month()), i64::from(debut.day()));
            let an = format!("an {}", ROMAINS[date.annee as usize - 1]);
            Some(match (date.mois, date.jour) {
                (Some(mois), Some(jour)) => {
                    let jour = if jour == 1 { "1er".to_owned() } else { jour.to_string() };
                    format!("{jour} {} {an} ({})", REPUBLICAINS_FR[mois as usize - 1], dire_gregorien(a, Some(m), Some(j)))
                }
                (Some(mois), None) => format!("{} {an} ({})", REPUBLICAINS_FR[mois as usize - 1], dire_gregorien(a, Some(m), None)),
                _ => format!("{an} ({a}-{})", fin.year()),
            })
        }
    }
}

/// « BEF NOV 1678 » → « avant novembre 1678 » ; le texte d'origine si la date est illisible.
pub fn en_francais(texte: &str) -> String {
    let illisible = || texte.trim_matches(['(', ')', ' ']).to_owned();
    if lire(texte).is_none() {
        return illisible();
    }
    let resserre = resserrer(&texte.to_uppercase());
    let (mot, dates) = decouper(&resserre);
    let Some(dites) = lire_toutes(&dates).and_then(|lues| lues.iter().map(dire_simple).collect::<Option<Vec<_>>>()) else { return illisible() };
    let prefixe = match (mot, dites.get(1)) {
        ("BET", Some(fin)) => return format!("entre {} et {fin}", dites[0]),
        ("FROM", Some(fin)) => return format!("de {} à {fin}", dites[0]),
        ("ABT" | "CAL" | "EST", _) => "vers ",
        ("BEF", _) => "avant ",
        ("AFT", _) => "après ",
        ("FROM", _) => "depuis ",
        ("TO", _) => "jusqu'à ",
        _ => "",
    };
    format!("{prefixe}{}", dites[0])
}

#[cfg(test)]
mod tests {
    use super::*;

    fn lu(texte: &str) -> String {
        let b = interpreter(texte);
        format!("{} {} {}", b.debut.as_deref().unwrap_or("-"), b.fin.as_deref().unwrap_or("-"), b.precision.nom())
    }

    #[test]
    fn formes_et_calendriers() {
        for (texte, attendu) in [
            ("3 mar 1850", "1850-03-03 1850-03-03 jour"),
            ("FEB 1900", "1900-02-01 1900-02-28 mois"),
            ("ABT 1730", "1725-01-02 1735-12-30 approximative"),
            ("BEF NOV 1678", "- 1678-10-31 avant"),
            ("AFT 1700", "1701-01-01 - apres"),
            ("BET 1700 AND MAR 1710", "1700-01-01 1710-03-31 intervalle"),
            ("BET 1710 AND 1700", "- - texte"),
            ("10 JAN 1699/00", "1700-01-10 1700-01-10 jour"),
            ("@#DJULIAN@ 1 JAN 1700", "1700-01-11 1700-01-11 jour"),
            ("@#DFRENCH R@ 1 VEND 1", "1792-09-22 1792-09-22 jour"),
            ("FRENCH_R 6 COMP 3", "1795-09-22 1795-09-22 jour"),
            ("FRENCH_R 6 COMP 4", "- - texte"),
            ("@#DHEBREW@ 1 TSH 5000", "- - texte"),
            ("INT 1812 (vers la Saint-Jean)", "1812-01-01 1812-12-31 annee"),
            ("29 FEB 1900", "- - texte"),
            ("0 JAN 1900", "- - texte"),
            ("١٢ JAN ١٨٠٠", "1800-01-12 1800-01-12 jour"),
        ] {
            assert_eq!(lu(texte), attendu, "{texte}");
        }
    }

    /// La version 1.2 s'arrêtait sur ces dates, et l'import entier avec elle.
    #[test]
    fn apres_l_an_9999_une_date_est_illisible() {
        for texte in ["ABT 9999", "AFT 31 DEC 9999", "9999", "JULIAN 31 DEC 9999"] {
            assert_eq!(lu(texte), "- - texte", "{texte}");
            assert_eq!(en_francais(texte), texte);
        }
        assert_eq!(lu("3 MAR 9999"), "9999-03-03 9999-03-03 jour");
    }

    #[test]
    fn annee_representative() {
        for (texte, attendue) in
            [("BEF 1700", Some(1700)), ("AFT 1700", Some(1700)), ("BET 1700 AND 1711", Some(1705)), ("ABT 1730", Some(1730)), ("?", None)]
        {
            let b = interpreter(texte);
            assert_eq!(annee(b.debut.as_deref(), b.fin.as_deref(), b.precision), attendue, "{texte}");
        }
    }

    #[test]
    fn texte_francais() {
        for (texte, attendu) in [
            ("BEF NOV 1678", "avant novembre 1678"),
            ("1 MAR 1850", "1er mars 1850"),
            ("FROM 1700 TO 1710", "de 1700 à 1710"),
            ("@#DFRENCH R@ 12 PLUV 8", "12 pluviôse an VIII (1er février 1800)"),
            ("FRENCH_R 3", "an III (1794-1795)"),
            ("@#DJULIAN@ 3 MAR 1700", "3 mars 1700 (calendrier julien)"),
            ("(date inconnue)", "date inconnue"),
        ] {
            assert_eq!(en_francais(texte), attendu, "{texte}");
        }
    }

    /// Repères publiés : 9 thermidor an II, 18 brumaire an VIII, 10 nivôse an XIV ; veille du 15 octobre 1582.
    #[test]
    fn reperes_des_calendriers() {
        for (texte, jour) in [
            ("@#DFRENCH R@ 9 THER 2", "1794-07-27"),
            ("FRENCH_R 9 THER 2", "1794-07-27"),
            ("@#DFRENCH R@ 18 BRUM 8", "1799-11-09"),
            ("@#DFRENCH R@ 1 VEND 4", "1795-09-23"),
            ("@#DFRENCH R@ 1 VEND 8", "1799-09-23"),
            ("@#DFRENCH R@ 10 NIVO 14", "1805-12-31"),
            ("@#DJULIAN@ 4 OCT 1582", "1582-10-14"),
        ] {
            assert_eq!(lu(texte), format!("{jour} {jour} jour"), "{texte}");
        }
        assert_eq!(lu("BET @#DJULIAN@ 1581 AND 1597").split(' ').nth(1), Some("1598-01-10")); // le calendrier vaut pour les deux
        for texte in ["31 FEB 1700", "VERS LA TOUSSAINT", "(date inconnue)", "@#DFRENCH R@ 1 VEND 15"] {
            assert_eq!(lu(texte), "- - texte", "{texte}");
        }
    }

    #[test]
    fn formes_courantes_dites_en_francais() {
        for (texte, attendu, dit) in [
            ("8 NOV 1975", "1975-11-08 1975-11-08 jour", "8 novembre 1975"),
            ("FEB 1704", "1704-02-01 1704-02-29 mois", "février 1704"),
            ("1691", "1691-01-01 1691-12-31 annee", "1691"),
            ("BEF 1648", "- 1647-12-31 avant", "avant 1648"),
            ("AFT 17 JAN 1633", "1633-01-18 - apres", "après 17 janvier 1633"),
            ("BET 1655 AND 1683", "1655-01-01 1683-12-31 intervalle", "entre 1655 et 1683"),
            ("11 FEB 1699/00", "1700-02-11 1700-02-11 jour", "11 février 1700"),
        ] {
            assert_eq!((lu(texte).as_str(), en_francais(texte).as_str()), (attendu, dit), "{texte}");
        }
        assert_eq!(en_francais("@#DFRENCH R@ 21 FRUC 3"), "21 fructidor an III (7 septembre 1795)");
    }
}
