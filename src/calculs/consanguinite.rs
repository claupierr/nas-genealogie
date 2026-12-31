//! Parents apparentés : coefficient de consanguinité de chacun, et toutes les branches par lesquelles deux personnes sont liées par le sang.

use std::collections::BinaryHeap;

use crate::stockage::graphe::Graphe;
use crate::tables::{Id, Table};

/// Branches rendues ; les suivantes, plus longues, sont seulement comptées.
const BRANCHES: usize = 20;
/// Chemins suivis depuis une personne, puis paires de chemins comparées : au-delà, des données aberrantes feraient attendre sans fin.
const CHEMINS_MAX: usize = 50_000;
const PAIRES_MAX: usize = 100_000;

/// Seules y sont les personnes dont le nombre n'est pas nul, d'après les ancêtres connus.
pub struct Coefficients {
    /// Probabilité que les deux exemplaires d'un même gène viennent d'un seul ancêtre : 1/16 si les parents sont cousins germains, rien sans ancêtre commun.
    propres: Table<Id, f64>,
    /// Consanguinité ancestrale de Ballou, la personne comprise : probabilité qu'un de ses gènes soit passé par quelqu'un, elle ou un ancêtre, qui en avait
    /// reçu deux fois le même. Diluée de moitié à chaque génération, là où le coefficient propre retombe à zéro dès que les parents ne sont pas apparentés.
    transmises: Table<Id, f64>,
}

/// Personnes rangées ancêtres d'abord. Une boucle dans les données est coupée au lien qui la ferme.
struct Rangees {
    rang: Table<Id, usize>,
    /// Rangs de ses parents connus.
    parents: Vec<Vec<usize>>,
}

impl Rangees {
    fn de(graphe: &Graphe) -> Self {
        let mut rangees = Self { rang: Table::default(), parents: Vec::new() };
        let mut en_cours: Table<Id, ()> = Table::default();
        for &depart in graphe.origine.keys() {
            let mut pile = vec![(depart, false)];
            while let Some((p, parents_faits)) = pile.pop() {
                if parents_faits {
                    en_cours.swap_remove(&p);
                    let siens = graphe.parents(p).filter_map(|q| rangees.rang.get(&q).copied()).collect();
                    rangees.rang.insert(p, rangees.parents.len());
                    rangees.parents.push(siens);
                } else if !rangees.rang.contains_key(&p) && en_cours.insert(p, ()).is_none() {
                    pile.push((p, true));
                    pile.extend(graphe.parents(p).map(|q| (q, false)));
                }
            }
        }
        rangees
    }
}

impl Coefficients {
    /// Des ancêtres vers les descendants : le coefficient d'une personne dépend de ceux de ses ancêtres. Exact, sans énumérer les chemins.
    pub fn calculer(graphe: &Graphe) -> Self {
        let rangees = Rangees::de(graphe);
        let mut coefficients = vec![0.0; rangees.parents.len()];
        let mut transmises = vec![0.0; rangees.parents.len()];
        let mut parts = vec![[0.0; 2]; rangees.parents.len()];
        let mut des_couples: Table<(usize, usize), f64> = Table::default(); // frères et sœurs ont le même
        for (r, parents) in rangees.parents.iter().enumerate() {
            if let [pere, mere] = parents[..] {
                coefficients[r] =
                    *des_couples.entry((pere, mere)).or_insert_with(|| parente(&rangees.parents, &coefficients[..r], &mut parts, pere, mere));
            }
            let recue = parents.iter().map(|p| transmises[*p]).sum::<f64>() / 2.0;
            transmises[r] = recue + (1.0 - recue) * coefficients[r];
        }
        let connus = |valeurs: &[f64]| rangees.rang.iter().map(|(p, r)| (*p, valeurs[*r])).filter(|(_, v)| *v > 0.0).collect();
        Self { propres: connus(&coefficients), transmises: connus(&transmises) }
    }

    pub fn de(&self, p: Id) -> Option<f64> {
        self.propres.get(&p).copied()
    }

    pub fn transmise(&self, p: Id) -> Option<f64> {
        self.transmises.get(&p).copied()
    }
}

/// Probabilité qu'un gène pris au hasard chez l'un et chez l'autre vienne du même ancêtre. `parts` : à zéro, et rendu à zéro.
fn parente(parents: &[Vec<usize>], coefficients: &[f64], parts: &mut [[f64; 2]], a: usize, b: usize) -> f64 {
    parts[a][0] += 1.0;
    parts[b][1] += 1.0;
    // le dernier rang d'abord : quand vient le tour d'un ancêtre, tout ce que ses descendants lui doivent est compté
    let mut suite = BinaryHeap::from([a, b]);
    let mut somme = 0.0;
    while let Some(x) = suite.pop() {
        while suite.peek() == Some(&x) {
            suite.pop();
        }
        let [de_a, de_b] = std::mem::take(&mut parts[x]);
        if de_a > 0.0 && de_b > 0.0 {
            somme += de_a * de_b * (1.0 - parents[x].iter().map(|y| (1.0 + coefficients[*y]) / 4.0).sum::<f64>());
        }
        for &y in &parents[x] {
            parts[y][0] += de_a / 2.0;
            parts[y][1] += de_b / 2.0;
            suite.push(y);
        }
    }
    somme / 2.0
}

/// Un lien de sang : deux lignes qui montent sans se croiser jusqu'au même ancêtre, ou au même couple.
#[derive(Debug, PartialEq)]
pub struct Branche {
    /// Un, ou les deux conjoints dont descendent les deux lignes, le père d'abord.
    pub ancetres: Vec<Id>,
    /// De chacune des deux personnes à `ancetres[0]`, extrémités comprises. Une seule personne : c'est elle, l'ancêtre.
    pub lignes: [Vec<Id>; 2],
}

impl Branche {
    pub fn montees(&self) -> i64 {
        self.lignes[0].len() as i64 - 1
    }

    pub fn descentes(&self) -> i64 {
        self.lignes[1].len() as i64 - 1
    }

    /// De la première personne à la seconde.
    pub fn chemin(&self) -> impl Iterator<Item = Id> + '_ {
        self.lignes[0].iter().chain(self.lignes[1].iter().rev().skip(1)).copied()
    }
}

#[derive(Default)]
pub struct Branches {
    /// De la plus courte à la plus longue.
    pub trouvees: Vec<Branche>,
    /// Avec celles qui ne sont pas rendues.
    pub total: usize,
}

/// Tous les chemins qui montent d'une personne. Un pas : la personne atteinte, et le pas d'avant.
struct Montees {
    pas: Vec<(Id, Option<usize>)>,
    /// Personne → pas qui l'atteignent.
    vers: Table<Id, Vec<usize>>,
}

impl Montees {
    fn de(graphe: &Graphe, depart: Id) -> Self {
        let mut montees = Self { pas: vec![(depart, None)], vers: Table::from_iter([(depart, vec![0])]) };
        let mut rang = 0;
        while rang < montees.pas.len() && montees.pas.len() < CHEMINS_MAX {
            for q in graphe.parents(montees.pas[rang].0) {
                if !montees.en_redescendant(rang).any(|x| x == q) {
                    montees.vers.entry(q).or_default().push(montees.pas.len());
                    montees.pas.push((q, Some(rang)));
                }
            }
            rang += 1;
        }
        montees
    }

    fn en_redescendant(&self, pas: usize) -> impl Iterator<Item = Id> + '_ {
        std::iter::successors(Some(pas), |k| self.pas[*k].1).map(|k| self.pas[k].0)
    }

    fn ligne(&self, pas: usize) -> Vec<Id> {
        let mut ligne: Vec<Id> = self.en_redescendant(pas).collect();
        ligne.reverse();
        ligne
    }
}

pub fn branches(graphe: &Graphe, a: Id, b: Id) -> Branches {
    if a == b {
        return Branches::default();
    }
    let (de_a, de_b) = (Montees::de(graphe, a), Montees::de(graphe, b));
    // deux conjoints ont les mêmes derniers pas avant eux : ils ne font qu'une branche
    let mut trouvees: Table<(Option<usize>, Option<usize>), Vec<(usize, usize)>> = Table::default();
    let paires = de_a.vers.iter().filter_map(|(x, siens)| Some((siens, de_b.vers.get(x)?)));
    for (u, v) in paires.flat_map(|(siens, autres)| siens.iter().flat_map(move |u| autres.iter().map(move |v| (*u, *v)))).take(PAIRES_MAX) {
        let (avant_u, avant_v) = (de_a.pas[u].1, de_b.pas[v].1);
        let dessous = |m: &Montees, avant: Option<usize>| avant.map(|k| m.en_redescendant(k).collect::<Vec<_>>()).unwrap_or_default();
        if avant_u.zip(avant_v).is_some_and(|(j, k)| de_a.pas[j].0 == de_b.pas[k].0) {
            continue; // le même enfant : les deux lignes se sont déjà rejointes
        }
        let siens = dessous(&de_a, avant_u);
        if !dessous(&de_b, avant_v).iter().any(|p| siens.contains(p)) {
            trouvees.entry((avant_u, avant_v)).or_default().push((u, v));
        }
    }
    let mut branches: Vec<Branche> = trouvees
        .values()
        .map(|sommets| {
            let (u, v) = sommets[0];
            Branche { ancetres: sommets.iter().map(|(u, _)| de_a.pas[*u].0).collect(), lignes: [de_a.ligne(u), de_b.ligne(v)] }
        })
        .collect();
    branches.sort_by_key(|b| (b.montees() + b.descentes(), b.montees()));
    let total = branches.len();
    branches.truncate(BRANCHES);
    Branches { trouvees: branches, total }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::stockage::graphe::essais::graphe;

    type Familles<'f> = &'f [(Id, Id, &'f [Id])];

    const FRATRIE: Familles = &[(1, 2, &[3, 4]), (3, 4, &[9])];
    const ONCLE: Familles = &[(1, 2, &[3, 4]), (4, 5, &[6]), (3, 6, &[9])];
    const GERMAINS: Familles = &[(1, 2, &[3, 4]), (3, 5, &[6]), (4, 7, &[8]), (6, 8, &[9])];
    const DEMI_GERMAINS: Familles = &[(1, 2, &[3]), (1, 10, &[4]), (3, 5, &[6]), (4, 7, &[8]), (6, 8, &[9])];
    const ISSUS: Familles = &[(1, 2, &[3, 4]), (3, 0, &[5]), (0, 4, &[6]), (5, 0, &[7]), (0, 6, &[8]), (7, 8, &[9])];
    /// L'ancêtre commun, 3, a des parents frère et sœur.
    const ANCETRE_CONSANGUIN: Familles = &[(11, 12, &[1, 2]), (1, 2, &[3]), (3, 20, &[4]), (3, 21, &[5]), (4, 5, &[9])];
    /// Deux frères ont épousé deux sœurs : leurs enfants sont cousins des deux côtés.
    const DOUBLES_GERMAINS: Familles = &[(1, 2, &[3, 4]), (11, 12, &[13, 14]), (3, 13, &[6]), (4, 14, &[8]), (6, 8, &[9])];
    const PERE_ET_FILLE: Familles = &[(1, 2, &[3]), (1, 3, &[9])];

    /// Formule de Wright : une boucle par ancêtre commun et par paire de lignes.
    fn par_les_chemins(g: &Graphe, p: Id, coefficients: &Coefficients) -> f64 {
        let Some((Some(pere), Some(mere))) = g.pere_et_mere(p) else { return 0.0 };
        let boucle = |b: &Branche| {
            let ancetres = b.ancetres.iter().map(|x| 1.0 + coefficients.de(*x).unwrap_or(0.0)).sum::<f64>();
            ancetres * 0.5_f64.powi((b.montees() + b.descentes() + 1) as i32)
        };
        branches(g, pere, mere).trouvees.iter().map(boucle).sum()
    }

    #[test]
    fn coefficients_connus() {
        for (nom, familles, attendu, liens) in [
            ("frère et sœur", FRATRIE, 0.25, 1),
            ("oncle et nièce", ONCLE, 0.125, 1),
            ("père et fille", PERE_ET_FILLE, 0.25, 1),
            ("cousins germains", GERMAINS, 1.0 / 16.0, 1),
            ("demi-cousins germains", DEMI_GERMAINS, 1.0 / 32.0, 1),
            ("issus de germains", ISSUS, 1.0 / 64.0, 1),
            ("ancêtre consanguin", ANCETRE_CONSANGUIN, 0.125 * 1.25, 1),
            ("doubles cousins germains", DOUBLES_GERMAINS, 0.125, 2),
        ] {
            let g = graphe(familles);
            let c = Coefficients::calculer(&g);
            assert_eq!(c.de(9), Some(attendu), "{nom}");
            assert_eq!(c.de(1), None, "{nom}");
            let (pere, mere) = g.pere_et_mere(9).map(|(p, m)| (p.unwrap(), m.unwrap())).unwrap();
            assert_eq!(branches(&g, pere, mere).total, liens, "{nom}");
            for p in g.origine.keys() {
                assert_eq!(par_les_chemins(&g, *p, &c), c.de(*p).unwrap_or(0.0), "{nom}, {p}");
            }
        }
    }

    #[test]
    fn sans_ancetre_commun_ou_parent_inconnu() {
        let g = graphe(&[(1, 2, &[3]), (4, 5, &[6]), (3, 6, &[7]), (3, 0, &[8])]);
        let c = Coefficients::calculer(&g);
        assert!([3, 6, 7, 8, 1, 99].iter().all(|p| c.de(*p).is_none()));
        assert_eq!(branches(&g, 3, 6).total + branches(&g, 7, 7).total + branches(&g, 7, 99).total, 0);
    }

    /// 9, enfant de cousins germains (1/16), puis ses descendants : la moitié à chaque génération, plus ce que chacun ajoute.
    #[test]
    fn transmise_de_moitie_a_chaque_generation() {
        let g = graphe(&[GERMAINS, &[(9, 30, &[31, 32]), (31, 0, &[33]), (31, 32, &[34])]].concat());
        let c = Coefficients::calculer(&g);
        assert_eq!([9, 31, 33].map(|p| c.transmise(p)), [Some(1.0 / 16.0), Some(1.0 / 32.0), Some(1.0 / 64.0)]);
        assert_eq!([31, 33].map(|p| c.de(p)), [None, None]);
        assert!([6, 8, 30, 1, 99].iter().all(|p| c.transmise(*p).is_none()));
        let propre = c.de(34).unwrap(); // enfant d'un frère et d'une sœur qui la transmettent déjà
        assert!(propre > 0.25);
        assert_eq!(c.transmise(34), Some(1.0 / 32.0 + 31.0 / 32.0 * propre));
    }

    #[test]
    fn cousins_par_un_couple() {
        let trouvees = branches(&graphe(GERMAINS), 6, 8).trouvees;
        assert_eq!(trouvees, [Branche { ancetres: vec![1, 2], lignes: [vec![6, 3, 1], vec![8, 4, 1]] }]);
        assert_eq!(trouvees[0].chemin().collect::<Vec<_>>(), [6, 3, 1, 4, 8]);
        assert_eq!((trouvees[0].montees(), trouvees[0].descentes()), (2, 2));
    }

    /// 9 descend de 1 par son père et par sa mère, celle-ci à une génération de plus.
    #[test]
    fn ascendant_par_deux_branches() {
        let g = graphe(ONCLE);
        let chemins = |a, b| branches(&g, a, b).trouvees.iter().map(|x| x.chemin().collect::<Vec<_>>()).collect::<Vec<_>>();
        assert_eq!(chemins(9, 1), [vec![9, 3, 1], vec![9, 6, 4, 1]]);
        assert_eq!(chemins(1, 9), [vec![1, 3, 9], vec![1, 4, 6, 9]]);
        assert_eq!(chemins(9, 4), [vec![9, 6, 4], vec![9, 3, 1, 4]]); // sa grand-mère, qui est aussi sa tante
        assert_eq!(branches(&g, 9, 4).trouvees[1].ancetres, [1, 2]);
    }

    #[test]
    fn une_boucle_ne_tourne_pas_sans_fin() {
        let g = graphe(&[(1, 2, &[3]), (3, 0, &[1]), (3, 4, &[5, 6]), (5, 6, &[7])]);
        assert!(Coefficients::calculer(&g).de(7).is_some_and(|c| c >= 0.25));
        assert!(branches(&g, 5, 6).total >= 1);
    }

    /// Des doubles cousins à chaque génération : les chemins doublent, le calcul reste immédiat et la réponse bornée.
    #[test]
    fn chemins_innombrables() {
        let enfants: Vec<[Id; 2]> = (1..40).map(|k| [2 * k + 1, 2 * k + 2]).collect();
        let familles: Vec<(Id, Id, &[Id])> = enfants.iter().map(|e| (e[0] - 2, e[0] - 1, &e[..])).collect();
        let g = graphe(&familles);
        let b = branches(&g, 79, 80);
        assert!(b.trouvees.len() <= BRANCHES && b.total >= b.trouvees.len());
        assert!(Coefficients::calculer(&g).de(80).is_some_and(|c| c > 0.9 && c < 1.0));
    }
}
