//! Cousins d'une personne, de la même génération qu'elle : autant de générations montées que descendues. Au premier degré, les cousins germains ;
//! au n-ième, les descendants, n générations plus bas, des frères et sœurs de ses ascendants de la n-ième génération.

use crate::stockage::graphe::Graphe;
use crate::tables::{Ensemble, Id};

/// Au-delà, des milliers de personnes sans rien pouvoir lire.
pub const DEGRE_MAX: usize = 5;

/// Ce que des frères et sœurs ont en commun avec un ascendant.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Parents {
    LesDeux,
    Pere,
    Mere,
}

/// Oncle ou tante qui mène à un cousin, ou ce cousin lui-même, sans enfants.
#[derive(Debug, PartialEq, Eq)]
pub struct Noeud {
    pub personne: Id,
    pub enfants: Vec<Noeud>,
}

#[derive(Debug, PartialEq, Eq)]
pub struct Fratrie {
    pub ascendant: Id,
    /// De l'ascendant et de ses frères et sœurs.
    pub generation: usize,
    pub communs: Parents,
    pub membres: Vec<Noeud>,
}

pub struct Cousins {
    /// Par degré, du premier au dernier.
    pub nombres: [usize; DEGRE_MAX],
    /// Des seuls degrés demandés, du plus proche au plus lointain.
    pub fratries: Vec<Fratrie>,
}

struct Parcours<'g> {
    graphe: &'g Graphe,
    /// La lignée, les frères et sœurs, et les cousins déjà trouvés : chacun compte une fois, à son degré le plus proche.
    connus: Ensemble<Id>,
    /// Déjà suivis, à cette génération.
    suivis: Ensemble<(Id, usize)>,
    trouves: usize,
}

impl Parcours<'_> {
    /// Cette personne et ceux de ses descendants qui mènent à un nouveau cousin ; None s'il n'y en a pas.
    fn descendre(&mut self, personne: Id, generation: usize) -> Option<Noeud> {
        if !self.suivis.insert((personne, generation)) {
            return None;
        }
        if generation == 0 {
            let nouveau = self.connus.insert(personne);
            self.trouves += usize::from(nouveau);
            return nouveau.then(|| Noeud { personne, enfants: Vec::new() });
        }
        let enfants: Vec<Id> = self.graphe.enfants(personne).collect();
        let enfants: Vec<Noeud> = enfants.into_iter().filter_map(|e| self.descendre(e, generation - 1)).collect();
        (!enfants.is_empty()).then_some(Noeud { personne, enfants })
    }
}

/// Frères et sœurs, demi-frères et demi-sœurs, avec les parents qu'ils partagent.
fn fratrie(graphe: &Graphe, p: Id) -> Vec<(Parents, Vec<Id>)> {
    let Some((pere, mere)) = graphe.pere_et_mere(p) else { return Vec::new() };
    let de = |parent: Option<Id>| parent.into_iter().flat_map(|x| graphe.enfants(x)).filter(|e| *e != p).collect::<Ensemble<Id>>();
    let (du_pere, de_la_mere) = (de(pere), de(mere));
    let entiers = |e: &Id| du_pere.contains(e) && de_la_mere.contains(e) || graphe.fratrie_entiere(p, *e);
    let (mut tous, mut par_lui, mut par_elle) = (Vec::new(), Vec::new(), Vec::new());
    for e in &du_pere {
        if entiers(e) { tous.push(*e) } else { par_lui.push(*e) }
    }
    for e in &de_la_mere {
        if !entiers(e) {
            par_elle.push(*e)
        } else if !du_pere.contains(e) {
            tous.push(*e)
        }
    }
    vec![(Parents::LesDeux, tous), (Parents::Pere, par_lui), (Parents::Mere, par_elle)]
}

/// `degre` : jusqu'où les rendre, 0 pour seulement les compter.
pub fn rassembler(graphe: &Graphe, centre: Id, degre: usize) -> Cousins {
    let mut connus = graphe.lignee(centre, false);
    connus.extend(fratrie(graphe, centre).into_iter().flat_map(|(_, freres)| freres));
    let mut parcours = Parcours { graphe, connus, suivis: Ensemble::default(), trouves: 0 };
    let mut cousins = Cousins { nombres: [0; DEGRE_MAX], fratries: Vec::new() };
    let mut ascendants = Ensemble::from_iter([centre]);
    for generation in 1..=DEGRE_MAX {
        ascendants = ascendants.iter().flat_map(|p| graphe.parents(*p)).collect();
        for ascendant in &ascendants {
            for (communs, freres) in fratrie(graphe, *ascendant) {
                let ailleurs = freres.into_iter().filter(|p| !ascendants.contains(p));
                let membres: Vec<Noeud> = ailleurs.filter_map(|p| parcours.descendre(p, generation)).collect();
                if generation <= degre && !membres.is_empty() {
                    cousins.fratries.push(Fratrie { ascendant: *ascendant, generation, communs, membres });
                }
            }
        }
        cousins.nombres[generation - 1] = std::mem::take(&mut parcours.trouves);
    }
    cousins
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::stockage::graphe::essais::graphe;

    fn feuilles(noeuds: &[Noeud]) -> Vec<Id> {
        noeuds.iter().flat_map(|n| if n.enfants.is_empty() { vec![n.personne] } else { feuilles(&n.enfants) }).collect()
    }

    fn par_degre(g: &Graphe, centre: Id) -> Vec<Vec<Id>> {
        let c = rassembler(g, centre, DEGRE_MAX);
        let de = |n| c.fratries.iter().filter(|f| f.generation == n).flat_map(|f| feuilles(&f.membres)).collect::<Vec<_>>();
        let trouves: Vec<Vec<Id>> = (1..=DEGRE_MAX).map(de).collect();
        assert_eq!(c.nombres.to_vec(), trouves.iter().map(Vec::len).collect::<Vec<_>>());
        assert_eq!((rassembler(g, centre, 0).nombres, rassembler(g, centre, 0).fratries.len()), (c.nombres, 0));
        trouves
    }

    /// Deux lignées de père en fils depuis le couple (100, 200) : 1 et 51 y remontent en n + 1 générations ; ils sont cousins au n-ième degré.
    #[test]
    fn degres() {
        for n in 1..=6 {
            let enfants: Vec<[Id; 1]> = (0..=n).map(|k| [k + 1]).chain((0..=n).map(|k| [k + 51])).collect();
            let mut couples: Vec<(Id, Id, &[Id])> = Vec::new();
            for k in 1..=n {
                couples.push((k + 1, 0, &enfants[usize::try_from(k - 1).unwrap()]));
                couples.push((k + 51, 0, &enfants[usize::try_from(n + k).unwrap()]));
            }
            let sommet = [n + 1, n + 51];
            couples.push((100, 200, &sommet));
            let mut attendus = vec![Vec::new(); DEGRE_MAX];
            if let Some(d) = attendus.get_mut(usize::try_from(n - 1).unwrap()) {
                d.push(51);
            }
            assert_eq!(par_degre(&graphe(&couples), 1), attendus, "{n}");
        }
    }

    /// Ni les oncles sans enfant, ni les cousins d'une autre génération, ni la fratrie, même par un seul parent.
    #[test]
    fn seuls_ceux_qui_menent_a_un_cousin() {
        let g = graphe(&[(2, 3, &[1, 4]), (2, 5, &[6]), (7, 8, &[2, 9, 10]), (9, 0, &[11, 12]), (11, 0, &[13]), (4, 0, &[14])]);
        let c = rassembler(&g, 1, 5);
        let feuille = |personne| Noeud { personne, enfants: Vec::new() };
        assert_eq!(
            c.fratries,
            vec![Fratrie {
                ascendant: 2,
                generation: 1,
                communs: Parents::LesDeux,
                membres: vec![Noeud { personne: 9, enfants: vec![feuille(11), feuille(12)] }]
            }]
        );
    }

    /// Le parent partagé est dit ; un autre parent inconnu des deux côtés, dans la même union, n'en fait pas des demi-frères.
    #[test]
    fn demi_cousins() {
        let g = graphe(&[(2, 3, &[1]), (4, 5, &[2]), (4, 6, &[7]), (8, 5, &[9]), (7, 0, &[10]), (9, 0, &[11]), (0, 12, &[3, 13]), (13, 0, &[14])]);
        let dits: Vec<_> = rassembler(&g, 1, 1).fratries.iter().map(|f| (f.ascendant, f.communs, feuilles(&f.membres))).collect();
        assert_eq!(dits, vec![(2, Parents::Pere, vec![10]), (2, Parents::Mere, vec![11]), (3, Parents::LesDeux, vec![14])]);
    }

    /// Deux frères et deux sœurs mariés entre eux : leurs enfants sont cousins des deux côtés, une seule fois. Puis au plus proche de deux degrés.
    #[test]
    fn une_seule_fois() {
        let g = graphe(&[(2, 3, &[1]), (4, 5, &[2, 6]), (7, 8, &[3, 9]), (6, 9, &[10])]);
        assert_eq!(par_degre(&g, 1)[..2], [vec![10], vec![]]);
        // 20 : cousin germain par son père (6, frère de 2), issu de germains par sa mère (22, fille d'un frère de 5)
        let g = graphe(&[(2, 3, &[1]), (4, 5, &[2, 6]), (30, 31, &[5, 32]), (32, 0, &[22, 23]), (6, 22, &[20]), (23, 0, &[24])]);
        assert_eq!(par_degre(&g, 1)[..2], [vec![20], vec![24]]);
    }

    /// Grands-parents eux-mêmes frère et sœur (implexe) : ils ne sont pas les oncles l'un de l'autre. Puis une boucle dans les données.
    #[test]
    fn implexe_et_boucle() {
        let g = graphe(&[(2, 3, &[1]), (4, 0, &[2]), (5, 0, &[3]), (6, 7, &[4, 5, 8]), (8, 0, &[9]), (9, 0, &[10])]);
        assert_eq!(par_degre(&g, 1)[..2], [vec![], vec![10]]);
        assert_eq!(par_degre(&graphe(&[(2, 0, &[1, 3]), (1, 0, &[2]), (3, 0, &[4])]), 1).len(), DEGRE_MAX);
    }
}
