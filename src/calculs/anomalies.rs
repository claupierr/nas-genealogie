//! Incohérences à vérifier dans le logiciel de généalogie : signalées, jamais corrigées.

use super::branches::{Parents, boucles};
use super::reunion::Personne;
use crate::tables::{Id, Table};

const AGE_MAXIMUM: i64 = 105;
const PARENT_MINIMUM: i64 = 12;
const MERE_MAXIMUM: i64 = 55;
const PERE_MAXIMUM: i64 = 80;

pub struct Anomalie {
    pub type_: String,
    pub personne: Id,
    pub detail: String,
}

/// Seules les années connues comptent : ni estimations, ni « avant » ou « après ».
pub fn relever(personnes: &Table<Id, Personne>, parents: &Parents) -> Vec<Anomalie> {
    let anomalie = |type_: &str, personne, detail| Anomalie { type_: type_.to_owned(), personne, detail };
    let mut trouvees: Vec<_> = boucles(parents).into_iter().map(|p| anomalie("Boucle", p, "ancêtre d'elle-même".to_owned())).collect();
    let sure = |annee: Option<i64>, signe: &str| annee.filter(|_| signe != "av" && signe != "ap");
    let naissance = |p: &Id| sure(personnes[p].naissance, personnes[p].signe_naissance);
    for (p, d) in personnes {
        let Some(ne) = naissance(p) else { continue };
        if let Some(mort) = sure(d.deces, d.signe_deces) {
            if mort < ne {
                trouvees.push(anomalie("Décès avant la naissance", *p, format!("{ne}, {mort}")));
            } else if mort - ne > AGE_MAXIMUM {
                trouvees.push(anomalie(&format!("Plus de {AGE_MAXIMUM} ans"), *p, format!("{} ans", mort - ne)));
            }
        }
        for parent in parents.get(p).into_iter().flatten() {
            let Some(ne_parent) = naissance(parent) else { continue };
            let (age, maximum) = (ne - ne_parent, if personnes[parent].sexe == "F" { MERE_MAXIMUM } else { PERE_MAXIMUM });
            let detail = format!("{age} ans à la naissance d'un enfant");
            if age < PARENT_MINIMUM {
                trouvees.push(anomalie(&format!("Parent de moins de {PARENT_MINIMUM} ans"), *parent, detail));
            } else if age > maximum {
                trouvees.push(anomalie("Parent très âgé", *parent, detail));
            }
        }
    }
    trouvees
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dates_impossibles_et_boucle() {
        let personne = |naissance, deces, sexe: &str| Personne { naissance: Some(naissance), deces, sexe: sexe.into(), ..Personne::default() };
        let avant = Personne { signe_naissance: "av", ..personne(1700, Some(1690), "M") };
        let personnes = Table::from_iter([
            (1, personne(1700, Some(1690), "M")),
            (2, personne(1700, Some(1810), "M")),
            (3, personne(1705, None, "M")),
            (4, personne(1640, None, "F")),
            (5, avant), // « avant 1700 » ne prouve rien
        ]);
        let relevees = |parents: &[(Id, &[Id])]| {
            let parents = parents.iter().map(|(e, p)| (*e, p.iter().copied().collect())).collect();
            relever(&personnes, &parents).into_iter().map(|a| (a.type_, a.personne)).collect::<Vec<_>>()
        };
        let attendues = [("Décès avant la naissance", 1), ("Plus de 105 ans", 2), ("Parent de moins de 12 ans", 2), ("Parent très âgé", 4)];
        assert_eq!(relevees(&[(3, &[2, 4])]), attendues.map(|(t, p)| (t.to_owned(), p)));
        assert_eq!(relevees(&[(3, &[4]), (4, &[3])])[..2], [("Boucle".to_owned(), 3), ("Boucle".to_owned(), 4)]);
    }
}
