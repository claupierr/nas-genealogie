//! Variantes d'écriture d'un même prénom, nom ou métier : proposées, jamais réunies sans l'accord de l'utilisateur.

use std::sync::LazyLock;

use regex::Regex;

use super::libelles::{Cle, masculin};
use crate::tables::{Ensemble, Id, Table};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Domaine {
    Prenoms,
    Noms,
    Metiers,
}

pub const DOMAINES: [Domaine; 3] = [Domaine::Prenoms, Domaine::Noms, Domaine::Metiers];

impl Domaine {
    pub fn nom(self) -> &'static str {
        match self {
            Self::Prenoms => "prenoms",
            Self::Noms => "noms",
            Self::Metiers => "metiers",
        }
    }

    pub fn lire(nom: &str) -> Option<Self> {
        DOMAINES.into_iter().find(|d| d.nom() == nom)
    }
}

/// Valeur → nombre de personnes.
pub type Effectifs = Table<Cle, i64>;

pub struct Proposition {
    pub variante: Cle,
    pub vers: Cle,
}

/// « ll » → « l » ; de trois lettres pareilles, il en reste deux.
fn dedoubler(texte: &str) -> String {
    let mut simple = String::with_capacity(texte.len());
    let mut suite = texte.chars().peekable();
    while let Some(c) = suite.next() {
        simple.push(c);
        if "bcdfglmnprstz".contains(c) && suite.peek() == Some(&c) {
            suite.next();
        }
    }
    simple
}

/// h muet, sauf dans « ch ».
fn sans_h(texte: &str) -> String {
    let avant = std::iter::once(' ').chain(texte.chars());
    texte.chars().zip(avant).filter(|(c, avant)| *c != 'h' || *avant == 'c').map(|(c, _)| c).collect()
}

/// Écritures qui se prononcent pareil, ramenées à une seule. L'ordre compte.
fn son(cle: &str) -> String {
    static FINALE_O: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?:eaux?|eault|aulx?|ault|aut|aux)\b").expect("motif"));
    static O: LazyLock<Regex> = LazyLock::new(|| Regex::new("e?au").expect("motif"));
    static E: LazyLock<Regex> = LazyLock::new(|| Regex::new("[ae]i").expect("motif"));
    static EST: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\best([aeiou])").expect("motif"));
    static FINALE_MUETTE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"([a-z]{3})[sxz]\b").expect("motif"));
    static C: LazyLock<Regex> = LazyLock::new(|| Regex::new("ck|cq|qu|q|k").expect("motif"));
    let texte = sans_h(&cle.replace("ph", "f").replace("bv", "v").replace("gd", "d").replace('y', "i"));
    let texte = E.replace_all(&O.replace_all(&FINALE_O.replace_all(&texte, "o"), "o"), "e").into_owned();
    let texte = dedoubler(&EST.replace_all(&texte, "et$1"));
    let texte = FINALE_MUETTE.replace_all(&texte, "$1").into_owned();
    let texte = C.replace_all(&texte, |c: &regex::Captures| if &c[0] == "qu" { "qu" } else { "c" });
    texte.replace('z', "s").replace([' ', '-'], "")
}

/// Choix de l'utilisateur pour un domaine : variante → valeur qui la représente, ou None pour deux valeurs à garder séparées.
#[derive(PartialEq)]
pub struct Regroupements(pub Table<String, Option<String>>);

impl Regroupements {
    pub fn suivre<'r>(&'r self, cle: &'r str) -> &'r str {
        let mut vues = vec![cle];
        while let Some(Some(suivante)) = self.0.get(vues[vues.len() - 1]) {
            if suivante.is_empty() || vues.contains(&suivante.as_str()) {
                break;
            }
            vues.push(suivante);
        }
        vues[vues.len() - 1]
    }

    /// Clés d'une personne, chacune une seule fois. Deux prénoms qui se suivent peuvent n'en faire qu'un : « jean baptiste » → « jean-baptiste ».
    pub fn reunir(&self, cles: &[Cle]) -> Vec<Cle> {
        let suivre = |cle: &Cle| match self.suivre(cle) {
            s if s == &**cle => cle.clone(),
            s => s.into(),
        };
        let mut suite: Ensemble<Cle> = Ensemble::default();
        let mut k = 0;
        while k < cles.len() {
            let paire = cles.get(k + 1).filter(|_| !self.0.is_empty()).map(|b| format!("{} {b}", cles[k]));
            // seul un prénom composé a un trait d'union
            if let Some(paire) = paire.filter(|p| matches!(self.0.get(p), Some(Some(vers)) if vers.contains('-'))) {
                suite.insert(self.suivre(&paire).into());
                k += 2;
            } else {
                suite.insert(suivre(&cles[k]));
                k += 1;
            }
        }
        suite.into_iter().collect()
    }
}

/// Prénoms écrits en deux mots dont la forme à trait d'union existe aussi : « jean baptiste » → nombre de personnes.
pub fn paires(cles: &Table<Id, Vec<Cle>>, effectifs: &Effectifs) -> Effectifs {
    let composes: Ensemble<(&str, &str)> = effectifs.keys().filter_map(|c| c.split_once('-').filter(|(_, suite)| !suite.contains('-'))).collect();
    let mut trouvees = Effectifs::default();
    for siennes in cles.values() {
        let paires: Ensemble<String> =
            siennes.windows(2).filter(|p| composes.contains(&(&*p[0], &*p[1]))).map(|p| format!("{} {}", p[0], p[1])).collect();
        for p in paires {
            *trouvees.entry(p.into()).or_default() += 1;
        }
    }
    trouvees
}

/// `effectifs` : valeurs telles qu'écrites ; `sexe_de` : prénom → sexe de ceux qui le portent le plus souvent (« Edmé » et « Edmée » sont deux
/// prénoms). La valeur la plus portée représente les autres ; celles déjà décidées ne reviennent pas.
pub fn proposer(domaine: Domaine, effectifs: &Effectifs, regroupements: &Regroupements, sexe_de: &Table<Cle, String>) -> Vec<Proposition> {
    let mut familles: Table<(String, &str), Table<Cle, i64>> = Table::default();
    for (cle, n) in effectifs {
        let son = if domaine == Domaine::Metiers { dedoubler(&masculin(cle)) } else { son(cle) };
        let sexe = sexe_de.get(cle.replace(' ', "-").as_str()).map_or("", String::as_str);
        *familles.entry((son, sexe)).or_default().entry(regroupements.suivre(cle).into()).or_default() += n;
    }
    let mut propositions = Vec::new();
    for famille in familles.values() {
        // deux prénoms ne représentent pas un prénom composé
        let tete = famille.iter().min_by_key(|(c, n)| (domaine == Domaine::Prenoms && c.contains(' '), -**n, (*c).clone())).map(|(c, _)| c);
        let autres = famille.keys().filter(|c| Some(*c) != tete && !regroupements.0.contains_key(&***c));
        propositions
            .extend(autres.zip(std::iter::repeat(tete)).filter_map(|(c, tete)| Some(Proposition { variante: c.clone(), vers: tete?.clone() })));
    }
    propositions
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn meme_son() {
        for (cle, attendu) in [
            ("philippe", "filipe"),
            ("thibault", "tibo"),
            ("tibaud", "tibod"),
            ("jacques", "jacue"),
            ("lefebvre", "lefevre"),
            ("estienne", "etiene"),
            ("renaux", "reno"),
            ("dominique", "dominique"),
            ("chhah", "cha"),
        ] {
            assert_eq!(son(cle), attendu, "{cle}");
        }
        assert_eq!(dedoubler("alllemm"), "allem");
    }

    fn regroupements(choix: &[(&str, Option<&str>)]) -> Regroupements {
        Regroupements(choix.iter().map(|(v, vers)| (v.to_string(), vers.map(str::to_owned))).collect())
    }

    #[test]
    fn suivre_et_reunir() {
        let r = regroupements(&[("a", Some("b")), ("b", Some("c")), ("c", Some("a")), ("jean baptiste", Some("jean-baptiste")), ("x", None)]);
        assert_eq!((r.suivre("a"), r.suivre("x"), r.suivre("y")), ("c", "x", "y"));
        let cles: Vec<Cle> = ["jean", "baptiste", "x", "x"].map(Cle::from).to_vec();
        assert_eq!(r.reunir(&cles), ["jean-baptiste", "x"].map(Cle::from));
    }

    #[test]
    fn la_plus_portee_represente_les_autres() {
        let effectifs = [("marie", 3), ("mari", 3), ("jean baptiste", 9), ("jean-baptiste", 1)].into_iter().map(|(c, n)| (Cle::from(c), n)).collect();
        let sexes = [("marie", "F"), ("mari", "M")].into_iter().map(|(c, s)| (Cle::from(c), s.to_owned())).collect();
        let proposees: Vec<_> =
            proposer(Domaine::Prenoms, &effectifs, &regroupements(&[]), &sexes).into_iter().map(|p| format!("{} → {}", p.variante, p.vers)).collect();
        assert_eq!(proposees, ["jean baptiste → jean-baptiste"]);
    }

    fn proposees(domaine: Domaine, effectifs: &[(&str, i64)], choix: &[(&str, Option<&str>)], sexes: &[(&str, &str)]) -> Vec<(String, String)> {
        let effectifs = effectifs.iter().map(|(c, n)| (Cle::from(*c), *n)).collect();
        let sexes = sexes.iter().map(|(c, s)| (Cle::from(*c), (*s).to_owned())).collect();
        let mut trouvees: Vec<_> =
            proposer(domaine, &effectifs, &regroupements(choix), &sexes).into_iter().map(|p| (p.variante.to_string(), p.vers.to_string())).collect();
        trouvees.sort();
        trouvees
    }

    #[test]
    fn propositions_par_domaine() {
        let paire = |a: &str, b: &str| (a.to_owned(), b.to_owned());
        let noms = [("lefebvre", 5), ("lefevre", 3), ("martin", 9), ("de la haye", 1), ("delahaye", 2)];
        assert_eq!(proposees(Domaine::Noms, &noms, &[], &[]), [paire("de la haye", "delahaye"), paire("lefevre", "lefebvre")]);
        let metiers = [("cultivateur", 5), ("cultivatrice", 2), ("tailleur de pierre", 1), ("tailleur de pierres", 2)];
        let attendues = [paire("cultivatrice", "cultivateur"), paire("tailleur de pierre", "tailleur de pierres")];
        assert_eq!(proposees(Domaine::Metiers, &metiers, &[], &[]), attendues);
        let prenoms = [("edme", 9), ("edmee", 5), ("magdeleine", 2), ("madeleine", 3)];
        let sexes = [("edme", "M"), ("edmee", "F"), ("magdeleine", "F"), ("madeleine", "F")];
        assert_eq!(proposees(Domaine::Prenoms, &prenoms, &[], &sexes), [paire("magdeleine", "madeleine")]);
        // gardée séparée : ne revient pas
        assert!(proposees(Domaine::Noms, &[("lefebvre", 5), ("lefevre", 3), ("lefebure", 1)], &[("lefevre", None)], &[]).is_empty());
    }

    #[test]
    fn prenoms_en_deux_mots() {
        let cles = |c: &[&str]| c.iter().map(|c| Cle::from(*c)).collect::<Vec<_>>();
        let r = regroupements(&[("jean baptiste", Some("jean-baptiste"))]);
        assert_eq!(r.reunir(&cles(&["jean", "baptiste", "louis"])), cles(&["jean-baptiste", "louis"]));
        assert_eq!(r.reunir(&cles(&["baptiste", "jean"])), cles(&["baptiste", "jean"]));
        let portes = Table::from_iter([(1, cles(&["jean", "baptiste"])), (2, cles(&["jean", "louis"])), (3, cles(&["jean-baptiste"]))]);
        assert_eq!(paires(&portes, &Effectifs::from_iter([("jean-baptiste".into(), 1)])), Effectifs::from_iter([("jean baptiste".into(), 1)]));
    }
}
