//! Réunion des fiches fusionnées en une personne : regroupement, valeurs affichées, désaccords entre fichiers.

use rusqlite::{Connection, Row};

use crate::erreur::Resultat;
use crate::gedcom::dates::{self, Precision};
use crate::tables::{Id, Table};

/// Champ dont l'utilisateur peut choisir la valeur (nom, prenoms, sexe, BIRT…) → individu dont la valeur est retenue.
pub type Retenues = Table<String, Id>;

/// Événement réduit à ce que l'arbre et les calculs utilisent.
pub struct Fait {
    date: String,
    debut: Option<String>,
    fin: Option<String>,
    precision: Precision,
    commune: String,
}

impl Fait {
    fn annee(&self) -> Option<i64> {
        dates::annee(self.debut.as_deref(), self.fin.as_deref(), self.precision)
    }
}

pub struct Membre {
    pub individu: Id,
    pub fichier: i64,
    pub xref: String,
    pub nom: String,
    pub prenoms: String,
    pub sexe: String,
    /// BIRT, BAPM, DEAT, BURI, CREM : le premier de chaque type.
    faits: Table<String, Fait>,
}

/// Personne affichée.
#[derive(Debug, Default)]
pub struct Personne {
    /// Adresse dans les pages : « 2-I12 » (fichier, identifiant sans @).
    pub reference: String,
    pub nom: String,
    pub prenoms: String,
    pub sexe: String,
    pub naissance: Option<i64>,
    pub signe_naissance: &'static str,
    pub lieu_naissance: String,
    pub deces: Option<i64>,
    pub signe_deces: &'static str,
    pub deces_connu: bool,
}

/// Couple de personnes, après réunion.
pub struct Union {
    pub id: Id,
    pub pere: Option<Id>,
    pub mere: Option<Id>,
    pub annee: Option<i64>,
}

/// Individu → plus petit individu de son groupe. Une fusion est transitive (A = B et B = C : une seule personne).
pub fn regrouper(individus: impl Iterator<Item = Id>, paires: &[(Id, Id)]) -> Table<Id, Id> {
    let mut chef: Table<Id, Id> = individus.map(|i| (i, i)).collect();
    fn racine(chef: &mut Table<Id, Id>, mut i: Id) -> Id {
        while chef[&i] != i {
            let suivant = chef[&chef[&i]];
            chef[&i] = suivant;
            i = suivant;
        }
        i
    }
    for (a, b) in paires {
        let (a, b) = (racine(&mut chef, *a), racine(&mut chef, *b));
        chef[&a.max(b)] = a.min(b);
    }
    let individus: Vec<Id> = chef.keys().copied().collect();
    individus.into_iter().map(|i| (i, racine(&mut chef, i))).collect()
}

pub fn reference(fichier: i64, xref: &str) -> String {
    format!("{fichier}-{}", xref.trim_matches('@'))
}

/// Valeur du fichier retenu par l'utilisateur pour ce champ, sinon la première valeur donnée, dans l'ordre des fichiers.
fn choisir<'m, T>(membres: &[&'m Membre], retenues: &Retenues, champ: &str, lire: impl Fn(&'m Membre) -> Option<T>) -> Option<T> {
    let retenu = retenues.get(champ);
    let premiers = membres.iter().filter(|m| Some(&m.individu) == retenu);
    premiers.chain(membres.iter().filter(|m| Some(&m.individu) != retenu)).find_map(|m| lire(m))
}

/// Année et signe ; le baptême ou l'inhumation ne remplacent la date que si elle manque ou n'est qu'une borne.
fn annee(principal: Option<&Fait>, substitut: Option<&Fait>, signe_substitut: &'static str) -> (Option<i64>, &'static str) {
    for (fait, signe) in [(principal, ""), (substitut, signe_substitut)] {
        if let Some(f) = fait.filter(|f| f.precision.connue()) {
            return (f.annee(), if signe.is_empty() { f.precision.signe() } else { signe });
        }
    }
    let borne = [principal, substitut].into_iter().flatten().find(|f| matches!(f.precision, Precision::Avant | Precision::Apres));
    borne.map_or((None, ""), |f| (f.annee(), f.precision.signe()))
}

pub fn composer(membres: &[&Membre], retenues: &Retenues) -> Personne {
    let texte = |champ, lire: fn(&Membre) -> &String| {
        choisir(membres, retenues, champ, |m| Some(lire(m)).filter(|v| !v.is_empty())).cloned().unwrap_or_default()
    };
    let fait = |type_: &str| choisir(membres, retenues, type_, |m| m.faits.get(type_).filter(|f| !f.date.is_empty() || !f.commune.is_empty()));
    let (ne, baptise, mort, inhume) = (fait("BIRT"), fait("BAPM"), fait("DEAT"), fait("BURI"));
    let (naissance, signe_naissance) = annee(ne, baptise, "b");
    let (deces, signe_deces) = annee(mort, inhume, "i");
    Personne {
        reference: reference(membres[0].fichier, &membres[0].xref),
        nom: texte("nom", |m| &m.nom),
        prenoms: texte("prenoms", |m| &m.prenoms),
        sexe: texte("sexe", |m| &m.sexe),
        naissance,
        signe_naissance,
        lieu_naissance: [ne, baptise].into_iter().flatten().map(|f| &f.commune).find(|c| !c.is_empty()).cloned().unwrap_or_default(),
        deces,
        signe_deces,
        deces_connu: membres.iter().any(|m| ["DEAT", "BURI", "CREM"].iter().any(|t| m.faits.contains_key(*t))),
    }
}

/// Individus de la base (ou d'une seule personne), avec leurs dates et lieux de naissance et de décès.
pub fn lire_membres(connexion: &Connection, personne: Option<Id>) -> Resultat<Table<Id, Membre>> {
    let filtre = if personne.is_some() { "individus.personne = ?1" } else { "?1 IS NULL" };
    let mut membres: Table<Id, Membre> = Table::default();
    let lire = |l: &Row| {
        let membre = Membre {
            individu: l.get(0)?,
            fichier: l.get(1)?,
            xref: l.get(2)?,
            nom: l.get(3)?,
            prenoms: l.get(4)?,
            sexe: l.get(5)?,
            faits: Table::default(),
        };
        Ok::<_, rusqlite::Error>((membre.individu, membre))
    };
    for lu in connexion
        .prepare(&format!("SELECT id, fichier, xref, nom, prenoms, sexe FROM individus WHERE {filtre} ORDER BY id"))?
        .query_map([personne], lire)?
    {
        let (individu, membre) = lu?;
        membres.insert(individu, membre);
    }
    let mut demande = connexion.prepare(&format!(
        "SELECT individu, type, date, debut, fin, precision, COALESCE(commune, '') FROM evenements LEFT JOIN lieux ON lieux.id = lieu \
         JOIN individus ON individus.id = individu WHERE {filtre} AND type IN ('BIRT', 'BAPM', 'DEAT', 'BURI', 'CREM') ORDER BY evenements.id"
    ))?;
    let mut lignes = demande.query([personne])?;
    while let Some(l) = lignes.next()? {
        let fait =
            Fait { date: l.get(2)?, debut: l.get(3)?, fin: l.get(4)?, precision: Precision::lire(l.get_ref(5)?.as_str()?), commune: l.get(6)? };
        membres[&l.get::<_, Id>(0)?].faits.entry(l.get(1)?).or_insert(fait);
    }
    Ok(membres)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::gedcom::dates::interpreter;

    fn membre(individu: Id, prenoms: &str, faits: &[(&str, &str, &str)]) -> Membre {
        let faits = faits.iter().map(|(type_, date, commune)| {
            let b = interpreter(date);
            (type_.to_string(), Fait { date: date.to_string(), debut: b.debut, fin: b.fin, precision: b.precision, commune: commune.to_string() })
        });
        Membre {
            individu,
            fichier: individu,
            xref: format!("@I{individu}@"),
            nom: "X".into(),
            prenoms: prenoms.into(),
            sexe: String::new(),
            faits: faits.collect(),
        }
    }

    #[test]
    fn une_fusion_est_transitive() {
        let groupes = regrouper(1..=5, &[(4, 5), (5, 2)]);
        assert_eq!(groupes.into_values().collect::<Vec<_>>(), [1, 2, 3, 2, 2]);
    }

    #[test]
    fn valeur_retenue_et_date_de_substitution() {
        let (a, b) = (membre(1, "Jean", &[("BIRT", "BEF 1700", "Lyon"), ("BAPM", "3 MAR 1698", "")]), membre(2, "Jehan", &[("DEAT", "", "")]));
        let p = composer(&[&a, &b], &Table::from_iter([("prenoms".to_owned(), 2)]));
        assert_eq!((p.reference.as_str(), p.prenoms.as_str(), p.naissance, p.signe_naissance), ("1-I1", "Jehan", Some(1698), "b"));
        assert_eq!((p.lieu_naissance.as_str(), p.deces, p.deces_connu), ("Lyon", None, true));
    }
}
