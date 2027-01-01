//! Lien entre deux personnes : chemin le plus court par les parents, les enfants et les conjoints, puis son nom, en mots de tous les jours.

use crate::stockage::graphe::Graphe;
use crate::tables::{Id, Table};

/// Pas entre deux personnes d'un chemin : vers un parent, un enfant ou un conjoint.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Pas {
    Monte,
    Descend,
    Union,
}

impl Pas {
    /// Tel que la page le lit.
    pub fn nombre(self) -> i8 {
        match self {
            Self::Monte => 1,
            Self::Descend => -1,
            Self::Union => 0,
        }
    }
}

pub struct Etape {
    /// « cousin », tel que : la personne précédente est le « lien » de `personne`.
    pub lien: String,
    pub personne: Id,
    pub alliance: bool,
}

/// Personnes du chemin le plus court, extrémités comprises ; vide si rien ne les relie.
pub fn chemin(graphe: &Graphe, depart: Id, arrivee: Id) -> Vec<Id> {
    let mut venu: Table<Id, Option<Id>> = Table::from_iter([(depart, None)]);
    let mut rang = 0;
    while let Some((&p, _)) = venu.get_index(rang) {
        if p == arrivee {
            break;
        }
        for q in graphe.parents(p).chain(graphe.conjoints(p)).chain(graphe.enfants(p)) {
            venu.entry(q).or_insert(Some(p));
        }
        rang += 1;
    }
    let Some(mut avant) = venu.get(&arrivee).copied() else { return Vec::new() };
    let mut suite = vec![arrivee];
    while let Some(p) = avant {
        suite.push(p);
        avant = venu[&p];
    }
    suite.reverse();
    suite
}

/// « père » (1), « grand-père » (2), « arrière-grand-père » (3)…
fn prefixer((seul, compose): (&str, &str), generations: i64) -> String {
    if generations == 1 { seul.to_owned() } else { "arrière-".repeat(generations as usize - 2) + compose }
}

/// Lien d'une personne à une autre : `montees` générations jusqu'à l'ancêtre commun, puis `descentes` jusqu'à l'autre.
fn nommer(montees: i64, descentes: i64, femme: bool, demi: bool) -> String {
    let selon = |f: &'static str, m: &'static str| if femme { f } else { m };
    let mots = |f: (&'static str, &'static str), m: (&'static str, &'static str)| if femme { f } else { m };
    match (montees, descentes) {
        (0, 6..) => format!("ancêtre à la {descentes}e génération"),
        (0, _) => prefixer(mots(("mère", "grand-mère"), ("père", "grand-père")), descentes),
        (6.., 0) => format!("{} à la {montees}e génération", selon("descendante", "descendant")),
        (_, 0) => prefixer(mots(("fille", "petite-fille"), ("fils", "petit-fils")), montees),
        (1, 1) => format!("{}{}", if demi { "demi-" } else { "" }, selon("sœur", "frère")),
        (1, 7..) => format!("{} d'un ancêtre à la {}e génération", selon("sœur", "frère"), descentes - 1),
        (1, _) => prefixer(mots(("tante", "grand-tante"), ("oncle", "grand-oncle")), descentes - 1),
        (7.., 1) => format!("{} à la {}e génération d'un frère ou d'une sœur", selon("descendante", "descendant"), montees - 1),
        (_, 1) => prefixer(mots(("nièce", "petite-nièce"), ("neveu", "petit-neveu")), montees - 1),
        _ => {
            let cousin = selon("cousine", "cousin");
            let nom = match montees.min(descentes) - 1 {
                1 => cousin.to_owned(),
                degre => format!("{cousin} au {degre}e degré"),
            };
            match (montees - descentes).abs() {
                0 => nom,
                1 => format!("{nom} à 1 génération d'écart"),
                ecart => format!("{nom} à {ecart} générations d'écart"),
            }
        }
    }
}

/// De a à b, voisins dans un chemin. Un enfant peut avoir un second couple de parents, venu d'un autre fichier : il compte aussi.
pub fn pas(graphe: &Graphe, a: Id, b: Id) -> Pas {
    if graphe.enfants(b).any(|e| e == a) {
        Pas::Monte
    } else if graphe.enfants(a).any(|e| e == b) {
        Pas::Descend
    } else {
        Pas::Union
    }
}

/// Découpe le chemin en liens de sang et en unions : « femme de Paul, cousin d'Henri » ; un mot suffit à la proche belle-famille : « belle-sœur d'Henri ».
pub fn decrire(graphe: &Graphe, suite: &[Id], femme: impl Fn(Id) -> bool) -> Vec<Etape> {
    let mut etapes = Vec::new();
    let Some((mut debut, dernier)) = suite.first().copied().zip(suite.last().copied()) else { return etapes };
    if let Some(mot) = belle_famille(graphe, suite, femme(debut)) {
        return vec![Etape { lien: mot.to_owned(), personne: dernier, alliance: true }];
    }
    let (mut montees, mut descentes) = (0, 0);
    let lien = |debut, fin, montees, descentes| {
        let lien = || nommer(montees, descentes, femme(debut), !graphe.fratrie_entiere(debut, fin));
        (montees > 0 || descentes > 0).then(|| Etape { lien: lien(), personne: fin, alliance: false })
    };
    for (&a, &b) in suite.iter().zip(&suite[1..]) {
        let pas = pas(graphe, a, b);
        if pas == Pas::Union || pas == Pas::Monte && descentes > 0 {
            etapes.extend(lien(debut, a, montees, descentes)); // les deux parents d'un même enfant n'ont pas de sang commun
            (debut, montees, descentes) = (a, 0, 0);
        }
        match pas {
            Pas::Union => {
                let mot = match (graphe.maries(a, b), femme(a)) {
                    (true, true) => "femme",
                    (true, false) => "mari",
                    (false, true) => "conjointe",
                    (false, false) => "conjoint",
                };
                etapes.push(Etape { lien: mot.to_owned(), personne: b, alliance: true });
                debut = b;
            }
            Pas::Monte => montees += 1,
            Pas::Descend => descentes += 1,
        }
    }
    etapes.extend(lien(debut, dernier, montees, descentes));
    etapes
}

/// Ce que la première personne est pour la dernière, si un seul mariage les sépare et que l'usage a un mot pour le dire.
fn belle_famille(graphe: &Graphe, suite: &[Id], femme: bool) -> Option<&'static str> {
    let pas: Vec<Pas> = suite.iter().zip(&suite[1..]).map(|(a, b)| pas(graphe, *a, *b)).collect();
    let union = pas.iter().position(|p| *p == Pas::Union).filter(|k| graphe.maries(suite[*k], suite[k + 1]))?;
    let (elle, lui) = match (union, &pas[..]) {
        (0, [_, Pas::Monte]) => ("belle-fille", "gendre"),
        (0, [_, Pas::Descend]) | (1, [Pas::Descend, _]) => ("belle-mère", "beau-père"),
        (1, [Pas::Monte, _]) => ("belle-fille", "beau-fils"),
        (0, [_, Pas::Monte, Pas::Descend]) | (2, [Pas::Monte, Pas::Descend, _]) => ("belle-sœur", "beau-frère"),
        _ => return None,
    };
    Some(if femme { elle } else { lui })
}

/// Nom d'un lien de sang de a à b, dont on connaît les générations.
pub fn nom_du_lien(graphe: &Graphe, (a, b): (Id, Id), montees: i64, descentes: i64, femme: bool) -> String {
    nommer(montees, descentes, femme, !graphe.fratrie_entiere(a, b))
}

/// Nom du lien de sang le plus proche de a à b, s'il existe.
pub fn par_le_sang(graphe: &Graphe, a: Id, b: Id, femme: bool) -> Option<String> {
    if a == b {
        return None;
    }
    let (de_a, de_b) = (graphe.ascendants(a), graphe.ascendants(b));
    let (_, montees, descentes) = de_a.iter().filter_map(|(x, n)| de_b.get(x).map(|m| (n + m, *n, *m))).min()?;
    Some(nom_du_lien(graphe, (a, b), montees, descentes, femme))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::stockage::graphe::essais::graphe;

    #[test]
    fn noms_des_liens() {
        for (montees, descentes, femme, attendu) in [
            (0, 1, true, "mère"),
            (0, 3, false, "arrière-grand-père"),
            (0, 6, false, "ancêtre à la 6e génération"),
            (5, 0, true, "arrière-arrière-arrière-petite-fille"),
            (6, 0, true, "descendante à la 6e génération"),
            (1, 1, false, "demi-frère"),
            (1, 2, true, "tante"),
            (1, 4, false, "arrière-grand-oncle"),
            (1, 7, true, "sœur d'un ancêtre à la 6e génération"),
            (3, 1, false, "petit-neveu"),
            (7, 1, false, "descendant à la 6e génération d'un frère ou d'une sœur"),
            (2, 2, false, "cousin"),
            (3, 3, true, "cousine au 2e degré"),
            (3, 4, true, "cousine au 2e degré à 1 génération d'écart"),
            (4, 6, false, "cousin au 3e degré à 2 générations d'écart"),
        ] {
            assert_eq!(nommer(montees, descentes, femme, true), attendu);
        }
    }

    /// 1 et 2, parents de 3 et 4 ; 3 et 5, parents de 6.
    #[test]
    fn chemin_par_une_union() {
        let g = graphe(&[(1, 2, &[3, 4]), (3, 5, &[6])]);
        assert_eq!(chemin(&g, 5, 4), [5, 3, 1, 4]);
        let dites: Vec<_> = decrire(&g, &[5, 3, 1, 4], |p| p == 5).into_iter().map(|e| (e.lien, e.personne)).collect();
        assert_eq!(dites, [("belle-sœur".to_owned(), 4)]);
        assert_eq!(par_le_sang(&g, 5, 4, true), None);
        assert_eq!(par_le_sang(&g, 6, 4, true).as_deref(), Some("nièce"));
        assert!(chemin(&g, 1, 9).is_empty());
    }

    /// 1 × 2 → 3, 4 ; 1 × 5 → 6 (demi) ; 3 × 7 → 8 ; 4 × 9 → 10 ; 10 × 11 → 12 ; 8 × 13 ; 20 isolé.
    #[test]
    fn liens_d_une_famille() {
        let g = graphe(&[(1, 2, &[3, 4]), (1, 5, &[6]), (3, 7, &[8]), (4, 9, &[10]), (10, 11, &[12]), (8, 13, &[])]);
        let femme = |p| [2, 4, 5, 7, 11, 12, 13].contains(&p);
        let dire = |a, b| decrire(&g, &chemin(&g, a, b), femme).into_iter().map(|e| (e.lien, e.personne)).collect::<Vec<_>>();
        for (a, b, attendu) in [
            (3, 4, "frère"),
            (4, 3, "sœur"),
            (3, 6, "demi-frère"),
            (1, 3, "père"),
            (1, 8, "grand-père"),
            (2, 12, "arrière-grand-mère"),
            (8, 1, "petit-fils"),
            (3, 10, "oncle"),
            (4, 8, "tante"),
            (3, 12, "grand-oncle"),
            (12, 3, "petite-nièce"),
            (10, 8, "cousin"),
            (12, 8, "cousine à 1 génération d'écart"),
            (7, 3, "femme"),
            (9, 4, "mari"),
            (7, 4, "belle-sœur"),
            (4, 7, "belle-sœur"),
            (7, 1, "belle-fille"),
            (9, 1, "gendre"),
            (1, 7, "beau-père"),
            (5, 3, "belle-mère"),
            (3, 5, "beau-fils"),
        ] {
            assert_eq!(dire(a, b), [(attendu.to_owned(), b)], "{a} et {b}");
        }
        assert_eq!(dire(13, 10), [("femme".to_owned(), 8), ("cousin".to_owned(), 10)]);
        assert!(chemin(&g, 1, 20).is_empty() && par_le_sang(&g, 7, 4, true).is_none());
        assert_eq!(par_le_sang(&g, 10, 8, false).as_deref(), Some("cousin"));
    }

    /// Sans mariage enregistré : le couple se dit, la belle-famille non.
    #[test]
    fn couple_sans_mariage() {
        let mut g = graphe(&[(1, 2, &[3, 4]), (3, 5, &[6])]);
        g.couples[&2].maries = false;
        let dire = |a, b| decrire(&g, &chemin(&g, a, b), |p| p == 5).into_iter().map(|e| e.lien).collect::<Vec<_>>();
        assert_eq!((dire(5, 3), dire(3, 5)), (vec!["conjointe".to_owned()], vec!["conjoint".to_owned()]));
        assert_eq!(dire(5, 4), ["conjointe", "frère"]);
    }
}
