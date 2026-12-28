//! Ce qui change d'une base à la suivante : personnes ajoutées, modifiées, disparues. Une simple renumérotation ne compte pas.

use std::hash::Hash;

use rusqlite::Connection;
use serde::Serialize;

use crate::erreur::Resultat;
use crate::tables::Table;

/// Au-delà, l'export est probablement incomplet : confirmation demandée.
const SEUIL_DISPARITION: f64 = 0.10;

#[derive(Serialize)]
pub struct Bilan {
    fichier: i64,
    nom: String,
    avant: usize,
    apres: usize,
    ajoutees: usize,
    modifiees: usize,
    disparues: usize,
    pub suspect: bool,
}

struct Fiche {
    /// Nom, prénoms, date de naissance telle qu'écrite.
    identite: (String, String, Option<String>),
    /// Du contenu.
    empreinte: String,
}

/// Identifiant dans le fichier → fiche.
fn fiches(connexion: &Connection, fichier: i64) -> Resultat<Table<String, Fiche>> {
    let requete = "SELECT xref, nom, prenoms, (SELECT date FROM evenements WHERE individu = individus.id AND type IN ('BIRT', 'BAPM') AND date <> '' \
                   ORDER BY type = 'BAPM' LIMIT 1), empreinte FROM individus WHERE fichier = ?1 ORDER BY id";
    let lire = |l: &rusqlite::Row| Ok((l.get(0)?, Fiche { identite: (l.get(1)?, l.get(2)?, l.get(3)?), empreinte: l.get(4)? }));
    Ok(connexion.prepare(requete)?.query_map([fichier], lire)?.collect::<Result<_, _>>()?)
}

/// Bilan par fichier présent dans l'une ou l'autre base.
pub fn comparer(ancienne: &Connection, nouvelle: &Connection) -> Resultat<Vec<Bilan>> {
    let mut noms: Table<i64, String> = Table::default();
    for base in [ancienne, nouvelle] {
        for lu in base.prepare("SELECT id, nom FROM fichiers")?.query_map([], |l| Ok((l.get(0)?, l.get(1)?)))? {
            let (fichier, nom) = lu?;
            noms.insert(fichier, nom);
        }
    }
    noms.sort_unstable_keys();
    noms.into_iter().map(|(fichier, nom)| Ok(bilan(fichier, nom, &fiches(ancienne, fichier)?, &fiches(nouvelle, fichier)?))).collect()
}

/// Retire de chaque côté les fiches de même marque, une pour une ; rend leur nombre.
fn apparier<'f, C: Hash + Eq>(avant: &mut Vec<&'f Fiche>, apres: &mut Vec<&'f Fiche>, marque: impl Fn(&'f Fiche) -> C) -> usize {
    let mut libres: Table<C, usize> = Table::default();
    for f in &*apres {
        *libres.entry(marque(f)).or_default() += 1;
    }
    let mut prises: Table<C, usize> = Table::default();
    let total = avant.len();
    avant.retain(|f| match libres.get_mut(&marque(f)) {
        Some(n) if *n > 0 => {
            *n -= 1;
            *prises.entry(marque(f)).or_default() += 1;
            false
        }
        _ => true,
    });
    apres.retain(|f| match prises.get_mut(&marque(f)) {
        Some(n) if *n > 0 => {
            *n -= 1;
            false
        }
        _ => true,
    });
    total - avant.len()
}

fn bilan(fichier: i64, nom: String, avant: &Table<String, Fiche>, apres: &Table<String, Fiche>) -> Bilan {
    let mut modifiees = 0;
    let (mut reste_avant, mut reste_apres) = (Vec::new(), Vec::new());
    for (xref, fiche) in avant {
        let autre = apres.get(xref);
        // même identifiant : même fiche si au moins le nom complet ou la naissance n'a pas bougé
        let meme = autre.filter(|a| {
            let ((nom, prenoms, naissance), (n, p, d)) = (&fiche.identite, &a.identite);
            (nom, prenoms) == (n, p) || naissance.as_ref().is_some_and(|x| !x.is_empty() && Some(x) == d.as_ref())
        });
        match meme {
            Some(a) => modifiees += usize::from(a.empreinte != fiche.empreinte),
            None => {
                reste_avant.push(fiche);
                reste_apres.extend(autre);
            }
        }
    }
    reste_apres.extend(apres.iter().filter(|(xref, _)| !avant.contains_key(*xref)).map(|(_, f)| f));
    // fiches renumérotées : d'abord même contenu, puis même identité
    apparier(&mut reste_avant, &mut reste_apres, |f| &f.empreinte);
    modifiees += apparier(&mut reste_avant, &mut reste_apres, |f| &f.identite);
    let disparues = reste_avant.len();
    Bilan {
        fichier,
        nom,
        avant: avant.len(),
        apres: apres.len(),
        ajoutees: reste_apres.len(),
        modifiees,
        disparues,
        suspect: !apres.is_empty() && disparues as f64 > SEUIL_DISPARITION * avant.len() as f64,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fiches(liste: &[(&str, &str, &str)]) -> Table<String, Fiche> {
        liste
            .iter()
            .map(|(x, nom, e)| (x.to_string(), Fiche { identite: (nom.to_string(), String::new(), None), empreinte: e.to_string() }))
            .collect()
    }

    #[test]
    fn une_renumerotation_ne_compte_pas() {
        let avant = fiches(&[("1", "A", "a"), ("2", "B", "b"), ("3", "C", "c"), ("4", "D", "d")]);
        let apres = fiches(&[("2", "A", "a"), ("3", "B", "b2"), ("4", "D", "d2"), ("5", "E", "e")]);
        let b = bilan(1, String::new(), &avant, &apres);
        assert_eq!((b.ajoutees, b.modifiees, b.disparues, b.suspect), (1, 2, 1, true));
    }
}
