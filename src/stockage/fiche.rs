//! Fiche complète d'une personne : tout ce que les fichiers en disent, notes, sources et témoins compris.

use rusqlite::types::Value as Valeur;
use rusqlite::{Connection, OptionalExtension, Row};
use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::consultation::{Carte, cartes};
use super::graphe::{Communs, Foyer, enfants_une_fois};
use crate::erreur::Resultat;
use crate::gedcom::dates::en_francais;
use crate::tables::{Ensemble, Id, Table};
use crate::texte::{joindre, rogner};

/// Colonne `details` d'un individu ou d'un événement (gedcom/interpretation).
#[derive(Default, Deserialize)]
#[serde(default)]
struct Details {
    surnom: String,
    autres_noms: Vec<String>,
    heure: String,
    nature: String,
    cause: String,
    ages: Table<String, String>,
    temoins: Vec<Temoin>,
    notes: Vec<String>,
    sources: Vec<Citation>,
    divers: Vec<(String, String, Vec<(String, String, Value)>)>,
}

impl Details {
    fn lire(texte: &str) -> Resultat<Self> {
        Ok(if texte.is_empty() { Self::default() } else { serde_json::from_str(texte)? })
    }
}

#[derive(Deserialize)]
struct Temoin {
    xref: String,
    role: String,
    note: String,
}

#[derive(Default, Deserialize)]
#[serde(default)]
struct Citation {
    source: String,
    page: String,
    notes: Vec<String>,
}

#[derive(Serialize)]
struct Lien {
    #[serde(flatten)]
    carte: Carte,
    #[serde(skip_serializing_if = "Option::is_none")]
    filiation: Option<String>,
}

#[derive(Serialize)]
struct Divers {
    etiquette: String,
    valeur: String,
}

#[derive(Serialize)]
struct FicheLue {
    fichier: i64,
    xref: String,
    individu: Id,
    nom: String,
    prenoms: String,
    sexe: String,
    filiation: String,
    surnom: String,
    autres_noms: Vec<String>,
    /// Champs dont l'utilisateur a retenu la valeur.
    retenus: Vec<String>,
    notes: Vec<String>,
    sources: Vec<String>,
    divers: Vec<Divers>,
}

#[derive(Clone, Serialize)]
struct LieuDit {
    commune: String,
    code: String,
    departement: String,
    pays: String,
    subdivision: String,
}

#[derive(Serialize)]
struct TemoinDit {
    role: String,
    note: String,
    personne: Option<Carte>,
}

#[derive(Serialize)]
struct EvenementDit {
    #[serde(rename = "type")]
    type_: String,
    valeur: String,
    fichier: i64,
    couple: Option<Id>,
    date: String,
    date_origine: String,
    /// Pour classer.
    ordre: String,
    lieu: Option<LieuDit>,
    heure: String,
    nature: String,
    cause: String,
    ages: Table<String, String>,
    temoins: Vec<TemoinDit>,
    notes: Vec<String>,
    sources: Vec<String>,
}

#[derive(Serialize)]
struct Parents {
    pere: Option<Carte>,
    mere: Option<Carte>,
    filiation: String,
}

#[derive(Serialize)]
struct Union {
    id: Id,
    conjoint: Option<Carte>,
    enfants: Vec<Lien>,
}

#[derive(Serialize)]
struct Frere {
    #[serde(flatten)]
    carte: Carte,
    communs: Communs,
}

#[derive(Serialize)]
pub struct Fiche {
    #[serde(flatten)]
    carte: Carte,
    fiches: Vec<FicheLue>,
    evenements: Vec<EvenementDit>,
    parents: Vec<Parents>,
    unions: Vec<Union>,
    fratrie: Vec<Frere>,
}

struct Evenement {
    couple: Option<Id>,
    fichier: i64,
    type_: String,
    valeur: String,
    date: String,
    ordre: String,
    lieu: Option<Id>,
    details: Details,
}

struct CoupleParental {
    pere: Option<Id>,
    mere: Option<Id>,
    filiation: String,
}

fn lister<T>(
    connexion: &Connection,
    requete: &str,
    parametres: impl rusqlite::Params,
    ligne: impl FnMut(&Row) -> rusqlite::Result<T>,
) -> Resultat<Vec<T>> {
    Ok(connexion.prepare_cached(requete)?.query_map(parametres, ligne)?.collect::<Result<_, _>>()?)
}

/// Événements de ses fiches, puis de ses unions.
fn evenements(connexion: &Connection, personne: Id) -> Resultat<Vec<Evenement>> {
    const CHAMPS: &str = "e.type, e.valeur, e.date, COALESCE(e.debut, e.fin, ''), e.lieu, e.details";
    let requetes = [
        format!("SELECT NULL, i.fichier, {CHAMPS} FROM evenements e JOIN individus i ON i.id = e.individu WHERE i.personne = ?1 ORDER BY e.id"),
        format!(
            "SELECT u.couple, u.fichier, {CHAMPS} FROM evenements e JOIN unions u ON u.id = e.union_id \
             WHERE u.couple IN (SELECT id FROM couples WHERE pere = ?1 OR mere = ?1) ORDER BY e.id"
        ),
    ];
    let mut lus = Vec::new();
    for requete in requetes {
        let mut demande = connexion.prepare(&requete)?;
        let mut lignes = demande.query([personne])?;
        while let Some(l) = lignes.next()? {
            lus.push(Evenement {
                couple: l.get(0)?,
                fichier: l.get(1)?,
                type_: l.get(2)?,
                valeur: l.get(3)?,
                date: l.get(4)?,
                ordre: l.get(5)?,
                lieu: l.get(6)?,
                details: Details::lire(l.get_ref(7)?.as_str()?)?,
            });
        }
    }
    Ok(lus)
}

/// (fichier, identifiant) → personne, pour les témoins cités dans ces événements.
fn temoins(connexion: &Connection, evenements: &[Evenement]) -> Resultat<Table<(i64, String), Id>> {
    let cites: Ensemble<(i64, &str)> = evenements.iter().flat_map(|e| e.details.temoins.iter().map(|t| (e.fichier, t.xref.as_str()))).collect();
    let mut trouves = Table::default();
    for (fichier, xref) in cites {
        let personne =
            connexion.query_row("SELECT personne FROM individus WHERE fichier = ?1 AND xref = ?2", (fichier, xref), |l| l.get(0)).optional()?;
        trouves.extend(personne.map(|p: Id| ((fichier, xref.to_owned()), p)));
    }
    Ok(trouves)
}

fn lieux(connexion: &Connection, evenements: &[Evenement]) -> Resultat<Table<Id, LieuDit>> {
    let cites: Ensemble<Id> = evenements.iter().filter_map(|e| e.lieu).collect();
    let requete = "SELECT id, commune, code, departement, pays, subdivision FROM lieux WHERE id IN (SELECT value FROM json_each(?1))";
    let lire =
        |l: &Row| Ok((l.get(0)?, LieuDit { commune: l.get(1)?, code: l.get(2)?, departement: l.get(3)?, pays: l.get(4)?, subdivision: l.get(5)? }));
    Ok(lister(connexion, requete, [serde_json::to_string(&cites)?], lire)?.into_iter().collect())
}

/// Couples de parents, sans ceux qu'un autre répète : mêmes parents connus ou davantage, même filiation ou plus précise. Deux fichiers peuvent
/// donner chacun leur couple au même enfant.
fn sans_repetition(couples: Vec<CoupleParental>) -> Vec<CoupleParental> {
    let connus: Vec<(Ensemble<Id>, String)> =
        couples.iter().map(|c| ([c.pere, c.mere].into_iter().flatten().collect(), c.filiation.clone())).collect();
    let repete = |k: usize| {
        let (parents, filiation) = &connus[k];
        connus.iter().enumerate().any(|(j, (autres, f))| {
            j != k
                && (filiation.is_empty() || filiation == f)
                && parents.is_subset(autres)
                && (parents.len() < autres.len() || filiation != f || j < k)
        })
    };
    couples.into_iter().enumerate().filter(|(k, _)| !repete(*k)).map(|(_, c)| c).collect()
}

/// Étiquettes propres au logiciel d'origine, telles quelles.
fn aplatir(noeuds: Vec<(String, String, Vec<(String, String, Value)>)>) -> Vec<Divers> {
    let aplatir = |(etiquette, valeur, enfants): (String, String, Vec<(String, String, Value)>)| {
        let suite: Vec<String> = enfants.iter().map(|(e, v, _)| rogner(&format!("{e} {v}")).to_owned()).collect();
        let valeur = joindre(std::iter::once(valeur.as_str()).chain(suite.iter().map(String::as_str)).filter(|m| !m.is_empty()), " ");
        Divers { etiquette, valeur }
    };
    noeuds.into_iter().map(aplatir).collect()
}

/// Notes et sources, directes ou par référence (« @S12@ ») à un enregistrement du même fichier.
struct Textes<'c> {
    connexion: &'c Connection,
}

impl Textes<'_> {
    /// Premier de ces champs qui ne soit pas vide.
    fn champ(&self, fichier: i64, xref: &str, champs: &[&str]) -> Resultat<Option<String>> {
        let contenu: Option<String> = self
            .connexion
            .prepare_cached("SELECT contenu FROM textes WHERE fichier = ?1 AND xref = ?2")?
            .query_row((fichier, xref), |l| l.get(0))
            .optional()?;
        let Some(contenu) = contenu.filter(|c| !c.is_empty()) else { return Ok(None) };
        let lu: Value = serde_json::from_str(&contenu)?;
        Ok(champs.iter().filter_map(|c| lu.get(c)?.as_str()).find(|v| !v.is_empty()).map(str::to_owned))
    }

    fn notes(&self, fichier: i64, notes: Vec<String>) -> Resultat<Vec<String>> {
        let resoudre = |n: String| Ok(if n.starts_with('@') && n.ends_with('@') { self.note(fichier, &n)?.unwrap_or(n) } else { n });
        notes.into_iter().map(resoudre).collect()
    }

    /// Texte de l'enregistrement, même vide ; None s'il n'existe pas.
    fn note(&self, fichier: i64, xref: &str) -> Resultat<Option<String>> {
        let requete = "SELECT json_extract(NULLIF(contenu, ''), '$.texte') FROM textes WHERE fichier = ?1 AND xref = ?2";
        let lu: Option<Valeur> = self.connexion.prepare_cached(requete)?.query_row((fichier, xref), |l| l.get(0)).optional()?;
        Ok(if let Some(Valeur::Text(t)) = lu { Some(t) } else { None })
    }

    fn sources(&self, fichier: i64, sources: &[Citation]) -> Resultat<Vec<String>> {
        let mut dites = Vec::new();
        for s in sources {
            let cite =
                if s.source.starts_with('@') { self.champ(fichier, &s.source, &["titre", "abrege"])?.unwrap_or_default() } else { s.source.clone() };
            let dite = joindre([cite.as_str(), &s.page].into_iter().chain(s.notes.iter().map(String::as_str)).filter(|m| !m.is_empty()), ", ");
            dites.extend(Some(dite).filter(|d| !d.is_empty()));
        }
        Ok(dites)
    }
}

/// `fratrie` : celle du graphe ; `retenues` : individu → champs dont sa valeur est retenue.
pub fn lire(
    connexion: &Connection,
    personne: Id,
    fratrie: &[(Communs, Vec<Id>)],
    retenues: &Table<Id, Ensemble<String>>,
    seuil_vivant: i64,
) -> Resultat<Fiche> {
    let parents = lister(
        connexion,
        "SELECT pere, mere, filiation FROM filiations JOIN couples c ON c.id = couple WHERE enfant = ?1 ORDER BY c.id",
        [personne],
        |l| Ok(CoupleParental { pere: l.get(0)?, mere: l.get(1)?, filiation: l.get(2)? }),
    )?;
    let couples: Vec<(Id, Option<Id>, Option<Id>)> =
        lister(connexion, "SELECT id, pere, mere FROM couples WHERE pere = ?1 OR mere = ?1 ORDER BY annee IS NULL, annee, id", [personne], |l| {
            Ok((l.get(0)?, l.get(1)?, l.get(2)?))
        })?;
    let mut filiations: Table<Id, String> = Table::default();
    let mut foyers: Vec<Foyer> = Vec::new();
    for (couple, pere, mere) in &couples {
        let siens: Vec<(Id, String)> =
            lister(connexion, "SELECT enfant, filiation FROM filiations WHERE couple = ?1 ORDER BY rang", [couple], |l| Ok((l.get(0)?, l.get(1)?)))?;
        foyers.push((if *pere == Some(personne) { *mere } else { *pere }, siens.iter().map(|(e, _)| *e).collect()));
        for (e, f) in siens {
            let connue = filiations.entry(e).or_default();
            if !f.is_empty() {
                *connue = f;
            }
        }
    }
    enfants_une_fois(&mut foyers);
    let evenements = evenements(connexion, personne)?;
    let temoins = temoins(connexion, &evenements)?;
    let mut cites = Ensemble::from_iter([personne]);
    cites.extend(temoins.values().chain(fratrie.iter().flat_map(|(_, siens)| siens)).chain(filiations.keys()));
    cites.extend(parents.iter().flat_map(|c| [c.pere, c.mere]).chain(couples.iter().flat_map(|(_, pere, mere)| [*pere, *mere])).flatten());
    let proches = cartes(connexion, &cites.into_iter().collect::<Vec<_>>(), seuil_vivant)?;
    let carte = |p: Option<Id>| p.map(|p| proches[&p].clone());
    let lieux = lieux(connexion, &evenements)?;
    let textes = Textes { connexion };

    let dire = |e: Evenement| {
        let temoins = e
            .details
            .temoins
            .into_iter()
            .map(|t| TemoinDit { personne: carte(temoins.get(&(e.fichier, t.xref)).copied()), role: t.role, note: t.note })
            .collect();
        Ok(EvenementDit {
            type_: e.type_,
            valeur: e.valeur,
            fichier: e.fichier,
            couple: e.couple,
            date: if e.date.is_empty() { String::new() } else { en_francais(&e.date) },
            date_origine: e.date,
            ordre: e.ordre,
            lieu: e.lieu.and_then(|l| lieux.get(&l).cloned()),
            heure: e.details.heure,
            nature: e.details.nature,
            cause: e.details.cause,
            ages: e.details.ages,
            temoins,
            notes: textes.notes(e.fichier, e.details.notes)?,
            sources: textes.sources(e.fichier, &e.details.sources)?,
        })
    };
    let mut fiches = Vec::new();
    let mut demande =
        connexion.prepare("SELECT fichier, xref, id, nom, prenoms, sexe, filiation, details FROM individus WHERE personne = ?1 ORDER BY id")?;
    let mut lignes = demande.query([personne])?;
    while let Some(l) = lignes.next()? {
        let (fichier, individu) = (l.get(0)?, l.get(2)?);
        let details = Details::lire(l.get_ref(7)?.as_str()?)?;
        let mut retenus: Vec<String> = retenues.get(&individu).into_iter().flatten().cloned().collect();
        retenus.sort_unstable();
        fiches.push(FicheLue {
            fichier,
            xref: l.get_ref(1)?.as_str()?.trim_matches('@').to_owned(),
            individu,
            nom: l.get(3)?,
            prenoms: l.get(4)?,
            sexe: l.get(5)?,
            filiation: l.get(6)?,
            surnom: details.surnom,
            autres_noms: details.autres_noms,
            retenus,
            notes: textes.notes(fichier, details.notes)?,
            sources: textes.sources(fichier, &details.sources)?,
            divers: aplatir(details.divers),
        });
    }
    let unions = couples.iter().zip(foyers).filter(|(_, (conjoint, enfants))| conjoint.is_some() || !enfants.is_empty()).map(
        |((id, ..), (conjoint, enfants))| Union {
            id: *id,
            conjoint: carte(conjoint),
            enfants: enfants.into_iter().map(|e| Lien { carte: proches[&e].clone(), filiation: Some(filiations[&e].clone()) }).collect(),
        },
    );
    Ok(Fiche {
        carte: proches[&personne].clone(),
        fiches,
        unions: unions.collect(),
        evenements: evenements.into_iter().map(dire).collect::<Resultat<_>>()?,
        parents: sans_repetition(parents).into_iter().map(|c| Parents { pere: carte(c.pere), mere: carte(c.mere), filiation: c.filiation }).collect(),
        fratrie: fratrie.iter().flat_map(|(communs, siens)| siens.iter().map(|p| Frere { carte: proches[p].clone(), communs: *communs })).collect(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn retenus(couples: &[(Id, Id, &str)]) -> Vec<(Id, Id, String)> {
        let connu = |p: Id| Some(p).filter(|p| *p != 0);
        let couples =
            couples.iter().map(|(pere, mere, filiation)| CoupleParental { pere: connu(*pere), mere: connu(*mere), filiation: filiation.to_string() });
        sans_repetition(couples.collect()).into_iter().map(|c| (c.pere.unwrap_or(0), c.mere.unwrap_or(0), c.filiation)).collect()
    }

    #[test]
    fn un_couple_repete_n_est_pas_montre() {
        for (couples, attendus) in [
            (&[(1, 0, ""), (1, 2, "")], &[(1, 2, "")][..]),
            (&[(1, 2, ""), (1, 2, "")], &[(1, 2, "")]),
            (&[(1, 2, ""), (1, 2, "adopté")], &[(1, 2, "adopté")]),
            (&[(1, 2, "adopté"), (3, 4, "")], &[(1, 2, "adopté"), (3, 4, "")]),
            (&[(1, 0, "adopté"), (1, 2, "")], &[(1, 0, "adopté"), (1, 2, "")]),
        ] {
            assert_eq!(retenus(couples), attendus.iter().map(|(p, m, f)| (*p, *m, f.to_string())).collect::<Vec<_>>());
        }
    }
}
