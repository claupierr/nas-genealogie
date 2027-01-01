//! Routes de consultation : arbre, recherche, fiche, valeur retenue entre deux fichiers, personne centrale.

use rusqlite::{Connection, OptionalExtension};
use serde::Serialize;

use super::commun::{Application, Demande, Lignee, Reponse, fait, rendre};
use crate::calculs::cousins::{self, DEGRE_MAX, Noeud};
use crate::calculs::{derivation, profil, sablier};
use crate::erreur::{Erreur, Resultat, introuvable, refus};
use crate::rapprochement::identite::Identites;
use crate::stockage::graphe::Communs;
use crate::stockage::{arbre, choix, consultation, fiche};
use crate::tables::{Ensemble, Id, Table};

const CHAMPS_RETENUS: [&str; 7] = ["nom", "prenoms", "sexe", "BIRT", "BAPM", "DEAT", "BURI"];
/// Caractères, dans une recherche.
const RECHERCHE_MAX: usize = 100;

pub fn rechercher(app: &Application, d: &Demande) -> Resultat<Reponse> {
    let q = d.exige("q")?;
    if q.chars().count() > RECHERCHE_MAX {
        return Err(Erreur::MalFormee("Recherche trop longue".to_owned()));
    }
    let (base, choisis) = app.bases()?;
    rendre(&consultation::rechercher(&base, q, choix::reglages(&choisis)?.seuil_vivant)?)
}

#[derive(Serialize)]
struct Arbre<'a> {
    #[serde(flatten)]
    lignee: Lignee<'a>,
    parents: Vec<(usize, Option<usize>, Option<usize>)>,
    /// Dans l'ordre de `parents` : combien d'enfants ce couple a eus.
    portees: Vec<usize>,
    couples: Vec<(usize, Option<usize>, Vec<usize>)>,
    fratrie: Vec<usize>,
    cousins: Cousins,
}

#[derive(Serialize)]
struct Cousins {
    /// Combien à chaque degré, demandés ou non.
    nombres: [usize; DEGRE_MAX],
    /// [ascendant, sa génération, parents que ses frères et sœurs partagent avec lui (0 : les deux, 1 : le père, 2 : la mère), ceux qui mènent à un cousin]
    fratries: Vec<(usize, usize, Communs, Vec<Branche>)>,
}

/// Une personne, puis ses enfants qui mènent à un cousin.
#[derive(Serialize)]
struct Branche(usize, Vec<Branche>);

/// Leurs personnes prennent un rang à la suite des autres.
fn ranger(noeuds: &[Noeud], personnes: &mut Ensemble<Id>) -> Vec<Branche> {
    noeuds.iter().map(|n| Branche(personnes.insert_full(n.personne).0, ranger(&n.enfants, personnes))).collect()
}

/// Tous les ascendants directs et tous les descendants. Listes compactes : une personne est désignée par son rang dans `personnes`, 0 pour la
/// personne centrale. `parents` : [enfant, père, mère] ; `couples` : [personne, conjoint, enfants], dans l'ordre des unions. Paramètre
/// `cousins` : jusqu'à quel degré joindre ceux de la même génération.
pub fn lire_arbre(app: &Application, d: &Demande) -> Resultat<Reponse> {
    let degre = match d.entier("cousins")?.map_or(Ok(0), usize::try_from) {
        Ok(degre) if degre <= DEGRE_MAX => degre,
        _ => return Err(Erreur::MalFormee(format!("cousins : de 0 à {DEGRE_MAX}"))),
    };
    let (base, choisis) = app.bases()?;
    let (graphe, centre) = (app.memoire.graphe(&base)?, consultation::trouver(&base, &d.chemin)?);
    let mut sablier = sablier::rassembler(&graphe, centre);
    let trouves = cousins::rassembler(&graphe, centre, degre);
    let fratries = trouves
        .fratries
        .iter()
        .filter_map(|f| Some((sablier.personnes.get_index_of(&f.ascendant)?, f.generation, f.communs, ranger(&f.membres, &mut sablier.personnes))));
    let cousins = Cousins { nombres: trouves.nombres, fratries: fratries.collect() };
    let (statistiques, coefficients) = (app.memoire.lignees(&base, &choisis)?, app.memoire.coefficients(&base)?);
    let rang = |p: Id| sablier.personnes.get_index_of(&p);
    let rangs = |personnes: &[Id]| personnes.iter().filter_map(|p| rang(*p)).collect::<Vec<_>>();
    let couples = sablier.couples.iter().flat_map(|(p, unions)| unions.iter().map(|(conjoint, enfants)| (*p, conjoint, enfants)));
    rendre(&Arbre {
        parents: sablier.parents.iter().filter_map(|(p, (pere, mere))| Some((rang(*p)?, pere.and_then(rang), mere.and_then(rang)))).collect(),
        portees: sablier.parents.keys().filter(|p| rang(**p).is_some()).map(|p| graphe.couples[&graphe.origine[p]].enfants.len()).collect(),
        couples: couples.filter_map(|(p, conjoint, enfants)| Some((rang(p)?, conjoint.and_then(rang), rangs(enfants)))).collect(),
        fratrie: rangs(&sablier.fratrie),
        cousins,
        lignee: Lignee::de(&sablier.personnes, &statistiques, &coefficients),
    })
}

/// Individu → champs retenus, pour les fiches réunies en cette personne.
fn retenues(base: &Connection, choisis: &Connection, personne: Id) -> Resultat<Table<Id, Ensemble<String>>> {
    let valeurs = choix::valeurs(choisis)?;
    let mut resultat: Table<Id, Ensemble<String>> = Table::default();
    if valeurs.is_empty() {
        return Ok(resultat);
    }
    let fiches: Table<Id, (i64, String)> =
        choix::fiches_designees(choisis)?.into_iter().map(|(reference, fichier, xref)| (reference, (fichier, xref))).collect();
    let mut resolue =
        base.prepare("SELECT r.individu FROM resolutions r JOIN individus i ON i.id = r.individu WHERE r.reference = ?1 AND i.personne = ?2")?;
    let mut citee = base.prepare("SELECT id FROM individus WHERE personne = ?1 AND fichier = ?2 AND xref = ?3")?;
    for (reference, champ) in valeurs {
        let mut individu: Option<Id> = resolue.query_row((reference, personne), |l| l.get(0)).optional()?;
        if let (None, Some((fichier, xref))) = (individu, fiches.get(&reference)) {
            individu = citee.query_row((personne, fichier, xref), |l| l.get(0)).optional()?;
        }
        if let Some(i) = individu {
            resultat.entry(i).or_default().insert(champ);
        }
    }
    Ok(resultat)
}

#[derive(Serialize)]
struct Fiche {
    #[serde(flatten)]
    fiche: fiche::Fiche,
    /// Frères et sœurs qui ont dépassé cinq ans ; les demis comptent.
    survivants: usize,
}

pub fn lire_fiche(app: &Application, d: &Demande) -> Resultat<Reponse> {
    let (base, choisis) = app.bases()?;
    let personne = consultation::trouver(&base, &d.chemin)?;
    let fratrie = app.memoire.graphe(&base)?.fratrie(personne);
    let survivants = profil::survivants(&app.memoire.lignees(&base, &choisis)?.mesures, &fratrie);
    let fiche = fiche::lire(&base, personne, &fratrie, &retenues(&base, &choisis, personne)?, choix::reglages(&choisis)?.seuil_vivant)?;
    rendre(&Fiche { fiche, survivants })
}

/// Référence durable de cet individu dans les choix.
fn designer(base: &Connection, choisis: &mut Connection, individu: Id) -> Resultat<Id> {
    let identites = Identites::de_quelques_uns(base, [individu])?;
    let (fichier, xref) = &identites.fiches[&individu];
    let transaction = choix::ecrire(choisis)?;
    let reference = choix::designer(&transaction, *fichier, xref, &identites.de(individu))?;
    transaction.commit()?;
    Ok(reference)
}

/// Choisit la fiche dont la valeur s'affiche quand les fichiers ne sont pas d'accord.
pub fn retenir_valeur(app: &Application, d: &Demande) -> Resultat<Reponse> {
    let (champ, fichier) = (d.champ_texte("champ")?, d.champ_entier("fichier")?);
    let (base, mut choisis) = app.bases()?;
    app.moteur.verifier_libre()?;
    if !CHAMPS_RETENUS.contains(&champ) {
        return refus("Champ inconnu");
    }
    let personne = consultation::trouver(&base, &d.chemin)?;
    let membres: Vec<(Id, i64, String)> = base
        .prepare("SELECT id, fichier, xref FROM individus WHERE personne = ?1 ORDER BY id")?
        .query_map([personne], |l| Ok((l.get(0)?, l.get(1)?, l.get(2)?)))?
        .collect::<Result<_, _>>()?;
    let Some((retenu, ..)) = membres.iter().find(|(_, f, _)| *f == fichier) else {
        return introuvable("Cette personne n'est pas dans ce fichier");
    };
    let reference = designer(&base, &mut choisis, *retenu)?;
    let mut rivales = Vec::new();
    for (_, f, xref) in membres.iter().filter(|(i, ..)| i != retenu) {
        rivales.extend(choix::designee(&choisis, *f, xref)?);
    }
    choix::retenir_valeur(&mut choisis, reference, champ, &rivales)?;
    let par_champ = retenues(&base, &choisis, personne)?.into_iter().flat_map(|(i, champs)| champs.into_iter().map(move |c| (c, i))).collect();
    drop(base);
    derivation::recomposer(&mut arbre::ouvrir_en_ecriture(&app.emplacements.base)?, personne, &par_champ)?;
    fait()
}

pub fn definir_centrale(app: &Application, d: &Demande) -> Resultat<Reponse> {
    let reference = d.champ_texte("ref")?;
    let (base, mut choisis) = app.bases()?;
    app.moteur.verifier_libre()?;
    let personne = consultation::trouver(&base, reference)?;
    let designee = designer(&base, &mut choisis, personne)?;
    choix::definir_centrale(&choisis, designee)?;
    fait()
}
