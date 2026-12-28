//! Déroulement d'un rafraîchissement : comparaison du dossier, construction en arrière-plan, confirmation, bascule.
//!
//! Phases : repos → construction → repos (basculé), confirmation (l'utilisateur tranche) ou échec (l'ancienne base reste en place).

use std::io::{BufRead, BufReader};
use std::process::{Command, Stdio};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::{env, fs, thread};

use jiff::ZonedDateTime;
use serde::Serialize;
use serde_json::{Map, Value};

use super::dossier::{self, Empreintes};
use super::tache::{Action, Plan, Source};
use crate::calculs::derivation;
use crate::configuration::Emplacements;
use crate::erreur::{Erreur, Resultat, refus};
use crate::rapprochement::identite::Identites;
use crate::rapprochement::retrouver::Resolution;
use crate::stockage::choix::{self, Fichier};
use crate::stockage::{arbre, bascule};
use crate::tables::{Id, Table};

/// Tel que la page le lit.
#[derive(Clone, Serialize)]
#[serde(tag = "phase", rename_all = "lowercase")]
pub enum Etat {
    Repos {
        /// Compte rendu du calcul qui vient de finir.
        #[serde(skip_serializing_if = "Option::is_none")]
        termine: Option<Map<String, Value>>,
    },
    Construction {
        etape: String,
        /// De 0 à 1, si elle se mesure.
        part: Option<f64>,
    },
    Confirmation(Map<String, Value>),
    Echec {
        erreur: String,
    },
}

impl Etat {
    const REPOS: Self = Self::Repos { termine: None };

    fn construction(etape: &str) -> Self {
        Self::Construction { etape: etape.to_owned(), part: None }
    }

    fn occupe(&self) -> bool {
        matches!(self, Self::Construction { .. } | Self::Confirmation(_))
    }
}

/// Un fichier du dossier face à la base en service.
#[derive(Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
enum Comparaison {
    Inchange,
    Modifie,
    AImporter,
    Nouveau,
    Disparu,
    /// Ni dans le dossier, ni dans la base.
    Absent,
    Ignore,
    IgnoreARetirer,
}

#[derive(Clone, Serialize)]
struct Ligne {
    id: Option<i64>,
    nom: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    branche: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    ignore: Option<bool>,
    etat: Comparaison,
}

#[derive(Serialize)]
pub struct Releve {
    fichiers: Vec<Ligne>,
    /// Aucun fichier connu : premier import.
    premier: bool,
    pub change: bool,
}

/// Ce que l'utilisateur a décidé d'un fichier nouveau.
#[derive(Clone, PartialEq)]
enum Decision {
    Branche,
    Ignorer,
    /// Numéro du fichier disparu dont il prend la place.
    Remplace(i64),
    Inconnue,
}

#[derive(Default)]
pub struct Decisions {
    nouveaux: Table<String, Decision>,
    /// Fichiers disparus dont le retrait est accepté.
    retirer: Vec<i64>,
}

fn decision_inconnue<T>(nom: &str) -> Resultat<T> {
    refus(format!("{nom} : décision inconnue"))
}

impl Decisions {
    /// {"nouveaux": {nom: "branche" | "ignorer" | numéro du fichier remplacé}, "retirer": [numéros]}
    pub fn lire(texte: &Map<String, Value>) -> Resultat<Self> {
        let mut lues = Self::default();
        for (nom, d) in texte.get("nouveaux").and_then(Value::as_object).into_iter().flatten() {
            let decision = match (d.as_str(), d.as_i64()) {
                (Some("branche"), _) => Decision::Branche,
                (Some("ignorer"), _) => Decision::Ignorer,
                (Some(_), _) => Decision::Inconnue,
                (_, Some(numero)) => Decision::Remplace(numero),
                _ => return decision_inconnue(nom),
            };
            lues.nouveaux.insert(nom.clone(), decision);
        }
        lues.retirer = texte.get("retirer").and_then(Value::as_array).into_iter().flatten().filter_map(Value::as_i64).collect();
        Ok(lues)
    }
}

#[derive(Serialize)]
pub struct Disparu {
    id: i64,
    nom: String,
    branche: String,
}

/// Suite donnée à une demande de rafraîchissement.
#[derive(Serialize)]
#[serde(tag = "resultat", rename_all = "lowercase")]
pub enum Suite {
    Inchange,
    Lance,
    /// Fichiers nouveaux ou disparus sur lesquels l'utilisateur ne s'est pas encore prononcé.
    Questions {
        nouveaux: Vec<String>,
        disparus: Vec<Disparu>,
    },
}

pub struct Moteur {
    emplacements: Arc<Emplacements>,
    etat: Mutex<Etat>,
    empreintes: Empreintes,
    /// Appelé quand une autre base entre en service.
    apres_bascule: Box<dyn Fn() + Send + Sync>,
}

impl Moteur {
    /// Une construction interrompue est oubliée : l'ancienne base n'a pas bougé.
    pub fn demarrer(emplacements: Arc<Emplacements>, apres_bascule: impl Fn() + Send + Sync + 'static) -> Resultat<Arc<Self>> {
        if let Some(donnees) = emplacements.base.parent() {
            fs::create_dir_all(donnees)?;
        }
        bascule::effacer(&emplacements.base_nouvelle)?;
        Ok(Arc::new(Self { emplacements, etat: Mutex::new(Etat::REPOS), empreintes: Empreintes::default(), apres_bascule: Box::new(apres_bascule) }))
    }

    // --- état ---

    fn verrou(&self) -> MutexGuard<'_, Etat> {
        self.etat.lock().unwrap_or_else(PoisonError::into_inner)
    }

    pub fn etat(&self) -> Etat {
        self.verrou().clone()
    }

    fn poser(&self, etat: Etat) {
        *self.verrou() = etat;
    }

    /// Passe en construction, ou refuse : un seul calcul à la fois.
    fn reserver(&self) -> Resultat<()> {
        let mut etat = self.verrou();
        if etat.occupe() {
            return Err(Erreur::Occupe("Un rafraîchissement est déjà en cours".to_owned()));
        }
        *etat = Etat::construction("Préparation");
        Ok(())
    }

    pub fn verifier_libre(&self) -> Resultat<()> {
        if self.verrou().occupe() {
            return Err(Erreur::Occupe("Attendre la fin du rafraîchissement en cours".to_owned()));
        }
        Ok(())
    }

    // --- dossier source ---

    /// Fichiers du dossier face à la base en service.
    pub fn comparer_dossier(&self, choisis: &rusqlite::Connection) -> Resultat<Releve> {
        let presents = dossier::lister(&self.emplacements.source)?;
        let mut importes: Table<i64, String> = Table::default();
        if self.emplacements.base.exists() {
            let connexion = arbre::ouvrir(&self.emplacements.base)?;
            importes =
                connexion.prepare("SELECT id, empreinte FROM fichiers")?.query_map([], |l| Ok((l.get(0)?, l.get(1)?)))?.collect::<Result<_, _>>()?;
        }
        let connus = choix::fichiers(choisis)?;
        let premier = connus.is_empty();
        let nouveaux: Vec<Ligne> = presents
            .keys()
            .filter(|nom| connus.iter().all(|f| f.nom != **nom))
            .map(|nom| Ligne { id: None, nom: nom.clone(), branche: None, ignore: None, etat: Comparaison::Nouveau })
            .collect();
        let mut fichiers = Vec::new();
        for Fichier { id, nom, branche, ignore } in connus {
            let etat = match (importes.get(&id), presents.get(&nom)) {
                (Some(_), _) if ignore => Comparaison::IgnoreARetirer,
                (None, _) if ignore => Comparaison::Ignore,
                (Some(_), None) => Comparaison::Disparu,
                (None, None) => Comparaison::Absent,
                (None, Some(_)) => Comparaison::AImporter,
                (Some(connue), Some(chemin)) if self.empreintes.de(chemin)? == *connue => Comparaison::Inchange,
                _ => Comparaison::Modifie,
            };
            fichiers.push(Ligne { id: Some(id), nom, branche: Some(branche), ignore: Some(ignore), etat });
        }
        fichiers.extend(nouveaux);
        let change = fichiers.iter().any(|f| !matches!(f.etat, Comparaison::Inchange | Comparaison::Ignore | Comparaison::Absent));
        Ok(Releve { fichiers, premier, change })
    }

    // --- rafraîchissement ---

    pub fn rafraichir(self: &Arc<Self>, decisions: &Decisions) -> Resultat<Suite> {
        self.reserver()?;
        let suite = self.preparer(decisions);
        match suite {
            Ok((suite, Some(plan))) => {
                self.lancer(plan);
                Ok(suite)
            }
            autre => {
                self.poser(Etat::REPOS);
                autre.map(|(suite, _)| suite)
            }
        }
    }

    fn preparer(&self, decisions: &Decisions) -> Resultat<(Suite, Option<Plan>)> {
        let mut choisis = choix::ouvrir(&self.emplacements.choix)?;
        let releve = self.comparer_dossier(&choisis)?;
        if !releve.change {
            return Ok((Suite::Inchange, None));
        }
        if let Some(questions) = questions(&releve, decisions) {
            return Ok((questions, None));
        }
        let fichiers = self.retenir(&mut choisis, &releve, decisions)?;
        if fichiers.is_empty() {
            return refus(if releve.fichiers.iter().any(|f| f.ignore == Some(true)) {
                "Aucun fichier à charger : cochez « Charger » pour au moins un fichier"
            } else {
                "Aucun fichier .ged à lire dans le dossier source"
            });
        }
        Ok((Suite::Lance, Some(self.plan(Action::Construire, fichiers))))
    }

    /// Enregistre les décisions prises sur les fichiers nouveaux, puis rend ceux à lire.
    fn retenir(&self, choisis: &mut rusqlite::Connection, releve: &Releve, decisions: &Decisions) -> Resultat<Vec<Source>> {
        let presents = dossier::lister(&self.emplacements.source)?;
        let mut connus: Table<i64, &str> = releve.fichiers.iter().filter_map(|f| Some((f.id?, f.nom.as_str()))).collect();
        let transaction = choix::ecrire(choisis)?;
        for f in releve.fichiers.iter().filter(|f| f.etat == Comparaison::Nouveau) {
            match decisions.nouveaux.get(&f.nom).unwrap_or(&Decision::Branche) {
                Decision::Remplace(numero) => {
                    if connus.get(numero).is_none_or(|nom| presents.contains_key(*nom)) {
                        return refus(format!("{} : seul un fichier disparu du dossier peut être remplacé", f.nom));
                    }
                    choix::renommer_fichier(&transaction, *numero, &f.nom)?;
                    connus.insert(*numero, &f.nom);
                }
                Decision::Inconnue => return decision_inconnue(&f.nom),
                decision => {
                    choix::ajouter_fichier(&transaction, &f.nom, *decision == Decision::Ignorer)?;
                }
            }
        }
        transaction.commit()?;
        let charges = choix::fichiers(choisis)?.into_iter().filter(|f| !f.ignore);
        Ok(charges.filter_map(|f| Some(Source { id: f.id, chemin: presents.get(&f.nom)?.clone(), nom: f.nom })).collect())
    }

    fn plan(&self, action: Action, fichiers: Vec<Source>) -> Plan {
        let e = &self.emplacements;
        let date = ZonedDateTime::now().strftime("%Y-%m-%dT%H:%M:%S").to_string();
        Plan { action, nouvelle: e.base_nouvelle.clone(), actuelle: e.base.clone(), choix: e.choix.clone(), date, fichiers }
    }

    /// Refait les calculs après des fusions ou des rattachements.
    pub fn appliquer_choix(self: &Arc<Self>) -> Resultat<()> {
        if !self.emplacements.base.exists() {
            return refus("Aucune donnée importée");
        }
        self.reserver()?;
        self.lancer(self.plan(Action::Rederiver, Vec::new()));
        Ok(())
    }

    fn lancer(self: &Arc<Self>, plan: Plan) {
        let moteur = Arc::clone(self);
        thread::spawn(move || {
            if let Err(erreur) = moteur.suivre(&plan) {
                moteur.echouer(&erreur); // montré à l'utilisateur ; l'ancienne base reste en service
            }
        });
    }

    fn echouer(&self, erreur: &Erreur) {
        eprintln!("Rafraîchissement en échec : {erreur}");
        if let Err(e) = bascule::effacer(&self.emplacements.base_nouvelle) {
            eprintln!("Base inachevée non effacée : {e}");
        }
        self.poser(Etat::Echec { erreur: erreur.to_string() });
    }

    fn suivre(&self, plan: &Plan) -> Resultat<()> {
        let mut processus = Command::new(env::current_exe()?).arg("construire").stdin(Stdio::piped()).stdout(Stdio::piped()).spawn()?;
        let mut dernier = Map::new();
        if let (Some(entree), Some(sortie)) = (processus.stdin.take(), processus.stdout.take()) {
            serde_json::to_writer(entree, plan)?;
            for ligne in BufReader::new(sortie).lines() {
                dernier = serde_json::from_str(&ligne?)?;
                if let Some(etape) = dernier.get("etape").and_then(Value::as_str) {
                    self.poser(Etat::Construction { etape: etape.to_owned(), part: dernier.get("part").and_then(Value::as_f64) });
                }
            }
        }
        let fin = processus.wait()?;
        let Some(Value::Object(fait)) = dernier.remove("resultat") else {
            let raison = dernier.get("erreur").and_then(Value::as_str).map(str::to_owned);
            return refus(raison.unwrap_or_else(|| format!("le calcul s'est arrêté ({fin}), voir le journal du service")));
        };
        let suspect = fait.get("bilan").and_then(Value::as_array).into_iter().flatten().any(|f| f["suspect"] == true);
        let mut resultat = Map::from_iter([("action".to_owned(), serde_json::to_value(plan.action)?)]);
        resultat.extend(fait);
        if suspect {
            self.poser(Etat::Confirmation(resultat));
            return Ok(());
        }
        self.basculer(plan.action == Action::Construire, resultat)
    }

    fn basculer(&self, garder_l_ancienne: bool, resultat: Map<String, Value>) -> Resultat<()> {
        let e = &self.emplacements;
        if garder_l_ancienne && e.base.exists() {
            bascule::doubler(&e.base, &e.base_precedente)?;
        }
        bascule::remplacer(&e.base_nouvelle, &e.base)?;
        self.actualiser_designations()?;
        self.poser(Etat::Repos { termine: Some(resultat) });
        (self.apres_bascule)();
        Ok(())
    }

    /// Les choix suivent la numérotation et l'identité de la base en service, qu'elle soit neuve ou remise en place.
    fn actualiser_designations(&self) -> Resultat<()> {
        let mut connexion = arbre::ouvrir_en_ecriture(&self.emplacements.base)?;
        let mut choisis = choix::ouvrir(&self.emplacements.choix)?;
        let identites = Identites::toutes(&connexion)?;
        let (base, choisis) = (connexion.transaction()?, choix::ecrire(&mut choisis)?);
        let resolutions = derivation::resoudre(&base, &choisis, &identites)?;
        let fiche = |(reference, r): (&Id, &Resolution)| {
            let individu = r.individu()?;
            let (fichier, xref) = &identites.fiches[&individu];
            Some((*reference, *fichier, xref.as_str(), identites.de(individu)))
        };
        let perdues: Vec<Id> = resolutions.iter().filter(|(_, r)| matches!(r, Resolution::Douteuse(_))).map(|(reference, _)| *reference).collect();
        choix::redesigner_toutes(&choisis, &resolutions.iter().filter_map(fiche).collect::<Vec<_>>(), &perdues)?;
        base.commit()?;
        Ok(choisis.commit()?)
    }

    pub fn confirmer(&self, accepter: bool) -> Resultat<()> {
        let resultat = {
            let mut etat = self.verrou();
            let Etat::Confirmation(resultat) = &mut *etat else { return refus("Rien à confirmer") };
            let resultat = std::mem::take(resultat);
            *etat = Etat::construction("Bascule");
            resultat
        };
        if accepter {
            return self.basculer(true, resultat).inspect_err(|e| self.poser(Etat::Echec { erreur: e.to_string() }));
        }
        let efface = bascule::effacer(&self.emplacements.base_nouvelle);
        self.poser(Etat::REPOS);
        Ok(efface?)
    }

    /// Échange la base en service et la précédente : l'opération s'annule en la refaisant.
    pub fn revenir(&self) -> Resultat<()> {
        let e = &self.emplacements;
        if !e.base_precedente.exists() {
            return refus("Aucune base précédente");
        }
        self.reserver()?;
        let echange = || {
            bascule::doubler(&e.base, &e.base_nouvelle)?;
            bascule::remplacer(&e.base_precedente, &e.base)?;
            bascule::remplacer(&e.base_nouvelle, &e.base_precedente)?;
            self.actualiser_designations()
        };
        let fait = echange();
        self.poser(Etat::REPOS);
        fait?;
        (self.apres_bascule)();
        Ok(())
    }
}

/// None si l'utilisateur s'est prononcé sur tout. Rien à demander au premier import.
fn questions(releve: &Releve, decisions: &Decisions) -> Option<Suite> {
    if releve.premier {
        return None;
    }
    let dans = |etat| releve.fichiers.iter().filter(move |f| f.etat == etat);
    let nouveaux: Vec<String> = dans(Comparaison::Nouveau).map(|f| f.nom.clone()).filter(|nom| !decisions.nouveaux.contains_key(nom)).collect();
    let tranche = |id: i64| decisions.retirer.contains(&id) || decisions.nouveaux.values().any(|d| *d == Decision::Remplace(id));
    let disparus: Vec<Disparu> = dans(Comparaison::Disparu)
        .filter_map(|f| Some(Disparu { id: f.id.filter(|id| !tranche(*id))?, nom: f.nom.clone(), branche: f.branche.clone()? }))
        .collect();
    (!nouveaux.is_empty() || !disparus.is_empty()).then_some(Suite::Questions { nouveaux, disparus })
}
