//! Années de naissance estimées des personnes sans date, de proche en proche, avec les écarts moyens observés dans la base.
//!
//! Ordre : mariage, puis enfants, parents, fratrie et conjoint. (Le baptême sert déjà de date, voir `reunion`.) Une estimation respecte les
//! bornes connues et reste cohérente avec les parents et les enfants. Elle sert au dessin et au statut « vivant présumé », jamais aux statistiques.

use super::reunion::{Personne, Union};
use crate::tables::{Ensemble, Id, Table, mediane_entiere};

const AGE_PARENT_MINIMUM: i64 = 13;
/// Mesures nécessaires pour se fier aux écarts de la base.
const ASSEZ: usize = 10;

/// Âge au mariage et à la naissance d'un enfant, pour un homme ou pour une femme.
struct Ecarts {
    mariage: i64,
    enfant: i64,
}

#[derive(Default)]
struct Ages {
    mariage: Vec<i64>,
    enfant: Vec<i64>,
}

impl Ages {
    fn ecarts(self, defaut: Ecarts) -> Ecarts {
        let retenir = |ages: Vec<i64>, defaut| if ages.len() >= ASSEZ { mediane_entiere(ages).unwrap_or(defaut) } else { defaut };
        Ecarts { mariage: retenir(self.mariage, defaut.mariage), enfant: retenir(self.enfant, defaut.enfant) }
    }
}

#[derive(Default)]
struct Proches {
    parents: Ensemble<Id>,
    enfants: Ensemble<Id>,
    /// Couples dont la personne est enfant.
    fratries: Vec<Id>,
    conjoints: Ensemble<Id>,
    mariages: Vec<i64>,
}

struct Estimateur<'a> {
    personnes: &'a Table<Id, Personne>,
    enfants: &'a Table<Id, Vec<Id>>,
    proches: Table<Id, Proches>,
    homme: Ecarts,
    femme: Ecarts,
}

impl Estimateur<'_> {
    fn ecarts(&self, p: Id) -> &Ecarts {
        if self.personnes[&p].sexe == "F" { &self.femme } else { &self.homme }
    }

    /// Ramène une estimation dans les limites données par la fiche, les parents et les enfants.
    fn borner(&self, p: Id, annee: i64, connues: &Table<Id, i64>) -> i64 {
        let (fiche, proches) = (&self.personnes[&p], &self.proches[&p]);
        let mut hautes: Vec<i64> =
            proches.enfants.iter().filter_map(|e| connues.get(e)).chain(&proches.mariages).map(|a| a - AGE_PARENT_MINIMUM).collect();
        let mut basses: Vec<i64> = proches.parents.iter().filter_map(|x| connues.get(x)).map(|a| a + AGE_PARENT_MINIMUM).collect();
        hautes.extend(fiche.deces.filter(|_| fiche.signe_deces != "ap"));
        match fiche.signe_naissance {
            "av" => hautes.extend(fiche.naissance),
            "ap" => basses.extend(fiche.naissance),
            _ => {}
        }
        let annee = basses.into_iter().fold(annee, i64::max);
        hautes.into_iter().fold(annee, i64::min)
    }

    fn proposer(&self, p: Id, connues: &Table<Id, i64>) -> Option<i64> {
        let (proches, ecarts) = (&self.proches[&p], self.ecarts(p));
        if let Some(premier) = proches.mariages.iter().min() {
            return Some(premier - ecarts.mariage);
        }
        if let Some(milieu) = mediane_entiere(proches.enfants.iter().filter_map(|e| connues.get(e)).copied()) {
            return Some(milieu - ecarts.enfant);
        }
        let des: Vec<i64> = proches.parents.iter().filter_map(|x| connues.get(x).map(|a| a + self.ecarts(*x).enfant)).collect();
        if !des.is_empty() {
            return Some((des.iter().sum::<i64>() as f64 / des.len() as f64).round_ties_even() as i64);
        }
        let fratrie = proches.fratries.iter().flat_map(|c| &self.enfants[c]).filter(|f| **f != p).filter_map(|f| connues.get(f)).copied();
        mediane_entiere(fratrie).or_else(|| mediane_entiere(proches.conjoints.iter().filter_map(|c| connues.get(c)).copied()))
    }
}

/// `enfants` : union → personnes. Année estimée de chaque personne sans date sûre qu'on peut situer.
pub fn estimer(personnes: &Table<Id, Personne>, unions: &[Union], enfants: &Table<Id, Vec<Id>>) -> Table<Id, i64> {
    let sures: Table<Id, i64> = personnes
        .iter()
        .filter(|(_, d)| !matches!(d.signe_naissance, "av" | "ap"))
        .filter_map(|(p, d)| d.naissance.map(|annee| (*p, annee)))
        .collect();
    let mut proches: Table<Id, Proches> = personnes.keys().map(|p| (*p, Proches::default())).collect();
    let (mut homme, mut femme) = (Ages::default(), Ages::default());
    for u in unions {
        let siens = enfants.get(&u.id).map_or(&[][..], Vec::as_slice);
        if let (Some(pere), Some(mere)) = (u.pere, u.mere) {
            proches[&pere].conjoints.insert(mere);
            proches[&mere].conjoints.insert(pere);
        }
        for (parent, ages) in [(u.pere, &mut homme), (u.mere, &mut femme)] {
            let Some(parent) = parent else { continue };
            let ne = sures.get(&parent);
            if let Some(annee) = u.annee {
                proches[&parent].mariages.push(annee);
                ages.mariage.extend(ne.map(|n| annee - n).filter(|a| (12..=60).contains(a)));
            }
            for e in siens {
                proches[e].parents.insert(parent);
                proches[&parent].enfants.insert(*e);
                ages.enfant.extend(ne.zip(sures.get(e)).map(|(n, e)| e - n).filter(|a| (AGE_PARENT_MINIMUM..=70).contains(a)));
            }
        }
        for e in siens {
            proches[e].fratries.push(u.id);
        }
    }
    let (homme, femme) = (homme.ecarts(Ecarts { mariage: 27, enfant: 32 }), femme.ecarts(Ecarts { mariage: 24, enfant: 29 })); // base trop petite pour mesurer
    let estimateur = Estimateur { personnes, enfants, proches, homme, femme };
    let mut connues = sures.clone();
    let mut a_faire: Vec<Id> = personnes.keys().filter(|p| !connues.contains_key(*p)).copied().collect();
    loop {
        // une vague ne s'appuie que sur les précédentes : le résultat ne dépend pas de l'ordre de lecture
        let vague: Vec<(Id, i64)> =
            a_faire.iter().filter_map(|p| estimateur.proposer(*p, &connues).map(|a| (*p, estimateur.borner(*p, a, &connues)))).collect();
        if vague.is_empty() {
            break;
        }
        connues.extend(vague);
        a_faire.retain(|p| !connues.contains_key(p));
    }
    // seule borne connue, faute de parent situé : naissance « avant » ou « après »
    connues.extend(a_faire.into_iter().filter_map(|p| personnes[&p].naissance.map(|annee| (p, annee))));
    connues.into_iter().filter(|(p, _)| !sures.contains_key(p)).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn personne(sexe: &str, naissance: Option<i64>) -> Personne {
        Personne { sexe: sexe.into(), naissance, ..Personne::default() }
    }

    #[test]
    fn de_proche_en_proche() {
        // 1 et 2 : parents de 3 (né en 1800) et 4 ; 4 : père de 5
        let personnes =
            [(1, personne("M", None)), (2, personne("F", None)), (3, personne("M", Some(1800))), (4, personne("M", None)), (5, personne("F", None))]
                .into_iter()
                .collect();
        let unions = [Union { id: 1, pere: Some(1), mere: Some(2), annee: None }, Union { id: 2, pere: Some(4), mere: None, annee: Some(1830) }];
        let enfants = [(1, vec![3, 4]), (2, vec![5])].into_iter().collect();
        let mut estimees: Vec<_> = estimer(&personnes, &unions, &enfants).into_iter().collect();
        estimees.sort_unstable();
        assert_eq!(estimees, [(1, 1768), (2, 1771), (4, 1803), (5, 1835)]);
    }

    #[test]
    fn un_enfant_nait_apres_ses_parents() {
        let mut enfant = personne("M", None);
        (enfant.deces, enfant.signe_deces) = (Some(1700), "");
        let personnes = [(1, personne("M", Some(1690))), (2, enfant)].into_iter().collect();
        let unions = [Union { id: 1, pere: Some(1), mere: None, annee: None }];
        let estimees = estimer(&personnes, &unions, &[(1, vec![2])].into_iter().collect());
        assert_eq!(estimees[&2], 1700);
    }

    /// 3 : fils de 1, né en 1725 ; 2 : mère de 1725, fille de 5 ; 4 : fils de 3 ; 6 : seul ; 7 : mort en 1701.
    #[test]
    fn mariage_borne_et_deces() {
        let mut avant_1690 = personne("M", Some(1690));
        avant_1690.signe_naissance = "av";
        let mut mort = personne("M", None);
        mort.deces = Some(1701);
        let personnes = Table::from_iter([
            (1, personne("M", None)),
            (2, personne("F", Some(1700))),
            (3, personne("M", Some(1725))),
            (4, personne("M", None)),
            (5, avant_1690),
            (6, personne("M", None)),
            (7, mort),
        ]);
        let union = |id, pere, mere, annee| Union { id, pere: Some(pere), mere, annee };
        let unions = [union(1, 1, Some(2), Some(1722)), union(2, 3, None, None), union(3, 5, None, None), union(4, 7, None, Some(1740))];
        let estimees = estimer(&personnes, &unions, &Table::from_iter([(1, vec![3]), (2, vec![4]), (3, vec![2])]));
        assert_eq!((estimees[&1], estimees[&4]), (1722 - 27, 1725 + 32)); // mariage moins l'âge moyen ; père connu
        assert!(estimees[&5] <= 1700 - 13 && estimees[&7] <= 1701);
        assert!([2, 3, 6].iter().all(|p| !estimees.contains_key(p))); // une date connue n'est jamais remplacée, rien ne situe 6
    }
}
