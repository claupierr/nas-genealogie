//! Liens de famille de toute la base, en mémoire : l'arbre, la carte et les liens de parenté les parcourent de proche en proche.

use rusqlite::Connection;
use serde::{Serialize, Serializer};

use crate::erreur::Resultat;
use crate::tables::{Ensemble, Id, Table};

pub struct Couple {
    pub pere: Option<Id>,
    pub mere: Option<Id>,
    /// Du plus âgé au plus jeune.
    pub enfants: Vec<Id>,
    /// De l'union.
    pub annee: Option<i64>,
    /// Un mariage, un contrat ou un divorce est enregistré ; sinon, ils ne sont que « conjoints ».
    pub maries: bool,
}

impl Couple {
    pub fn parents(&self) -> impl Iterator<Item = Id> + use<> {
        [self.pere, self.mere].into_iter().flatten()
    }

    pub fn conjoint_de(&self, p: Id) -> Option<Id> {
        if self.pere == Some(p) { self.mere } else { self.pere }
    }
}

/// Parents que des frères et sœurs ont en commun ; pour la page, leur numéro.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Communs {
    LesDeux = 0,
    Pere = 1,
    Mere = 2,
}

impl Serialize for Communs {
    fn serialize<S: Serializer>(&self, sortie: S) -> Result<S::Ok, S::Error> {
        sortie.serialize_u8(*self as u8)
    }
}

/// Union d'une personne : son conjoint, s'il est connu, et leurs enfants.
pub type Foyer = (Option<Id>, Vec<Id>);

/// Enfants de chaque union d'une personne. Deux fichiers peuvent donner chacun leur union au même enfant, surtout si l'autre parent est
/// inconnu : il n'est gardé qu'une fois, de préférence auprès d'un conjoint connu.
pub fn enfants_une_fois(unions: &mut [Foyer]) {
    let mut place: Table<Id, usize> = Table::default();
    for inconnu in [false, true] {
        for (k, (_, enfants)) in unions.iter().enumerate().filter(|(_, (conjoint, _))| conjoint.is_none() == inconnu) {
            for e in enfants {
                place.entry(*e).or_insert(k);
            }
        }
    }
    for (k, (_, enfants)) in unions.iter_mut().enumerate() {
        enfants.retain(|e| place[e] == k);
    }
}

pub struct Graphe {
    /// Dans l'ordre des unions.
    pub couples: Table<Id, Couple>,
    /// Personne → couple de ses parents (le premier, si les fichiers en donnent plusieurs).
    pub origine: Table<Id, Id>,
    /// Personne → ses couples, dans l'ordre des unions.
    pub unions: Table<Id, Vec<Id>>,
}

impl Graphe {
    pub fn lire(connexion: &Connection) -> Resultat<Self> {
        let mut g = Self { couples: Table::default(), origine: Table::default(), unions: Table::default() };
        let mut demande = connexion.prepare("SELECT id, pere, mere, annee, id IN (SELECT couple FROM unions WHERE id IN (SELECT union_id FROM evenements WHERE type IN ('MARR', 'MARC', 'DIV')))
             FROM couples ORDER BY annee IS NULL, annee, id")?;
        let mut lignes = demande.query([])?;
        while let Some(l) = lignes.next()? {
            let (id, couple) = (l.get(0)?, Couple { pere: l.get(1)?, mere: l.get(2)?, enfants: Vec::new(), annee: l.get(3)?, maries: l.get(4)? });
            for p in couple.parents() {
                g.unions.entry(p).or_default().push(id);
            }
            g.couples.insert(id, couple);
        }
        let mut demande = connexion.prepare("SELECT couple, enfant FROM filiations ORDER BY couple, rang")?;
        let mut lignes = demande.query([])?;
        while let Some(l) = lignes.next()? {
            let (couple, enfant) = (l.get(0)?, l.get(1)?);
            g.couples[&couple].enfants.push(enfant);
            g.origine.entry(enfant).or_insert(couple);
        }
        Ok(g)
    }

    /// Dans l'ordre des unions.
    pub fn unions(&self, p: Id) -> impl Iterator<Item = (Id, &Couple)> {
        self.unions.get(&p).into_iter().flatten().map(|c| (*c, &self.couples[c]))
    }

    /// None si les fichiers ne lui donnent pas de parents.
    pub fn pere_et_mere(&self, p: Id) -> Option<(Option<Id>, Option<Id>)> {
        self.origine.get(&p).map(|c| (self.couples[c].pere, self.couples[c].mere))
    }

    pub fn parents(&self, p: Id) -> impl Iterator<Item = Id> + use<> {
        self.pere_et_mere(p).into_iter().flat_map(|(pere, mere)| [pere, mere]).flatten()
    }

    pub fn enfants(&self, p: Id) -> impl Iterator<Item = Id> {
        self.unions(p).flat_map(|(_, c)| c.enfants.iter().copied())
    }

    pub fn conjoints(&self, p: Id) -> impl Iterator<Item = Id> {
        self.unions(p).flat_map(|(_, c)| c.parents()).filter(move |x| *x != p)
    }

    /// Leur mariage est enregistré.
    pub fn maries(&self, a: Id, b: Id) -> bool {
        self.unions(a).any(|(_, c)| c.maries && c.conjoint_de(a) == Some(b))
    }

    /// Ancêtre → nombre de générations le plus court, la personne elle-même comprise (0), de proche en proche.
    pub fn ascendants(&self, p: Id) -> Table<Id, i64> {
        let mut generations = Table::from_iter([(p, 0)]);
        let mut rang = 0;
        while let Some((&q, &n)) = generations.get_index(rang) {
            for x in self.parents(q) {
                generations.entry(x).or_insert(n + 1);
            }
            rang += 1;
        }
        generations
    }

    /// La personne elle-même comprise.
    pub fn descendants(&self, p: Id) -> Ensemble<Id> {
        let mut vus = Ensemble::from_iter([p]);
        let mut rang = 0;
        while let Some(&q) = vus.get_index(rang) {
            vus.extend(self.enfants(q));
            rang += 1;
        }
        vus
    }

    /// De plusieurs personnes, elles-mêmes exclues.
    pub fn freres_et_soeurs(&self, personnes: &Ensemble<Id>) -> Ensemble<Id> {
        personnes
            .iter()
            .filter_map(|p| self.origine.get(p))
            .flat_map(|c| &self.couples[c].enfants)
            .filter(|e| !personnes.contains(*e))
            .copied()
            .collect()
    }

    /// Ses ascendants, ou ses descendants, sans elle.
    pub fn seuls(&self, p: Id, ascendants: bool) -> Ensemble<Id> {
        let mut lignee = if ascendants { self.ascendants(p).into_keys().collect() } else { self.descendants(p) };
        lignee.shift_remove(&p);
        lignee
    }

    /// Ascendants et descendants ; avec les frères et sœurs des ascendants si `fratries`.
    pub fn lignee(&self, p: Id, fratries: bool) -> Ensemble<Id> {
        let mut lignee: Ensemble<Id> = self.ascendants(p).into_keys().collect();
        if fratries {
            lignee.extend(self.freres_et_soeurs(&lignee));
        }
        lignee.extend(self.descendants(p));
        lignee
    }

    /// Ses frères et sœurs, demi-frères et demi-sœurs, sans elle, selon les parents qu'ils partagent ; chacun une fois. Vide si ses parents sont inconnus.
    pub fn fratrie(&self, p: Id) -> Vec<(Communs, Vec<Id>)> {
        let Some(couple) = self.origine.get(&p).map(|c| &self.couples[c]) else { return Vec::new() };
        let de = |parent: Option<Id>| parent.into_iter().flat_map(|x| self.enfants(x)).collect::<Ensemble<Id>>();
        let (du_pere, de_la_mere) = (de(couple.pere), de(couple.mere));
        // deux parents inconnus n'ont d'enfants que par leur union ; deux connus peuvent en avoir plusieurs, une par fichier
        let entiers: Ensemble<Id> = couple.enfants.iter().chain(du_pere.intersection(&de_la_mere)).copied().collect();
        let sans_elle = |siens: &Ensemble<Id>| siens.iter().filter(|e| **e != p).copied().collect::<Vec<_>>();
        let demis = |siens: &Ensemble<Id>| siens.difference(&entiers).copied().collect::<Vec<_>>();
        vec![(Communs::LesDeux, sans_elle(&entiers)), (Communs::Pere, demis(&du_pere)), (Communs::Mere, demis(&de_la_mere))]
    }

    pub fn fratrie_entiere(&self, a: Id, b: Id) -> bool {
        self.origine.get(&a).is_some_and(|c| Some(c) == self.origine.get(&b))
    }
}

#[cfg(test)]
pub mod essais {
    use super::*;

    /// Couples (père, mère, enfants), 0 pour un inconnu, numérotés à partir de 1 dans l'ordre des unions.
    pub fn graphe(couples: &[(Id, Id, &[Id])]) -> Graphe {
        let connu = |p: Id| Some(p).filter(|p| *p != 0);
        let mut g = Graphe { couples: Table::default(), origine: Table::default(), unions: Table::default() };
        for (k, (pere, mere, enfants)) in (1..).zip(couples) {
            let couple = Couple { pere: connu(*pere), mere: connu(*mere), enfants: enfants.to_vec(), annee: None, maries: true };
            for p in couple.parents() {
                g.unions.entry(p).or_default().push(k);
            }
            for e in *enfants {
                g.origine.entry(*e).or_insert(k);
            }
            g.couples.insert(k, couple);
        }
        g
    }

    #[test]
    fn un_enfant_n_est_garde_qu_une_fois() {
        let mut unions = [(None, vec![5, 6]), (Some(2), vec![5]), (Some(3), vec![5, 7])];
        enfants_une_fois(&mut unions);
        assert_eq!(unions, [(None, vec![6]), (Some(2), vec![5]), (Some(3), vec![7])]);
    }

    #[test]
    fn fratrie_et_demis() {
        use Communs::{LesDeux, Mere, Pere};
        // 1 a deux frères de mêmes parents, dont un par une seconde union des mêmes ; 5 par le père, 8 par la mère ; 20 et 21 : parents inconnus
        let g = graphe(&[(2, 3, &[1, 4]), (2, 6, &[5]), (7, 3, &[8]), (2, 3, &[9]), (0, 0, &[20, 21]), (30, 0, &[31])]);
        assert_eq!(g.fratrie(1), [(LesDeux, vec![4, 9]), (Pere, vec![5]), (Mere, vec![8])]);
        assert_eq!(g.fratrie(20), [(LesDeux, vec![21]), (Pere, vec![]), (Mere, vec![])]);
        assert!(g.fratrie(31).iter().all(|(_, siens)| siens.is_empty())); // enfant unique
        assert!(g.fratrie(2).is_empty()); // parents inconnus
    }

    #[test]
    fn une_boucle_ne_tourne_pas_sans_fin() {
        let g = graphe(&[(1, 2, &[3]), (3, 0, &[1])]);
        assert_eq!(g.ascendants(1).into_iter().collect::<Vec<_>>(), [(1, 0), (3, 1), (2, 2)]);
        assert_eq!(g.descendants(1).into_iter().collect::<Vec<_>>(), [1, 3]);
    }
}
