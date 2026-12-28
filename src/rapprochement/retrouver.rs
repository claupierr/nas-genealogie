//! Retrouver, dans une nouvelle base, les personnes désignées par les choix de l'utilisateur, même si l'export les a renumérotées.

use super::identite::{Identite, Identites, Jours, comparer};
use crate::tables::{Ensemble, Id, Table};

/// Même identifiant et identité compatible.
const SCORE_MEME_XREF: i64 = 4;
/// Autre identifiant : il faut davantage qu'un nom.
const SCORE_AUTRE_XREF: i64 = 6;
/// Avance exigée sur le deuxième candidat.
const MARGE: i64 = 2;
const CANDIDATS_MAX: usize = 5;

/// Personne citée par un choix : sa fiche d'alors et son identité.
pub struct Designee {
    pub reference: Id,
    pub fichier: i64,
    pub xref: String,
    pub identite: Identite,
}

#[derive(Debug, PartialEq)]
pub enum Resolution {
    Sure(Id),
    /// À soumettre à l'utilisateur, avec les fiches possibles.
    Douteuse(Vec<Id>),
    /// Son fichier n'est pas dans la base.
    Absente,
}

impl Resolution {
    pub fn individu(&self) -> Option<Id> {
        if let Self::Sure(i) = self { Some(*i) } else { None }
    }

    pub fn etat(&self) -> &'static str {
        match self {
            Self::Sure(_) => "sure",
            Self::Douteuse(_) => "douteuse",
            Self::Absente => "absente",
        }
    }
}

pub fn retrouver(identites: &Identites, designees: &[Designee]) -> Table<Id, Resolution> {
    if designees.is_empty() {
        return Table::default();
    }
    let mut par_xref: Table<(i64, &str), Id> = Table::default();
    let mut par_nom: Table<(i64, &str, &str), Vec<Id>> = Table::default();
    let mut par_naissance: Table<(i64, &Jours), Vec<Id>> = Table::default();
    for (i, (fichier, xref)) in &identites.fiches {
        par_xref.insert((*fichier, xref), *i);
        let noms = &identites.noms[i];
        par_nom.entry((*fichier, &noms.nom, &noms.prenoms)).or_default().push(*i);
        if let Some(naissance) = identites.naissance(*i) {
            par_naissance.entry((*fichier, naissance)).or_default().push(*i);
        }
    }
    let fichiers: Ensemble<i64> = par_xref.keys().map(|(f, _)| *f).collect();
    let resoudre = |d: &Designee| {
        if !fichiers.contains(&d.fichier) {
            return Resolution::Absente;
        }
        let xref = d.xref.split(' ').next().unwrap_or_default(); // un choix perdu porte un identifiant marqué (stockage/choix)
        let meme_fiche = par_xref.get(&(d.fichier, xref)).copied();
        let mut possibles: Ensemble<Id> =
            par_nom.get(&(d.fichier, d.identite.nom.as_str(), d.identite.prenoms.as_str())).into_iter().flatten().copied().collect();
        possibles.extend(meme_fiche);
        if let Some(naissance) = &d.identite.naissance {
            possibles.extend(par_naissance.get(&(d.fichier, naissance)).into_iter().flatten());
        }
        let mut notes: Vec<(i64, Id)> = possibles
            .into_iter()
            .filter_map(|i| comparer(&d.identite, &identites.de(i)).map(|c| (c.score + i64::from(Some(i) == meme_fiche), i)))
            .collect();
        notes.sort_unstable_by_key(|(score, i)| (-score, *i));
        trancher(&notes, meme_fiche)
    };
    designees.iter().map(|d| (d.reference, resoudre(d))).collect()
}

/// `notes` : (score, individu), du plus ressemblant au moins ressemblant.
fn trancher(notes: &[(i64, Id)], meme_fiche: Option<Id>) -> Resolution {
    if let Some(&(score, meilleur)) = notes.first() {
        // à identités égales, le même identifiant départage (le point de plus donné plus haut)
        let avance = notes.get(1).map_or(MARGE, |(second, _)| score - second);
        let meme = Some(meilleur) == meme_fiche && score > SCORE_MEME_XREF && avance >= 1;
        if meme || score >= SCORE_AUTRE_XREF && avance >= MARGE {
            return Resolution::Sure(meilleur);
        }
    }
    Resolution::Douteuse(notes.iter().take(CANDIDATS_MAX).filter(|(score, _)| *score > 0).map(|(_, i)| *i).collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn trancher_demande_une_avance() {
        assert_eq!(trancher(&[(8, 1), (6, 2)], None), Resolution::Sure(1));
        assert_eq!(trancher(&[(8, 1), (7, 2)], None), Resolution::Douteuse(vec![1, 2]));
        assert_eq!(trancher(&[(8, 1), (7, 2)], Some(1)), Resolution::Sure(1));
        assert_eq!(trancher(&[(5, 1)], None), Resolution::Douteuse(vec![1]));
        assert_eq!(trancher(&[(-1, 1)], Some(1)), Resolution::Douteuse(vec![]));
    }
}
