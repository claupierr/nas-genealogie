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
