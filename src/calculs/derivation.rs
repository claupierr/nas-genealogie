//! Refait tout ce qui dépend des fusions : personnes, couples, branches, estimations, anomalies, recherche, personnes communes.

use rusqlite::Connection;

use super::reunion::{self, Membre, Personne, Retenues, Union};
use super::{anomalies, branches, estimation};
use crate::erreur::Resultat;
use crate::gedcom::dates::milieu;
use crate::json;
use crate::rapprochement::communs;
use crate::rapprochement::identite::Identites;
use crate::rapprochement::retrouver::{self, Resolution};
use crate::rapprochement::texte::neutraliser;
use crate::stockage::{arbre, choix};
use crate::tables::{Ensemble, Id, Table};

/// `connexion` : base de l'arbre en construction ; `choisis` : base des choix, lue seulement ; `avancer` : annonce chaque étape.
pub fn deriver(connexion: &mut Connection, choisis: &Connection, mut avancer: impl FnMut(&str)) -> Resultat<()> {
    let transaction = connexion.transaction()?;
    avancer("Personnes communes");
    arbre::preparer_derive(&transaction)?;
    let identites = Identites::toutes(&transaction)?;
    {
        let mut ajouter = transaction.prepare("INSERT INTO communs VALUES (?1, ?2, ?3, ?4)")?;
        for (a, b, c) in communs::chercher(&identites) {
            ajouter.execute((a, b, c.score, json::ecrire(&c.motifs)?))?;
        }
    }
    let resolutions = resoudre(&transaction, choisis, &identites)?;
    drop(identites);
    let individu_de = |reference: &Id| resolutions.get(reference).and_then(Resolution::individu);

    avancer("Réunion des branches");
    let membres = reunion::lire_membres(&transaction, None)?;
    let paires: Vec<(Id, Id)> =
        choix::rapprochements(choisis)?.iter().filter(|(.., meme)| *meme).filter_map(|(a, b, _)| individu_de(a).zip(individu_de(b))).collect();
    let personne_de = reunion::regrouper(membres.keys().copied(), &paires);
    let mut groupes: Table<Id, Vec<&Membre>> = Table::default();
    for (i, p) in &personne_de {
        groupes.entry(*p).or_default().push(&membres[i]);
    }
    let mut retenues: Table<Id, Retenues> = Table::default();
    for (reference, champ) in choix::valeurs(choisis)? {
        if let Some(i) = individu_de(&reference) {
            retenues.entry(personne_de[&i]).or_default().insert(champ, i);
        }
    }
    let mut personnes: Table<Id, Personne> =
        groupes.iter().map(|(p, g)| (*p, reunion::composer(g, retenues.get(p).unwrap_or(&Table::default())))).collect();
    {
        let mut noter = transaction.prepare("UPDATE individus SET personne = ?1 WHERE id = ?2")?;
        for (i, p) in &personne_de {
            noter.execute((p, i))?;
        }
    }
    let (unions, enfants) = reunir_couples(&transaction, &personne_de, &personnes)?;

    avancer("Dates estimées et branches");
    let mut parents = branches::Parents::default();
    for u in &unions {
        for e in enfants.get(&u.id).into_iter().flatten() {
            parents.entry(*e).or_default().extend([u.pere, u.mere].into_iter().flatten());
        }
    }
    let fichiers_de: Table<Id, Ensemble<i64>> = groupes.iter().map(|(p, g)| (*p, g.iter().map(|m| m.fichier).collect())).collect();
    let (branche_de, jonction) = branches::repartir(&fichiers_de, &unions, &enfants, &parents);
    {
        let mut noter = transaction.prepare("INSERT INTO anomalies (type, personne, detail) VALUES (?1, ?2, ?3)")?;
        for a in anomalies::relever(&personnes, &parents) {
            noter.execute((a.type_, a.personne, a.detail))?;
        }
    }
    for (p, annee) in estimation::estimer(&personnes, &unions, &enfants) {
        let d = &mut personnes[&p];
        if d.naissance.is_none() {
            // une borne de l'acte (« avant 1648 ») reste affichée plutôt que l'estimation
            (d.naissance, d.signe_naissance) = (Some(annee), "est");
        }
    }

    avancer("Recherche");
    {
        let mut ajouter = transaction.prepare(
            "INSERT INTO personnes (id, ref, nom, prenoms, sexe, branche, naissance, signe_naissance, lieu_naissance, deces, signe_deces, deces_connu) \
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
        )?;
        let mut indexer = transaction.prepare("INSERT INTO recherche (rowid, nom, prenoms, commune) VALUES (?1, ?2, ?3, ?4)")?;
        for (p, d) in &personnes {
            ajouter.execute((
                p,
                &d.reference,
                &d.nom,
                &d.prenoms,
                &d.sexe,
                branche_de[p],
                d.naissance,
                d.signe_naissance,
                &d.lieu_naissance,
                d.deces,
                d.signe_deces,
                d.deces_connu,
            ))?;
            indexer.execute((p, neutraliser(&d.nom), neutraliser(&d.prenoms), neutraliser(&d.lieu_naissance)))?;
        }
    }
    arbre::indexer_derive(&transaction)?;
    arbre::ecrire_meta(&transaction, "jonction", json::ecrire(&jonction)?)?;
    arbre::ecrire_meta(&transaction, "construction", arbre::marque_unique()?)?; // distingue cette base de toute autre (api/memoire)
    arbre::ecrire_meta(&transaction, "version_choix", choix::version(choisis)?)?;
    transaction.execute_batch("ANALYZE")?;
    Ok(transaction.commit()?)
}

/// Note dans la base de l'arbre quelle fiche porte chaque choix. Dans la transaction de l'appelant.
pub fn resoudre(connexion: &Connection, choisis: &Connection, identites: &Identites) -> Resultat<Table<Id, Resolution>> {
    let resolutions = retrouver::retrouver(identites, &choix::designees(choisis)?);
    connexion.execute("DELETE FROM resolutions", [])?;
    let mut noter = connexion.prepare("INSERT INTO resolutions VALUES (?1, ?2, ?3, ?4)")?;
    for (reference, r) in &resolutions {
        let candidats = if let Resolution::Douteuse(c) = r { c.as_slice() } else { &[] };
        noter.execute((reference, r.individu(), r.etat(), json::ecrire(&candidats)?))?;
    }
    Ok(resolutions)
}

/// Unions des fichiers réunies par couple de personnes, et leurs enfants du plus âgé au plus jeune. Une union à un seul conjoint reste
/// distincte : l'autre parent est inconnu.
fn reunir_couples(
    connexion: &Connection,
    personne_de: &Table<Id, Id>,
    personnes: &Table<Id, Personne>,
) -> Resultat<(Vec<Union>, Table<Id, Vec<Id>>)> {
    let mut annees: Table<Id, i64> = Table::default();
    let mut demande =
        connexion.prepare("SELECT union_id, debut, fin FROM evenements WHERE type = 'MARR' AND union_id IS NOT NULL AND debut IS NOT NULL AND fin IS NOT NULL ORDER BY id")?;
    let mut lignes = demande.query([])?;
    while let Some(l) = lignes.next()? {
        if let Some(annee) = milieu(l.get_ref(1)?.as_str()?, l.get_ref(2)?.as_str()?) {
            annees.entry(l.get(0)?).or_insert(annee);
        }
    }

    let mut par_conjoints: Table<(Id, Id), Id> = Table::default();
    let mut couples: Table<Id, Union> = Table::default();
    let mut couple_de: Table<Id, Id> = Table::default();
    let mut demande = connexion.prepare("SELECT id, mari, femme FROM unions ORDER BY id")?;
    let mut lignes = demande.query([])?;
    while let Some(l) = lignes.next()? {
        let union: Id = l.get(0)?;
        let personne = |individu: Option<Id>| individu.map(|i| personne_de[&i]);
        let (pere, mere) = (personne(l.get(1)?), personne(l.get(2)?));
        let id = pere.zip(mere).map_or(union, |conjoints| *par_conjoints.entry(conjoints).or_insert(union));
        couple_de.insert(union, id);
        let couple = couples.entry(id).or_insert(Union { id, pere, mere, annee: None });
        couple.annee = couple.annee.or(annees.get(&union).copied());
    }

    let mut filiations: Table<(Id, Id), (i64, String)> = Table::default();
    let mut demande = connexion.prepare("SELECT union_id, individu, rang, filiation FROM enfants ORDER BY union_id, individu")?;
    let mut lignes = demande.query([])?;
    while let Some(l) = lignes.next()? {
        filiations.entry((couple_de[&l.get::<_, Id>(0)?], personne_de[&l.get::<_, Id>(1)?])).or_insert((l.get(2)?, l.get(3)?));
    }
    let mut enfants: Table<Id, Vec<Id>> = Table::default();
    for (couple, enfant) in filiations.keys() {
        enfants.entry(*couple).or_default().push(*enfant);
    }
    for (couple, siens) in &mut enfants {
        siens.sort_unstable_by_key(|e| (personnes[e].naissance.unwrap_or(9999), filiations[&(*couple, *e)].0, *e));
    }

    let mut ajouter = connexion.prepare("INSERT INTO couples VALUES (?1, ?2, ?3, ?4)")?;
    for u in couples.values() {
        ajouter.execute((u.id, u.pere, u.mere, u.annee))?;
    }
    let mut ajouter = connexion.prepare("INSERT INTO filiations VALUES (?1, ?2, ?3, ?4)")?;
    for (couple, siens) in &enfants {
        for (rang, e) in siens.iter().enumerate() {
            ajouter.execute((couple, e, rang as i64, &filiations[&(*couple, *e)].1))?;
        }
    }
    let mut noter = connexion.prepare("UPDATE unions SET couple = ?1 WHERE id = ?2")?;
    for (union, couple) in &couple_de {
        noter.execute((couple, union))?;
    }
    Ok((couples.into_values().collect(), enfants))
}

/// Applique un changement de valeur retenue à une seule personne, sans refaire les calculs des autres.
pub fn recomposer(connexion: &mut Connection, personne: Id, retenues: &Retenues) -> Resultat<()> {
    let transaction = connexion.transaction()?;
    let membres = reunion::lire_membres(&transaction, Some(personne))?;
    let d = reunion::composer(&membres.values().collect::<Vec<_>>(), retenues);
    // sans date connue, la naissance garde son estimation : elle dépend de la famille, pas de la valeur retenue
    transaction.execute(
        "UPDATE personnes SET nom = ?2, prenoms = ?3, sexe = ?4, naissance = COALESCE(?5, naissance), signe_naissance = CASE WHEN ?5 IS NULL THEN signe_naissance ELSE ?6 END, \
         lieu_naissance = ?7, deces = ?8, signe_deces = ?9, deces_connu = ?10 WHERE id = ?1",
        (personne, &d.nom, &d.prenoms, &d.sexe, d.naissance, d.signe_naissance, &d.lieu_naissance, d.deces, d.signe_deces, d.deces_connu),
    )?;
    arbre::ecrire_meta(&transaction, "retouche", arbre::marque_unique()?)?; // les personnes gardées en mémoire sont à relire (api/memoire)
    transaction.execute(
        "UPDATE recherche SET nom = ?2, prenoms = ?3, commune = ?4 WHERE rowid = ?1",
        (personne, neutraliser(&d.nom), neutraliser(&d.prenoms), neutraliser(&d.lieu_naissance)),
    )?;
    Ok(transaction.commit()?)
}
