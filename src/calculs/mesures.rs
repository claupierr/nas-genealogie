//! Mesures des statistiques : chacune donne à un élément (une personne, ou un couple) ses valeurs. Les compter et les lister : `statistiques`.

use std::sync::Arc;

use super::deplacements::{Fait, Faits, Type};
use super::libelles::{self, Cle, Domaines, Valeur};
use super::localisation::{Site, distance};
use super::survie::{self, Sort};
use super::variantes::{self, Domaine, Effectifs, Regroupements};
use super::vies::situee;
use crate::stockage::choix::Point;
use crate::stockage::consultation::Carte;
use crate::stockage::graphe::Graphe;
use crate::tables::{Ensemble, Id, Table};
use crate::texte::joindre;

pub const AUTRES_METIERS: &str = "Autres métiers";
/// Domaine du premier métier connu : un par personne, si bien que les parts font un tout.
pub const ACTIVITE: &str = "activites";
/// Seule mesure dont les éléments sont des couples.
pub const COUPLES: &str = "enfants";
/// En remontant, celle des frères et sœurs : un ancêtre, par construction, n'est jamais mort enfant.
pub const MORTALITE: &str = "mortalite";
/// Combien ils sont dans la fratrie d'une personne, demis et elle compris ; puis ceux d'entre eux qui ont dépassé cinq ans.
pub const FRERES: &str = "freres";
pub const SURVIVANTS: &str = "survivants";
/// Domaines de referentiels/domaines.json réunis en sept, plus un pour le reste : au-delà, les couleurs d'un graphe ne se distinguent plus.
/// Mêmes noms, même ordre dans page/src/donnees/coloration.ts.
const ACTIVITES: [(&str, &[&str]); 7] = [
    ("Terre et élevage", &["Terre et élevage"]),
    ("Artisanat, industrie", &["Artisanat", "Industrie et technique"]),
    ("Commerce, transport", &["Commerce et auberge", "Transport"]),
    ("Mer et pêche", &["Mer, sel et pêche"]),
    ("Service", &["Domestiques et service"]),
    ("Administration, école, santé", &["Justice et administration", "Église, école et santé"]),
    ("Armée", &["Armée"]),
];
const AUTRE_ACTIVITE: &str = "Autre";
/// Au-delà, une date est fausse.
const AGES_VRAISEMBLABLES: std::ops::RangeInclusive<i64> = 0..=115;
const MARIAGES_VRAISEMBLABLES: std::ops::RangeInclusive<i64> = 12..=90;
const DE_QUI: [(&str, &str); 4] =
    [("pere", "Du père"), ("mere", "De la mère"), ("grand_pere", "D’un grand-père"), ("grand_mere", "D’une grand-mère")];
const SUR_PLACE: &str = "commune";
const LOIN: &str = "loin";

/// Valeur → texte affiché.
pub type Libelles = Arc<Table<Cle, String>>;
/// Élément → ses valeurs, au moins une.
pub type Valeurs = Table<Id, Vec<Cle>>;

#[derive(Default)]
pub struct Mesure {
    pub valeurs: Valeurs,
    pub libelles: Libelles,
    /// Éléments pour lesquels la question se pose ; None : tous.
    pub base: Option<Arc<Ensemble<Id>>>,
    /// Valeur → complément (département d'une commune).
    pub precisions: Libelles,
    /// Valeurs dans l'ordre de `libelles`, et non de la plus à la moins fréquente.
    pub fixe: bool,
    /// Les périodes suivent l'année du décès, et non de la naissance.
    pub au_deces: bool,
    /// Valeur la plus fréquente de chaque période.
    pub par_periode: bool,
    pub par_sexe: bool,
    /// Élément → nombre exact, pour dire où se situe la moitié.
    pub nombres: Option<Table<Id, i64>>,
    /// Évolution : la part de chaque valeur dans chaque période.
    pub en_parts: bool,
    /// Élément → année de ce qu'on mesure : la période choisie porte sur elle, et l'évolution la suit.
    pub annees: Option<Table<Id, i64>>,
}

pub type Mesures = Table<&'static str, Mesure>;

/// Prénoms, noms et métiers tels qu'écrits, avant tout regroupement.
#[derive(Default)]
pub struct Ecrits {
    pub cles: Valeurs,
    /// Clé → forme écrite la plus courante.
    pub formes: Libelles,
}

impl Ecrits {
    fn lire(valeurs: Table<Id, Vec<Valeur>>) -> Self {
        let mut ecrites: Table<Cle, Table<String, usize>> = Table::default();
        let mut cles = Valeurs::default();
        for (p, siennes) in valeurs.into_iter().filter(|(_, v)| !v.is_empty()) {
            cles.insert(p, siennes.iter().map(|v| v.cle.clone()).collect());
            for v in siennes {
                *ecrites.entry(v.cle).or_default().entry(v.forme).or_default() += 1;
            }
        }
        let formes = ecrites.into_iter().filter_map(|(cle, formes)| Some((cle, formes.into_iter().max_by(|a, b| (a.1, &a.0).cmp(&(b.1, &b.0)))?.0)));
        Self { formes: Arc::new(formes.collect()), cles }
    }

    /// Valeur telle qu'écrite → nombre de personnes.
    pub fn effectifs(&self) -> Effectifs {
        let mut comptes = Effectifs::default();
        for siennes in self.cles.values() {
            for c in siennes.iter().collect::<Ensemble<_>>() {
                *comptes.entry(c.clone()).or_default() += 1;
            }
        }
        comptes
    }
}

pub struct Textes {
    prenoms: Ecrits,
    noms: Ecrits,
    metiers: Ecrits,
}

impl Textes {
    pub fn lire(personnes: &Table<Id, Carte>, metiers: Vec<(Id, String)>, est_pays: impl Fn(&str) -> bool) -> Self {
        let mut leurs_metiers: Table<Id, Vec<Valeur>> = Table::default();
        for (p, texte) in metiers {
            leurs_metiers.entry(p).or_default().extend(libelles::metiers(&texte, &est_pays));
        }
        Self {
            prenoms: Ecrits::lire(personnes.iter().map(|(p, d)| (*p, libelles::prenoms(&d.prenoms))).collect()),
            noms: Ecrits::lire(personnes.iter().map(|(p, d)| (*p, libelles::nom(&d.nom).into_iter().collect())).collect()),
            metiers: Ecrits::lire(leurs_metiers),
        }
    }

    pub fn de(&self, domaine: Domaine) -> &Ecrits {
        match domaine {
            Domaine::Prenoms => &self.prenoms,
            Domaine::Noms => &self.noms,
            Domaine::Metiers => &self.metiers,
        }
    }
}

/// Libellés dans leur ordre propre.
fn libelles_fixes<C: AsRef<str>, L: Into<String>>(paires: impl IntoIterator<Item = (C, L)>) -> Libelles {
    Arc::new(paires.into_iter().map(|(cle, libelle)| (Cle::from(cle.as_ref()), libelle.into())).collect())
}

/// Clé déjà présente dans ces libellés, partagée plutôt que recopiée.
fn cle_de(libelles: &Libelles, cle: &str) -> Cle {
    libelles.get_key_value(cle).map_or_else(|| cle.into(), |(c, _)| c.clone())
}

/// Tranches nommées d'après leur borne basse, dans l'ordre croissant : celle où tombe ce nombre.
fn tranche(nombre: i64, tranches: &Libelles) -> Vec<Cle> {
    tranches.keys().rev().find(|borne| borne.parse::<i64>().is_ok_and(|b| b <= nombre)).cloned().into_iter().collect()
}

fn ranger(nombres: &Table<Id, i64>, tranches: &Libelles) -> Valeurs {
    nombres.iter().map(|(e, n)| (*e, tranche(*n, tranches))).collect()
}

fn tranches_d_age() -> Vec<(String, String)> {
    let decennies = (10..100).step_by(10).map(|a| (a.to_string(), format!("{a} à {} ans", a + 9)));
    std::iter::once(("5".into(), "5 à 9 ans".into())).chain(decennies).chain([("100".into(), "100 ans et plus".into())]).collect()
}

fn tranches_de_noces() -> Vec<(String, String)> {
    let tranches = (15..50).step_by(5).map(|a| (a.to_string(), format!("{a} à {} ans", a + 4)));
    std::iter::once(("0".into(), "Avant 15 ans".into())).chain(tranches).chain([("50".into(), "50 ans et plus".into())]).collect()
}

fn tranches_d_enfants() -> Vec<(String, String)> {
    let tranches = (2..12).map(|n| (n.to_string(), format!("{n} enfants")));
    std::iter::once(("1".into(), "1 enfant".into())).chain(tranches).chain([("12".into(), "12 enfants et plus".into())]).collect()
}

/// Personne → ses parents et grands-parents connus, chacun avec son rang dans `DE_QUI`.
fn aines(graphe: &Graphe) -> Table<Id, Vec<(Id, usize)>> {
    let parents = |p: Id| graphe.pere_et_mere(p).into_iter().flat_map(|(pere, mere)| [(pere, 0), (mere, 1)]).filter_map(|(x, role)| Some((x?, role)));
    let siens = |p: Id| parents(p).chain(parents(p).flat_map(|(q, _)| parents(q).map(|(x, role)| (x, role + 2)))).collect();
    graphe.origine.keys().map(|p| (*p, siens(*p))).collect()
}

/// Valeurs qu'une personne partage avec un parent ou un grand-parent, celui dont elle les tient, et les personnes qu'on peut comparer.
struct Transmises {
    partagees: Valeurs,
    de_qui: Valeurs,
    comparables: Arc<Ensemble<Id>>,
}

fn transmises(aines: &Table<Id, Vec<(Id, usize)>>, valeurs: &Valeurs, sources: &Libelles) -> Transmises {
    let (mut partagees, mut de_qui, mut comparables) = (Valeurs::default(), Valeurs::default(), Ensemble::default());
    for (p, siennes) in valeurs {
        let (mut reprises, mut roles) = (Ensemble::<&Cle>::default(), [false; DE_QUI.len()]);
        for (x, role) in aines.get(p).into_iter().flatten() {
            let Some(leurs) = valeurs.get(x) else { continue };
            comparables.insert(*p);
            let avant = siennes.iter().filter(|v| leurs.contains(v));
            for v in avant {
                reprises.insert(v);
                roles[*role] = true;
            }
        }
        if !reprises.is_empty() {
            partagees.insert(*p, siennes.iter().filter(|v| reprises.contains(v)).cloned().collect());
            de_qui.insert(*p, sources.keys().zip(roles).filter(|(_, vu)| *vu).map(|(s, _)| s.clone()).collect());
        }
    }
    Transmises { partagees, de_qui, comparables: Arc::new(comparables) }
}

/// Années révolues entre deux dates exactes ; à un an près si l'une d'elles n'est connue qu'à l'année.
fn age(naissance: Option<&Fait>, fait: &Fait) -> Option<i64> {
    let naissance = naissance.filter(|n| n.signe.is_empty() && fait.signe.is_empty())?;
    let avant_l_anniversaire = fait.ordre.get(4..)? < naissance.ordre.get(4..)?;
    Some(fait.annee? - naissance.annee? - i64::from(avant_l_anniversaire))
}

/// Ce dont les mesures sont tirées.
pub struct Sources<'a> {
    pub personnes: &'a Table<Id, Carte>,
    pub graphe: &'a Graphe,
    pub textes: &'a Textes,
    pub faits: &'a Faits,
    pub sites: &'a [Site],
    /// Position retenue de chaque commune.
    pub points: &'a [Option<Point>],
    /// En cours.
    pub annee: i64,
}

pub fn mesurer(s: &Sources, regroupements: &[Regroupements; variantes::DOMAINES.len()], domaines: &Domaines) -> Mesures {
    let mut mesures = Mesures::default();
    mesurer_textes(&mut mesures, s, regroupements, domaines);
    mesurer_lieux(&mut mesures, s);
    mesurer_vies(&mut mesures, s);
    mesures
}

fn mesurer_textes(mesures: &mut Mesures, s: &Sources, regroupements: &[Regroupements; variantes::DOMAINES.len()], domaines: &Domaines) {
    let [tous_prenoms, noms, metiers] = [0, 1, 2].map(|k| {
        let ecrits = s.textes.de(variantes::DOMAINES[k]);
        ecrits.cles.iter().map(|(p, siennes)| (*p, regroupements[k].reunir(siennes))).collect::<Valeurs>()
    });
    let [formes_prenoms, formes_noms, formes_metiers] = variantes::DOMAINES.map(|d| s.textes.de(d).formes.clone());
    let aines = aines(s.graphe);
    let sources = libelles_fixes(DE_QUI);
    let premiers: Valeurs = tous_prenoms.iter().map(|(p, siens)| (*p, siens[..1].to_vec())).collect();
    for ([nom, transmis, transmis_de], prenoms) in
        [(["prenoms", "transmis", "transmis_de"], premiers), (["prenoms_tous", "transmis_tous", "transmis_de_tous"], tous_prenoms)]
    {
        let t = transmises(&aines, &prenoms, &sources);
        mesures.insert(nom, Mesure { valeurs: prenoms, libelles: formes_prenoms.clone(), par_periode: true, par_sexe: true, ..Default::default() });
        mesures.insert(
            transmis,
            Mesure { valeurs: t.partagees, libelles: formes_prenoms.clone(), base: Some(t.comparables.clone()), ..Default::default() },
        );
        mesures.insert(
            transmis_de,
            Mesure { valeurs: t.de_qui, libelles: sources.clone(), base: Some(t.comparables), fixe: true, ..Default::default() },
        );
    }
    mesures.insert("noms", Mesure { valeurs: noms, libelles: formes_noms, par_periode: true, ..Default::default() });

    let t = transmises(&aines, &metiers, &sources);
    mesures
        .insert("metiers_repris", Mesure { valeurs: t.partagees, libelles: formes_metiers.clone(), base: Some(t.comparables), ..Default::default() });
    let autres = Cle::from(AUTRES_METIERS);
    let mut domaine_de: Table<Cle, Cle> = Table::default();
    for m in metiers.values().flatten() {
        if !domaine_de.contains_key(m) {
            domaine_de.insert(m.clone(), domaines.classer(m).unwrap_or_else(|| autres.clone()));
        }
    }
    let leurs_domaines =
        metiers.iter().map(|(p, siens)| (*p, siens.iter().map(|m| domaine_de[m].clone()).collect::<Ensemble<_>>().into_iter().collect()));
    mesures.insert(
        "domaines",
        Mesure {
            valeurs: leurs_domaines.collect(),
            libelles: libelles_fixes(domaines.noms.iter().chain([&autres]).map(|d| (d, &**d))),
            ..Default::default()
        },
    );
    let activites = libelles_fixes(ACTIVITES.iter().map(|(nom, _)| *nom).chain([AUTRE_ACTIVITE]).map(|a| (a, a)));
    let activite = |m: &Cle| {
        let nom = ACTIVITES.iter().find(|(_, reunis)| reunis.contains(&&*domaine_de[m])).map_or(AUTRE_ACTIVITE, |(nom, _)| nom);
        cle_de(&activites, nom)
    };
    let leurs_activites = metiers.iter().map(|(p, siens)| (*p, vec![activite(&siens[0])])).collect();
    mesures.insert(ACTIVITE, Mesure { valeurs: leurs_activites, libelles: activites.clone(), fixe: true, en_parts: true, ..Default::default() });
    mesures.insert("metiers", Mesure { valeurs: metiers, libelles: formes_metiers, par_periode: true, ..Default::default() });
}

/// Fait de ce type, pour chaque personne qui en a un ; naissance et décès sont uniques.
fn unique(faits: &Faits, type_: Type) -> Table<Id, &Fait> {
    faits.iter().filter_map(|(p, siens)| Some((*p, siens.iter().find(|f| f.type_ == type_)?))).collect()
}

fn morts(personnes: &Table<Id, Carte>) -> Ensemble<Id> {
    personnes.iter().filter(|(_, d)| !d.vivant).map(|(p, _)| *p).collect()
}

fn mesurer_lieux(mesures: &mut Mesures, s: &Sources) {
    let cles: Vec<Cle> = s.sites.iter().map(|s| Cle::from(s.cle.as_str())).collect();
    let communes: Libelles = Arc::new(cles.iter().cloned().zip(s.sites.iter().map(|s| s.commune.clone())).collect());
    let preciser = |s: &Site| {
        let pays = if s.pays.to_uppercase() == "FRANCE" { "" } else { &s.pays };
        joindre([s.departement.as_str(), pays].into_iter().filter(|m| !m.is_empty()), ", ")
    };
    let precisions: Libelles = Arc::new(cles.iter().cloned().zip(s.sites.iter().map(preciser)).collect());
    let mut departements: Table<Cle, String> = Table::default();
    let mut departement_de: Vec<Option<Cle>> = Vec::new();
    for s in s.sites {
        let nom = if s.departement.is_empty() { &s.pays } else { &s.departement };
        let entree = departements.entry(format!("{}|{}", s.departement, s.pays).to_lowercase().into());
        departement_de.push((!nom.is_empty()).then(|| entree.key().clone()));
        entree.or_insert_with(|| nom.clone());
    }
    let departements = Arc::new(departements);
    let (naissances, deces) = (unique(s.faits, Type::Naissance), unique(s.faits, Type::Deces));
    let morts = Arc::new(morts(s.personnes));
    for (par_commune, par_departement, faits, base, au_deces) in
        [("communes_naissance", None, &naissances, None, false), ("communes_deces", Some("departements_deces"), &deces, Some(morts.clone()), true)]
    {
        let situes = || faits.iter().filter_map(|(p, f)| Some((*p, f.site?)));
        let valeurs = situes().map(|(p, site)| (p, vec![cles[site].clone()])).collect();
        mesures.insert(
            par_commune,
            Mesure {
                valeurs,
                libelles: communes.clone(),
                base: base.clone(),
                precisions: precisions.clone(),
                au_deces,
                par_periode: true,
                ..Default::default()
            },
        );
        if let Some(par_departement) = par_departement {
            let valeurs = situes().filter_map(|(p, site)| Some((p, vec![departement_de[site].clone()?]))).collect();
            mesures.insert(par_departement, Mesure { valeurs, libelles: departements.clone(), base, au_deces, ..Default::default() });
        }
    }
    let distances = libelles_fixes([
        (SUR_PLACE, "Dans leur commune de naissance"),
        ("10", "À moins de 10 km"),
        ("50", "De 10 à 50 km"),
        ("200", "De 50 à 200 km"),
        (LOIN, "À plus de 200 km"),
    ]);
    let eloignement = |(p, f): (&Id, &&Fait)| {
        let (ne, mort) = (naissances.get(p)?.site?, f.site?);
        let cle = if ne == mort {
            SUR_PLACE
        } else {
            match distance(s.points[ne]?, s.points[mort]?) {
                ..10.0 => "10",
                ..50.0 => "50",
                ..200.0 => "200",
                _ => LOIN,
            }
        };
        Some((*p, vec![cle_de(&distances, cle)]))
    };
    let valeurs = deces.iter().filter_map(eloignement).collect();
    mesures.insert("distances", Mesure { valeurs, libelles: distances.clone(), base: Some(morts), fixe: true, au_deces: true, ..Default::default() });
}

fn mesurer_vies(mesures: &mut Mesures, s: &Sources) {
    let (personnes, graphe) = (s.personnes, s.graphe);
    let (naissances, deces) = (unique(s.faits, Type::Naissance), unique(s.faits, Type::Deces));
    let noces: Table<Id, &Fait> =
        s.faits.iter().filter_map(|(p, siens)| Some((*p, siens.iter().find(|f| f.type_ == Type::Union && f.annee.is_some())?))).collect();
    let ages = |faits: &Table<Id, &Fait>, vraisemblables: std::ops::RangeInclusive<i64>| -> Table<Id, i64> {
        let age = |(p, f): (&Id, &&Fait)| Some((*p, age(naissances.get(p).copied(), f).filter(|a| vraisemblables.contains(a))?));
        faits.iter().filter_map(age).collect()
    };
    let annees = |faits: &Table<Id, &Fait>| faits.iter().filter_map(|(p, f)| Some((*p, f.annee?))).collect::<Table<Id, i64>>();

    // mortalité infantile
    let durees = ages(&deces, AGES_VRAISEMBLABLES);
    let a_une_union = |p: &Id| graphe.unions.contains_key(p);
    let a_un_metier = |p: &Id| mesures["metiers"].valeurs.contains_key(p);
    let leurs_sorts: Table<Id, Sort> = personnes
        .iter()
        .filter_map(|(p, d)| Some((*p, survie::sort(d, durees.get(p).copied(), a_une_union(p) || a_un_metier(p), s.annee)?)))
        .collect();
    let sorts = libelles_fixes([(Sort::Mort.cle(), "Morts avant 5 ans"), (Sort::Survie.cle(), "Ont dépassé 5 ans")]);
    let valeurs = leurs_sorts.iter().map(|(p, s)| (*p, vec![cle_de(&sorts, s.cle())])).collect();
    let nes: Table<Id, i64> = personnes.iter().filter(|(_, d)| situee(&d.signe_naissance)).filter_map(|(p, d)| Some((*p, d.naissance?))).collect();
    mesures.insert(MORTALITE, Mesure { valeurs, libelles: sorts, fixe: true, annees: Some(nes.clone()), ..Default::default() });

    // âge au décès
    let morts = morts(personnes);
    let tranches = libelles_fixes(tranches_d_age());
    let adultes: Table<Id, i64> = durees.iter().filter(|(_, a)| **a >= survie::ADULTE).map(|(p, a)| (*p, *a)).collect();
    let concernes = morts.iter().filter(|p| leurs_sorts.get(*p) == Some(&Sort::Survie)).copied().collect();
    mesures.insert(
        "durees",
        Mesure {
            valeurs: ranger(&adultes, &tranches),
            libelles: tranches,
            base: Some(Arc::new(concernes)),
            fixe: true,
            nombres: Some(adultes),
            annees: Some(annees(&deces)),
            ..Default::default()
        },
    );

    // mariage
    let au_mariage = ages(&noces, MARIAGES_VRAISEMBLABLES);
    let tranches = libelles_fixes(tranches_de_noces());
    mesures.insert(
        "mariages",
        Mesure {
            valeurs: ranger(&au_mariage, &tranches),
            libelles: tranches,
            base: Some(Arc::new(personnes.keys().filter(|p| a_une_union(p)).copied().collect())),
            fixe: true,
            nombres: Some(au_mariage),
            annees: Some(annees(&noces)),
            ..Default::default()
        },
    );

    // enfants par couple
    let tranches = libelles_fixes(tranches_d_enfants());
    let enfants: Table<Id, i64> = graphe
        .couples
        .iter()
        .filter(|(_, c)| !c.enfants.is_empty() && c.parents().next().is_some())
        .map(|(id, c)| (*id, c.enfants.len() as i64))
        .collect();
    let annee = |c: &crate::stockage::graphe::Couple| c.annee.or_else(|| c.enfants.iter().filter_map(|e| nes.get(e)).min().copied());
    mesures.insert(
        COUPLES,
        Mesure {
            valeurs: ranger(&enfants, &tranches),
            libelles: tranches.clone(),
            base: Some(Arc::new(graphe.couples.keys().copied().collect())),
            fixe: true,
            nombres: Some(enfants),
            annees: Some(graphe.couples.iter().filter_map(|(id, c)| Some((*id, annee(c)?))).collect()),
            ..Default::default()
        },
    );

    // fratrie : sans ligne à elle pour une personne morte avant cinq ans, ou dont les parents sont inconnus
    let a_survecu = |p: &Id| leurs_sorts.get(p) == Some(&Sort::Survie);
    let concernes: Arc<Ensemble<Id>> = Arc::new(personnes.keys().filter(|p| leurs_sorts.get(*p) != Some(&Sort::Mort)).copied().collect());
    let (mut freres, mut survivants) = (Table::default(), Table::default());
    for p in concernes.iter().filter(|p| graphe.origine.contains_key(*p)) {
        let fratrie = graphe.fratrie(*p);
        let siens = || std::iter::once(p).chain(fratrie.iter().flat_map(|(_, f)| f));
        freres.insert(*p, siens().count() as i64);
        let grands = siens().filter(|f| a_survecu(f)).count() as i64;
        if grands > 0 {
            survivants.insert(*p, grands);
        }
    }
    for (nom, nombres) in [(FRERES, freres), (SURVIVANTS, survivants)] {
        mesures.insert(
            nom,
            Mesure {
                valeurs: ranger(&nombres, &tranches),
                libelles: tranches.clone(),
                base: Some(concernes.clone()),
                fixe: true,
                nombres: Some(nombres),
                annees: Some(nes.clone()),
                ..Default::default()
            },
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fait(ordre: &str, signe: &'static str) -> Fait {
        Fait { type_: Type::Autre, ordre: ordre.to_owned(), annee: ordre.get(..4).and_then(|a| a.parse().ok()), signe, site: None }
    }

    #[test]
    fn age_revolu() {
        let ne = fait("1800-05-10", "");
        assert_eq!(age(Some(&ne), &fait("1850-05-09", "")), Some(49));
        assert_eq!(age(Some(&ne), &fait("1850-05-10", "")), Some(50));
        assert_eq!(age(Some(&ne), &fait("1850-01-01", "v")), None);
        assert_eq!(age(Some(&ne), &fait("", "")), None);
        assert_eq!(age(None, &ne), None);
    }

    #[test]
    fn tranches_nommees() {
        let t = libelles_fixes(tranches_d_enfants());
        assert_eq!((t.len(), &*tranche(1, &t)[0], &*tranche(11, &t)[0], &*tranche(30, &t)[0]), (12, "1", "11", "12"));
        let t = libelles_fixes(tranches_de_noces());
        assert_eq!((&*tranche(14, &t)[0], &*tranche(49, &t)[0], t["45"].as_str()), ("0", "45", "45 à 49 ans"));
        assert!(tranche(4, &libelles_fixes(tranches_d_age())).is_empty());
    }

    #[test]
    fn la_forme_la_plus_courante_l_emporte() {
        let v = |forme: &str| vec![Valeur { cle: "edme".into(), forme: forme.into() }];
        let ecrits = Ecrits::lire([(1, v("Edme")), (2, v("Edmé")), (3, v("Edmé")), (4, Vec::new())].into_iter().collect());
        assert_eq!((ecrits.formes["edme"].as_str(), ecrits.cles.len(), ecrits.effectifs()["edme"]), ("Edmé", 3, 3));
    }

    /// Chaque domaine du référentiel est réuni quelque part, sauf un, laissé à « Autre ». La page nomme les activités dans le même ordre : ses couleurs en dépendent.
    #[test]
    fn activites_du_referentiel_et_de_la_page() {
        let mut reunis: Vec<&str> = ACTIVITES.iter().flat_map(|(_, siens)| *siens).copied().chain(["Propriétaires et rentiers"]).collect();
        let mut connus: Vec<&str> = crate::stockage::referentiels::DOMAINES.keys().map(String::as_str).collect();
        reunis.sort_unstable();
        connus.sort_unstable();
        assert_eq!(reunis, connus);
        let page = std::fs::read_to_string(concat!(env!("CARGO_MANIFEST_DIR"), "/page/src/donnees/coloration.ts")).unwrap();
        let noms: Vec<String> = ACTIVITES.iter().map(|(nom, _)| format!("'{nom}'")).collect();
        assert!(page.contains(&format!("const DOMAINES = [{}];", noms.join(", "))));
    }
}
