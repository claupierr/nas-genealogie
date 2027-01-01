//! A-t-on dépassé cinq ans ? La seule règle de l'application : un âge au décès inconnu compte comme un décès plus tôt, sauf preuve du contraire.

use super::vies::situee;
use crate::stockage::consultation::Carte;

/// Ans : un décès plus tôt relève de la mortalité infantile, et ne compte pas dans l'âge au décès.
pub const ADULTE: i64 = 5;
/// Années entre deux dates dont l'une est estimée, ou une simple borne : au-delà, l'enfant a dépassé `ADULTE` quoi qu'il en soit.
const ECART_SUR: i64 = 10;

/// Ce qu'est devenu un enfant.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Sort {
    Mort,
    Survie,
}

impl Sort {
    pub fn cle(self) -> &'static str {
        match self {
            Self::Mort => "mort",
            Self::Survie => "survie",
        }
    }
}

/// `age` : au décès, s'il est connu ; `atteste` : une union, un enfant ou un métier ; `annee` : en cours. None pour un enfant présumé vivant
/// qui n'a pas encore cinq ans : rien n'est joué.
pub fn sort(d: &Carte, age: Option<i64>, atteste: bool, annee: i64) -> Option<Sort> {
    if let Some(age) = age {
        return Some(if age < ADULTE { Sort::Mort } else { Sort::Survie });
    }
    if d.vivant && !atteste {
        return d.naissance.is_some_and(|n| annee - n > ADULTE).then_some(Sort::Survie);
    }
    Some(if atteste || dates_eloignees(d) { Sort::Survie } else { Sort::Mort })
}

/// Né « après » une année ou mort « avant » une autre, on a pu vivre moins longtemps que leur écart : il ne prouve rien.
fn dates_eloignees(d: &Carte) -> bool {
    let Some((naissance, deces)) = d.naissance.zip(d.deces).filter(|_| d.signe_naissance != "ap" && d.signe_deces != "av") else { return false };
    deces - naissance >= if situee(&d.signe_naissance) && situee(&d.signe_deces) { ADULTE } else { ECART_SUR }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::stockage::consultation::essais::carte;

    fn dates(naissance: (i64, &str), deces: (i64, &str)) -> Option<Sort> {
        let d = Carte { signe_naissance: naissance.1.into(), signe_deces: deces.1.into(), ..carte(Some(naissance.0), Some(deces.0)) };
        sort(&d, None, false, 2026)
    }

    #[test]
    fn un_age_connu_decide() {
        let d = carte(Some(1800), Some(1804));
        assert_eq!([0, 4, 5, 80].map(|age| sort(&d, Some(age), true, 2026)), [Sort::Mort, Sort::Mort, Sort::Survie, Sort::Survie].map(Some));
    }

    #[test]
    fn sans_age_ni_preuve_mort_avant_cinq_ans() {
        for d in [carte(Some(1800), None), carte(None, Some(1860)), carte(None, None)] {
            assert_eq!(sort(&d, None, false, 2026), Some(Sort::Mort));
            assert_eq!(sort(&d, None, true, 2026), Some(Sort::Survie)); // une union, un enfant, un métier
        }
    }

    #[test]
    fn un_vivant_a_survecu_sauf_s_il_est_trop_jeune() {
        let vivant = |naissance| Carte { vivant: true, ..carte(Some(naissance), None) };
        assert_eq!([2000, 2021, 2024].map(|n| sort(&vivant(n), None, false, 2026)), [Some(Sort::Survie), None, None]);
    }

    /// Cinq ans suffisent entre deux dates situées ; dix si l'une est estimée ou une borne ; une borne du mauvais côté ne prouve rien.
    #[test]
    fn dates_sans_age_exact() {
        let (mort, survie) = (Some(Sort::Mort), Some(Sort::Survie));
        assert_eq!([1804, 1805].map(|m| dates((1800, "v"), (m, "i"))), [mort, survie]);
        for (ne, fin) in [("est", ""), ("av", ""), ("", "ap"), ("av", "ap")] {
            assert_eq!([1809, 1810].map(|m| dates((1800, ne), (m, fin))), [mort, survie], "{ne} {fin}");
        }
        for (ne, fin) in [("ap", ""), ("", "av"), ("ap", "av")] {
            assert_eq!(dates((1800, ne), (1880, fin)), mort, "{ne} {fin}");
        }
    }
}
