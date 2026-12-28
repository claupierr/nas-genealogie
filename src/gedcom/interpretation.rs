//! Enregistrements GEDCOM → personnes, unions, sources et notes. Rien n'est ignoré en silence : toute étiquette sans rôle ici est gardée
//! avec son contenu (`divers`) et comptée dans le compte rendu.

use serde::Serialize;
use serde_json::{Map, Value};

use super::lecture::{Noeud, enfant, valeur};
use crate::erreur::Resultat;
use crate::tables::Table;
use crate::texte::{joindre, mots, resserrer, rogner};

/// Événements et attributs normalisés, gardés même sans date ni lieu.
const EVENEMENTS: [&str; 38] = [
    "BIRT", "CHR", "BAPM", "DEAT", "BURI", "CREM", "ADOP", "CONF", "FCOM", "ORDN", "NATU", "EMIG", "IMMI", "CENS", "PROB", "WILL", "GRAD", "RETI",
    "EVEN", "OCCU", "RESI", "TITL", "EDUC", "RELI", "NATI", "FACT", "DSCR", "PROP", "CAST", "MARR", "DIV", "DIVF", "ENGA", "MARB", "MARC", "MARL",
    "MARS", "ANUL",
];
/// Gestion des fiches : gardées, sans effet sur l'empreinte.
const ADMIN: [&str; 7] = ["CHAN", "CREA", "_CREA", "RIN", "UID", "REFN", "EXID"];
const ANNEXES: [&str; 4] = ["NOTE", "SNOTE", "SOUR", "OBJE"];

#[derive(Clone, Copy)]
enum Role {
    Commune,
    Code,
    Departement,
    Region,
    Pays,
    Subdivision,
}

const FORME_DEFAUT: [Role; 6] = [Role::Commune, Role::Code, Role::Departement, Role::Region, Role::Pays, Role::Subdivision];

/// Champ du lieu annoncé par l'en-tête (HEAD.PLAC.FORM) → son rôle.
fn role_lieu(nom: &str) -> Option<Role> {
    Some(match nom {
        "town" | "city" | "commune" | "ville" | "lieu" => Role::Commune,
        "area code" | "code" | "code lieu" => Role::Code,
        "county" | "departement" | "département" => Role::Departement,
        "region" | "région" | "state" => Role::Region,
        "country" | "pays" => Role::Pays,
        "subdivision" | "lieu-dit" => Role::Subdivision,
        _ => return None,
    })
}

#[derive(Debug)]
pub struct Lieu {
    pub libelle: String,
    /// commune, code, departement, region, pays, subdivision
    pub champs: [String; 6],
    pub latitude: Option<f64>,
    pub longitude: Option<f64>,
}

#[derive(Debug)]
pub struct Evenement {
    pub type_: String,
    pub valeur: String,
    pub date: String,
    pub lieu: Option<Lieu>,
    pub notes: Vec<String>,
    /// JSON : heure, nature, cause, ages, temoins, notes, sources, divers. Vide s'il n'y a rien.
    pub details: String,
}

#[derive(Debug, Default)]
pub struct Individu {
    pub nom: String,
    pub prenoms: String,
    pub surnom: String,
    pub sexe: &'static str,
    pub filiation: String,
    pub evenements: Vec<Evenement>,
    pub notes: Vec<String>,
    /// JSON : surnom, autres_noms, admin, notes, sources, divers.
    pub details: String,
    /// Famille d'enfant → filiation propre à ce lien (PEDI).
    pub liens: Vec<(String, String)>,
}

#[derive(Debug)]
pub struct Union {
    pub xref: String,
    /// Mari, femme ; vide si inconnu.
    pub conjoints: [String; 2],
    pub enfants: Vec<String>,
    pub evenements: Vec<Evenement>,
    /// JSON : admin, notes, sources, divers.
    pub details: String,
}

#[derive(Serialize)]
struct Temoin<'n> {
    xref: &'n str,
    role: &'n str,
    note: &'n str,
}

#[derive(Serialize)]
struct Citation<'n, 'a> {
    #[serde(skip_serializing_if = "str::is_empty")]
    source: &'n str,
    #[serde(skip_serializing_if = "str::is_empty")]
    page: &'n str,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    notes: Vec<&'n str>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    divers: Vec<&'n Noeud<'a>>,
}

#[derive(Default, Serialize)]
struct Ages<'n> {
    #[serde(rename = "", skip_serializing_if = "str::is_empty")]
    age: &'n str,
    #[serde(skip_serializing_if = "str::is_empty")]
    mari: &'n str,
    #[serde(skip_serializing_if = "str::is_empty")]
    femme: &'n str,
}

impl Ages<'_> {
    fn inconnus(&self) -> bool {
        self.age.is_empty() && self.mari.is_empty() && self.femme.is_empty()
    }
}

/// Ce qui n'a pas sa colonne, dans l'ordre où la base l'écrit.
#[derive(Default, Serialize)]
struct Details<'n, 'a> {
    #[serde(skip_serializing_if = "str::is_empty")]
    surnom: &'n str,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    autres_noms: Vec<String>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    admin: Vec<&'n Noeud<'a>>,
    #[serde(skip_serializing_if = "str::is_empty")]
    heure: &'n str,
    #[serde(skip_serializing_if = "str::is_empty")]
    nature: &'n str,
    #[serde(skip_serializing_if = "str::is_empty")]
    cause: &'n str,
    #[serde(skip_serializing_if = "Ages::inconnus")]
    ages: Ages<'n>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    temoins: Vec<Temoin<'n>>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    notes: Vec<&'n str>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    sources: Vec<Citation<'n, 'a>>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    divers: Vec<&'n Noeud<'a>>,
}

impl Details<'_, '_> {
    fn json(&self) -> Resultat<String> {
        let texte = serde_json::to_string(self)?;
        Ok(if texte == "{}" { String::new() } else { texte })
    }

    fn notes(&self) -> Vec<String> {
        self.notes.iter().map(|n| (*n).to_owned()).collect()
    }
}

/// Un par fichier : retient la forme des lieux annoncée par l'en-tête et compte les étiquettes sans rôle.
pub struct Interprete {
    forme_lieu: Vec<Option<Role>>,
    pub inconnues: Table<String, usize>,
    /// logiciel, version, date
    pub entete: Map<String, Value>,
}

struct Nom<'n> {
    nom: String,
    prenoms: String,
    surnom: &'n str,
}

fn filiation(brut: &str) -> String {
    let brut = brut.to_uppercase();
    match brut.as_str() {
        "LEGITIMATE_CHILD" | "BIRTH" | "" => "",
        "ADOPTED_CHILD" | "ADOPTED" => "adopté",
        "FOSTER" => "placé",
        "NATURAL_CHILD" => "naturel",
        "RECOGNIZED_CHILD" => "reconnu",
        "LEGITIMIZED_CHILD" => "légitimé",
        "ADULTEROUS_CHILD" => "adultérin",
        "STILLBORN_CHILD" => "mort-né",
        "RELATIONSHIP_UNKNOW" => "lien inconnu",
        _ => return brut.to_lowercase(),
    }
    .to_owned()
}

/// « N45.76 », « W1.55 » ou un nombre signé ; None s'il est illisible.
fn coordonnee(brut: &str) -> Option<f64> {
    let (signe, nombre) = match brut.chars().next()? {
        'N' | 'E' => (1.0, &brut[1..]),
        'S' | 'W' => (-1.0, &brut[1..]),
        _ => (1.0, brut),
    };
    let nombre = rogner(nombre);
    // « 1_000 » : un tiret bas entre deux chiffres se lit, comme dans les versions 1
    let lettres: Vec<char> = nombre.chars().collect();
    let separateur = |k: usize| k > 0 && lettres[k - 1].is_ascii_digit() && lettres.get(k + 1).is_some_and(char::is_ascii_digit);
    let nettoye: String = lettres.iter().enumerate().filter(|(k, c)| **c != '_' || !separateur(*k)).map(|(_, c)| c).collect();
    nettoye.parse::<f64>().ok().filter(|n| n.is_finite()).map(|n| signe * n)
}

fn age_de<'n>(enfants: &'n [Noeud<'_>], conjoint: &str) -> &'n str {
    enfant(enfants, conjoint).map_or("", |n| valeur(&n.enfants, "AGE"))
}

impl Default for Interprete {
    fn default() -> Self {
        Self { forme_lieu: FORME_DEFAUT.map(Some).to_vec(), inconnues: Table::default(), entete: Map::new() }
    }
}

impl Interprete {
    // --- en-tête et enregistrements annexes ---

    pub fn lire_entete(&mut self, enfants: &[Noeud]) {
        let logiciel = enfant(enfants, "SOUR").map_or_else(String::new, |s| {
            let nom = valeur(&s.enfants, "NAME");
            joindre([if nom.is_empty() { &s.valeur } else { nom }, valeur(&s.enfants, "VERS")].into_iter().filter(|m| !m.is_empty()), " ")
        });
        let version = enfant(enfants, "GEDC").map_or("", |g| valeur(&g.enfants, "VERS"));
        self.entete = [("logiciel", logiciel.as_str()), ("version", version), ("date", valeur(enfants, "DATE"))]
            .into_iter()
            .map(|(c, v)| (c.to_owned(), v.into()))
            .collect();
        let forme = enfant(enfants, "PLAC").map_or("", |l| valeur(&l.enfants, "FORM"));
        if !forme.is_empty() {
            self.forme_lieu = forme.split(',').map(|r| role_lieu(&rogner(r).to_lowercase())).collect();
        }
    }

    pub fn compter(&mut self, etiquette: &str) {
        match self.inconnues.get_mut(etiquette) {
            Some(n) => *n += 1,
            None => {
                self.inconnues.insert(etiquette.to_owned(), 1);
            }
        }
    }

    /// JSON d'un enregistrement SOUR.
    pub fn source(&mut self, enfants: &[Noeud]) -> Resultat<String> {
        const CONNUS: [(&str, &str); 5] = [("TITL", "titre"), ("ABBR", "abrege"), ("AUTH", "auteur"), ("PUBL", "publication"), ("TYPE", "nature")];
        let mut source: Map<String, Value> =
            CONNUS.into_iter().filter(|(e, _)| !valeur(enfants, e).is_empty()).map(|(e, nom)| (nom.to_owned(), valeur(enfants, e).into())).collect();
        let divers = self.sans_role("SOUR", enfants, &CONNUS.map(|(e, _)| e));
        if !divers.is_empty() {
            source.insert("divers".to_owned(), serde_json::to_value(divers)?);
        }
        Ok(if source.is_empty() { String::new() } else { serde_json::to_string(&source)? })
    }

    // --- personnes et unions ---

    pub fn individu(&mut self, enfants: &[Noeud]) -> Resultat<Individu> {
        let (mut i, mut details) = (Individu::default(), Details::default());
        for (rang, noeud) in enfants.iter().filter(|e| e.etiquette == "NAME").enumerate() {
            let nom = self.nom(noeud);
            if rang == 0 {
                (i.nom, i.prenoms, i.surnom, details.surnom) = (nom.nom, nom.prenoms, nom.surnom.to_owned(), nom.surnom);
            } else {
                details.autres_noms.push(joindre([nom.prenoms.as_str(), &nom.nom].into_iter().filter(|m| !m.is_empty()), " "));
            }
        }
        i.sexe = match valeur(enfants, "SEX").chars().next() {
            Some('M') => "M",
            Some('F') => "F",
            _ => "",
        };
        i.filiation = filiation(valeur(enfants, "_FIL"));
        for e in enfants.iter().filter(|e| e.etiquette == "FAMC") {
            i.liens.push((e.valeur.clone().into_owned(), filiation(valeur(&e.enfants, "PEDI"))));
            self.sans_role("INDI.FAMC", &e.enfants, &["PEDI"]);
        }
        i.evenements = self.commun(&mut details, "INDI", enfants, &["NAME", "SEX", "_FIL", "FAMC", "FAMS"])?;
        (i.notes, i.details) = (details.notes(), details.json()?);
        Ok(i)
    }

    pub fn union(&mut self, xref: &str, enfants: &[Noeud]) -> Resultat<Union> {
        let mut details = Details::default();
        let evenements = self.commun(&mut details, "FAM", enfants, &["HUSB", "WIFE", "CHIL"])?;
        Ok(Union {
            xref: xref.to_owned(),
            conjoints: ["HUSB", "WIFE"].map(|c| valeur(enfants, c).to_owned()),
            enfants: enfants.iter().filter(|e| e.etiquette == "CHIL").map(|e| rogner(&e.valeur).to_owned()).collect(),
            evenements,
            details: details.json()?,
        })
    }

    /// Événements d'une personne ou d'une union ; le reste va dans `details`.
    fn commun<'n, 'a>(
        &mut self,
        details: &mut Details<'n, 'a>,
        chemin: &str,
        enfants: &'n [Noeud<'a>],
        traites: &[&str],
    ) -> Resultat<Vec<Evenement>> {
        let (mut evenements, mut simples) = (Vec::new(), Vec::new());
        for e in enfants.iter().filter(|e| !traites.contains(&e.etiquette)) {
            let situe = || enfant(&e.enfants, "DATE").is_some() || enfant(&e.enfants, "PLAC").is_some();
            let ordinaire = !e.etiquette.starts_with('_') && !ANNEXES.contains(&e.etiquette) && !ADMIN.contains(&e.etiquette);
            if EVENEMENTS.contains(&e.etiquette) || ordinaire && situe() {
                evenements.push(self.evenement(chemin, e)?);
            } else if ADMIN.contains(&e.etiquette) {
                details.admin.push(e);
            } else {
                simples.push(e);
            }
        }
        self.annexes(details, chemin, simples, &[]);
        Ok(evenements)
    }

    /// Sous-étiquettes si elles existent, sinon « Prénoms /NOM/ ».
    fn nom<'n>(&mut self, noeud: &'n Noeud) -> Nom<'n> {
        let (avant, suite) = noeud.valeur.split_once('/').unwrap_or((&noeud.valeur, ""));
        let entre = suite.split('/').next().unwrap_or_default();
        let ou = |etiquette, defaut| match valeur(&noeud.enfants, etiquette) {
            "" => defaut,
            v => v,
        };
        let (prenoms, nom, particule) = (ou("GIVN", avant), ou("SURN", entre), valeur(&noeud.enfants, "SPFX"));
        let nom = if !particule.is_empty() && !nom.to_lowercase().starts_with(&particule.to_lowercase()) {
            format!("{particule} {nom}")
        } else {
            nom.to_owned()
        };
        self.sans_role("INDI.NAME", &noeud.enfants, &["GIVN", "SURN", "SPFX", "NICK", "NPFX", "NSFX", "TYPE"]);
        Nom { nom: resserrer(&nom), prenoms: joindre(prenoms.split(',').flat_map(mots), " "), surnom: valeur(&noeud.enfants, "NICK") }
    }

    fn evenement(&mut self, chemin: &str, noeud: &Noeud) -> Resultat<Evenement> {
        let (chemin, enfants) = (format!("{chemin}.{}", noeud.etiquette), &noeud.enfants);
        let mut details = Details::default();
        let mut date = String::new();
        if let Some(d) = enfant(enfants, "DATE") {
            date = match rogner(&d.valeur) {
                "" => valeur(&d.enfants, "PHRASE"),
                v => v,
            }
            .to_owned();
            details.heure = valeur(&d.enfants, "TIME");
            self.sans_role(&format!("{chemin}.DATE"), &d.enfants, &["TIME", "PHRASE"]);
        }
        let lieu = enfant(enfants, "PLAC").filter(|l| !l.valeur.trim_matches([' ', ',']).is_empty()).map(|l| {
            self.sans_role(&format!("{chemin}.PLAC"), &l.enfants, &["MAP"]);
            self.lieu(l)
        });
        details.nature = valeur(enfants, "TYPE");
        details.cause = valeur(enfants, "CAUS");
        details.ages = Ages { age: valeur(enfants, "AGE"), mari: age_de(enfants, "HUSB"), femme: age_de(enfants, "WIFE") };
        for t in enfants.iter().filter(|e| e.etiquette == "ASSO") {
            let role = match valeur(&t.enfants, "ROLE") {
                "" => valeur(&t.enfants, "RELA"),
                r => r,
            };
            details.temoins.push(Temoin { xref: rogner(&t.valeur), role, note: valeur(&t.enfants, "NOTE") });
        }
        self.annexes(&mut details, &chemin, enfants, &["DATE", "PLAC", "TYPE", "CAUS", "AGE", "HUSB", "WIFE", "ASSO"]);
        let texte = rogner(&noeud.valeur);
        Ok(Evenement {
            type_: if noeud.etiquette == "CHR" { "BAPM" } else { noeud.etiquette }.to_owned(),
            valeur: if texte == "Y" { "" } else { texte }.to_owned(),
            date,
            lieu,
            notes: details.notes(),
            details: details.json()?,
        })
    }

    fn lieu(&self, noeud: &Noeud) -> Lieu {
        let mut champs: [String; 6] = Default::default();
        for (role, champ) in self.forme_lieu.iter().zip(noeud.valeur.split(',')) {
            if let Some(role) = role {
                champs[*role as usize] = rogner(champ).to_owned();
            }
        }
        let carte = enfant(&noeud.enfants, "MAP");
        let lire = |etiquette| carte.and_then(|c| coordonnee(valeur(&c.enfants, etiquette)));
        Lieu { libelle: rogner(&noeud.valeur).to_owned(), champs, latitude: lire("LATI"), longitude: lire("LONG") }
    }

    // --- notes, sources, étiquettes sans rôle ---

    /// Notes et sources ; une référence « @N1@ » est gardée telle quelle et résolue à la lecture de la fiche.
    fn annexes<'n, 'a: 'n>(
        &mut self,
        details: &mut Details<'n, 'a>,
        chemin: &str,
        enfants: impl IntoIterator<Item = &'n Noeud<'a>>,
        traites: &[&str],
    ) {
        let mut reste = Vec::new();
        for e in enfants {
            match e.etiquette {
                "NOTE" | "SNOTE" => details.notes.extend(Some(rogner(&e.valeur)).filter(|n| !n.is_empty())),
                "SOUR" => {
                    let divers = self.sans_role(&format!("{chemin}.SOUR"), &e.enfants, &["PAGE", "NOTE"]);
                    let notes = e.enfants.iter().filter(|n| n.etiquette == "NOTE").map(|n| &*n.valeur).collect();
                    details.sources.push(Citation { source: rogner(&e.valeur), page: valeur(&e.enfants, "PAGE"), notes, divers });
                }
                _ => reste.push(e),
            }
        }
        details.divers.extend(self.sans_role(chemin, reste, traites));
    }

    /// Étiquettes qu'on ne sait pas ranger, comptées au passage.
    fn sans_role<'n, 'a: 'n>(&mut self, chemin: &str, enfants: impl IntoIterator<Item = &'n Noeud<'a>>, traites: &[&str]) -> Vec<&'n Noeud<'a>> {
        let divers: Vec<_> = enfants.into_iter().filter(|e| !traites.contains(&e.etiquette)).collect();
        for e in &divers {
            self.compter(&format!("{chemin}.{}", e.etiquette));
        }
        divers
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::gedcom::lecture::enregistrements;

    fn individu(corps: &str) -> (Individu, Interprete) {
        let (texte, mut interprete, mut lu) = (format!("0 HEAD\n0 @I1@ INDI\n{corps}\n0 TRLR"), Interprete::default(), None);
        enregistrements(&texte, |e| {
            if e.noeud.etiquette == "INDI" {
                lu = Some(interprete.individu(&e.noeud.enfants)?);
            }
            Ok(())
        })
        .unwrap();
        (lu.unwrap(), interprete)
    }

    #[test]
    fn noms_et_particule() {
        let (i, _) = individu("1 NAME Jean, Marie /X/\n2 SURN Fay\n2 SPFX de la\n2 NICK Jeannot\n1 NAME Jo /Autre/");
        assert_eq!((i.prenoms.as_str(), i.nom.as_str()), ("Jean Marie", "de la Fay"));
        assert_eq!(i.details, r#"{"surnom":"Jeannot","autres_noms":["Jo Autre"]}"#);
    }

    #[test]
    fn evenement_complet() {
        let (i, interprete) = individu(
            "1 CHR Y\n2 DATE 3 MAR 1850\n3 TIME 10:30\n2 PLAC Lyon, 69000, Rhône, , France\n3 MAP\n4 LATI N45.76\n4 LONG W4.84\n2 ASSO @I2@\n3 RELA parrain\n2 SOUR @S1@\n3 PAGE 4\n3 QUAY 3\n2 _X y",
        );
        let e = &i.evenements[0];
        assert_eq!((e.type_.as_str(), e.valeur.as_str(), e.date.as_str()), ("BAPM", "", "3 MAR 1850"));
        let lieu = e.lieu.as_ref().unwrap();
        assert_eq!((lieu.champs[0].as_str(), lieu.champs[4].as_str(), lieu.latitude, lieu.longitude), ("Lyon", "France", Some(45.76), Some(-4.84)));
        assert_eq!(
            e.details,
            r#"{"heure":"10:30","temoins":[{"xref":"@I2@","role":"parrain","note":""}],"sources":[{"source":"@S1@","page":"4","divers":[["QUAY","3",[]]]}],"divers":[["_X","y",[]]]}"#
        );
        assert_eq!(interprete.inconnues.keys().collect::<Vec<_>>(), ["INDI.CHR.SOUR.QUAY", "INDI.CHR._X"]);
    }

    #[test]
    fn coordonnees_illisibles() {
        assert_eq!(coordonnee("N 45.5"), Some(45.5));
        assert_eq!(coordonnee("-1.5"), Some(-1.5));
        for faux in ["", "nord", "Nabc", "Nnan", "inf", "N1__0"] {
            assert_eq!(coordonnee(faux), None, "{faux}");
        }
    }
}
