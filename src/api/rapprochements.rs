//! Routes des fusions : personnes communes proposées, décisions, choix à rattacher après un export renuméroté.

use rusqlite::{Connection, OptionalExtension};
use serde::Serialize;
use serde_json::Value;

use super::commun::{Application, Demande, Reponse, fait, rendre};
use crate::erreur::{Erreur, Resultat, introuvable, refus};
use crate::gedcom::dates;
use crate::rapprochement::identite::{Identite, Identites};
use crate::stockage::choix;
use crate::tables::{Id, Table};

#[derive(Serialize)]
struct Fait {
    date: String,
    lieu: String,
}

/// Une fiche telle que son fichier la donne, pour la comparer à une autre.
#[derive(Serialize)]
struct Resume {
    individu: Id,
    fichier: i64,
    #[serde(rename = "ref")]
    reference: String,
    nom: String,
    prenoms: String,
    naissance: Option<Fait>,
    deces: Option<Fait>,
    parents: Vec<String>,
    conjoints: Vec<String>,
}

fn resumer(base: &Connection, individu: Id) -> Resultat<Resume> {
    let (fichier, xref, nom, prenoms): (i64, String, String, String) = base
        .prepare_cached("SELECT fichier, xref, nom, prenoms FROM individus WHERE id = ?1")?
        .query_row([individu], |l| Ok((l.get(0)?, l.get(1)?, l.get(2)?, l.get(3)?)))?;
    let nommer = |numeros: Vec<Option<Id>>| {
        let mut noms = Vec::new();
        for i in numeros.into_iter().flatten() {
            let lire = |l: &rusqlite::Row| Ok(format!("{} {}", l.get::<_, String>(0)?, l.get::<_, String>(1)?));
            noms.extend(base.prepare_cached("SELECT prenoms, nom FROM individus WHERE id = ?1")?.query_row([i], lire).optional()?);
        }
        Ok::<_, Erreur>(noms)
    };
    let requete = "SELECT type, date, commune FROM evenements LEFT JOIN lieux ON lieux.id = lieu WHERE individu = ?1 AND type IN ('BIRT', 'BAPM', 'DEAT', 'BURI') \
                   ORDER BY evenements.id";
    let mut faits: Table<String, Fait> = Table::default();
    for ligne in base.prepare_cached(requete)?.query_map([individu], |l| Ok((l.get(0)?, l.get::<_, String>(1)?, l.get::<_, Option<String>>(2)?)))? {
        let (type_, date, commune) = ligne?;
        let date = if date.is_empty() { date } else { dates::en_francais(&date) };
        faits.entry(type_).or_insert(Fait { date, lieu: commune.unwrap_or_default() });
    }
    let mut premier = |types: [&str; 2]| types.into_iter().find_map(|t| faits.swap_remove(t));
    let parents: Option<[Option<Id>; 2]> = base
        .prepare_cached("SELECT mari, femme FROM enfants JOIN unions ON unions.id = union_id WHERE individu = ?1")?
        .query([individu])?
        .next()?
        .map(|l| Ok::<_, Erreur>([l.get(0)?, l.get(1)?]))
        .transpose()?;
    let conjoints = base
        .prepare_cached("SELECT CASE mari WHEN ?1 THEN femme ELSE mari END FROM unions WHERE ?1 IN (mari, femme) ORDER BY id")?
        .query_map([individu], |l| l.get(0))?
        .collect::<Result<_, _>>()?;
    Ok(Resume {
        individu,
        fichier,
        reference: format!("{fichier}-{}", xref.trim_matches('@')),
        nom,
        prenoms,
        naissance: premier(["BIRT", "BAPM"]),
        deces: premier(["DEAT", "BURI"]),
        parents: nommer(parents.into_iter().flatten().collect())?,
        conjoints: nommer(conjoints)?,
    })
}

#[derive(Serialize)]
struct Paire {
    a: Resume,
    b: Resume,
    motifs: Vec<String>,
    /// None tant que l'utilisateur n'a pas tranché.
    meme: Option<bool>,
}

/// Choix dont la personne n'a pas été retrouvée avec certitude.
#[derive(Serialize)]
struct Orphelin {
    id: Id,
    identite: Identite,
    candidats: Vec<Resume>,
}

#[derive(Serialize)]
struct Rapprochements {
    paires: Vec<Paire>,
    orphelins: Vec<Orphelin>,
}

/// Paires proposées ou déjà tranchées, et choix orphelins.
pub fn lister(app: &Application, _: &Demande) -> Resultat<Reponse> {
    let (base, choisis) = app.bases()?;
    let mut individu_de: Table<Id, Id> = Table::default();
    let mut chercher = base.prepare("SELECT id FROM individus WHERE fichier = ?1 AND xref = ?2")?;
    for (reference, fichier, xref) in choix::fiches_designees(&choisis)? {
        individu_de.extend(chercher.query_row((fichier, xref), |l| l.get(0)).optional()?.map(|i| (reference, i)));
    }
    let mut decisions: Table<(Id, Id), bool> = Table::default();
    for (a, b, meme) in choix::rapprochements(&choisis)? {
        if let (Some(a), Some(b)) = (individu_de.get(&a), individu_de.get(&b)) {
            decisions.insert((*a.min(b), *a.max(b)), meme);
        }
    }
    let mut paires: Table<(Id, Id), Vec<String>> = Table::default();
    let mut demande = base.prepare("SELECT a, b, motifs FROM communs ORDER BY score DESC, a")?;
    let mut lignes = demande.query([])?;
    while let Some(l) = lignes.next()? {
        paires.insert((l.get(0)?, l.get(1)?), serde_json::from_str(l.get_ref(2)?.as_str()?)?);
    }
    for paire in decisions.keys() {
        paires.entry(*paire).or_default();
    }
    let mut orphelins = Vec::new();
    let mut demande = base.prepare("SELECT reference, candidats FROM resolutions WHERE etat = 'douteuse'")?;
    let mut lignes = demande.query([])?;
    while let Some(l) = lignes.next()? {
        let id = l.get(0)?;
        if let Some(identite) = choix::identite(&choisis, id)? {
            let candidats: Vec<Id> = serde_json::from_str(l.get_ref(1)?.as_str()?)?;
            orphelins.push(Orphelin { id, identite, candidats: candidats.into_iter().map(|i| resumer(&base, i)).collect::<Resultat<_>>()? });
        }
    }
    let paire = |((a, b), motifs)| Ok(Paire { a: resumer(&base, a)?, b: resumer(&base, b)?, motifs, meme: decisions.get(&(a, b)).copied() });
    rendre(&Rapprochements { paires: paires.into_iter().map(paire).collect::<Resultat<_>>()?, orphelins })
}

/// [{a, b, meme}] : individus de la base en service ; meme vrai, faux, ou nul pour retirer la décision.
pub fn decider(app: &Application, d: &Demande) -> Resultat<Reponse> {
    let demandees = d.champ_objets("decisions")?;
    let (base, mut choisis) = app.bases()?;
    app.moteur.verifier_libre()?;
    let individu = |v: Option<&Value>| v.and_then(Value::as_i64);
    let identites = Identites::de_quelques_uns(&base, demandees.iter().flat_map(|d| [individu(d.get("a")), individu(d.get("b"))]).flatten())?;
    let fiche = |v| individu(v).and_then(|i| Some((i, identites.fiches.get(&i)?)));
    let mut decisions = Vec::new();
    for demandee in &demandees {
        let meme = match demandee.get("meme") {
            None | Some(Value::Null) => None,
            Some(Value::Bool(meme)) => Some(*meme),
            _ => return refus("Décision invalide"),
        };
        match (fiche(demandee.get("a")), fiche(demandee.get("b"))) {
            (Some(a), Some(b)) if a.0 != b.0 => decisions.push((a, b, meme)),
            _ => return refus("Décision invalide"),
        }
    }
    let transaction = choix::ecrire(&mut choisis)?;
    for (a, b, meme) in decisions {
        let designer = |(i, (fichier, xref)): (Id, &(i64, String))| choix::designer(&transaction, *fichier, xref, &identites.de(i));
        choix::decider(&transaction, designer(a)?, designer(b)?, meme)?;
    }
    transaction.commit()?;
    fait()
}

pub fn appliquer(app: &Application, _: &Demande) -> Resultat<Reponse> {
    app.moteur.appliquer_choix()?;
    fait()
}

/// Rattache le choix à la fiche indiquée, ou l'abandonne (null).
pub fn rattacher(app: &Application, d: &Demande) -> Resultat<Reponse> {
    let personne = d.numero()?;
    let individu = if d.champ("individu")?.is_null() { None } else { Some(d.champ_entier("individu")?) };
    let (base, mut choisis) = app.bases()?;
    app.moteur.verifier_libre()?;
    match individu {
        None => choix::abandonner(&mut choisis, personne)?,
        Some(i) => {
            let identites = Identites::de_quelques_uns(&base, [i])?;
            let Some((fichier, xref)) = identites.fiches.get(&i) else { return introuvable("Fiche inconnue") };
            choix::rattacher(&mut choisis, personne, *fichier, xref, &identites.de(i))?;
        }
    }
    fait()
}
