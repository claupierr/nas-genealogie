//! API : chaque route, son adresse et la fonction qui y répond. Les fonctions ne connaissent pas le web ; `servir` fait le lien.

mod carte;
pub mod commun;
mod donnees;
mod liens;
mod lieux;
pub mod memoire;
mod personnes;
mod rapprochements;
mod regroupements;
mod statistiques;

use std::sync::Arc;

use axum::Router;
use axum::body::Bytes;
use axum::extract::{Path, Query, State};
use axum::http::{HeaderMap, StatusCode, header};
use axum::response::{IntoResponse, Response};
use axum::routing::{MethodFilter, MethodRouter, on};
use serde_json::json;

use commun::{Application, Demande, Reponse};

use crate::erreur::{Erreur, Resultat};

type Partagee = Arc<Application>;
type Fonction = fn(&Application, &Demande) -> Resultat<Reponse>;

const GET: MethodFilter = MethodFilter::GET;
const PATCH: MethodFilter = MethodFilter::PATCH;
const POST: MethodFilter = MethodFilter::POST;
const PUT: MethodFilter = MethodFilter::PUT;

pub fn routes() -> Router<Partagee> {
    Router::new()
        .route("/api/recherche", servir(GET, personnes::rechercher))
        .route("/api/arbre/{ref}", servir(GET, personnes::lire_arbre))
        .route("/api/personnes/{ref}", servir(GET, personnes::lire_fiche))
        .route("/api/personnes/{ref}/valeurs", servir(PUT, personnes::retenir_valeur))
        .route("/api/centrale", servir(PUT, personnes::definir_centrale))
        .route("/api/parente", servir(GET, liens::lire_parente))
        .route("/api/liaison", servir(GET, liens::lire_liaison))
        .route("/api/consanguinite/{ref}", servir(GET, liens::lire_consanguinite))
        .route("/api/carte", servir(GET, carte::lire_carte))
        .route("/api/carte/lieu", servir(GET, carte::lire_lieu))
        .route("/api/parcours/{ref}", servir(GET, carte::lire_parcours))
        .route("/api/lieux", servir(GET, lieux::lister).merge(servir(PUT, lieux::corriger)))
        .route("/api/lieux/recherche", servir(GET, lieux::rechercher))
        .route("/api/statistiques", servir(GET, statistiques::lire))
        .route("/api/statistiques/valeurs", servir(GET, statistiques::lire_valeurs))
        .route("/api/statistiques/liste", servir(GET, statistiques::lister))
        .route("/api/regroupements", servir(GET, regroupements::lister).merge(servir(PUT, regroupements::decider)))
        .route("/api/etat", servir(GET, donnees::lire_etat))
        .route("/api/donnees", servir(GET, donnees::lire_donnees))
        .route("/api/donnees/fichiers", servir(GET, donnees::lister_fichiers))
        .route("/api/donnees/fichiers/{fichier}", servir(PATCH, donnees::modifier_fichier))
        .route("/api/donnees/rafraichir", servir(POST, donnees::rafraichir))
        .route("/api/donnees/confirmer", servir(POST, donnees::confirmer))
        .route("/api/donnees/revenir", servir(POST, donnees::revenir))
        .route("/api/reglages", servir(PATCH, donnees::modifier_reglages))
        .route("/api/session", servir(PATCH, donnees::modifier_session))
        .route("/api/rapprochements", servir(GET, rapprochements::lister).merge(servir(POST, rapprochements::decider)))
        .route("/api/rapprochements/appliquer", servir(POST, rapprochements::appliquer))
        .route("/api/orphelins/{personne}", servir(POST, rapprochements::rattacher))
}

/// Les fonctions lisent des bases et calculent longuement : elles tournent à part, pour que le serveur continue de répondre aux autres.
fn servir(methode: MethodFilter, fonction: Fonction) -> MethodRouter<Partagee> {
    on(
        methode,
        move |State(app): State<Partagee>,
              chemin: Option<Path<String>>,
              Query(parametres): Query<Vec<(String, String)>>,
              entetes: HeaderMap,
              corps: Bytes| async move {
            let en_json = entetes.get(header::CONTENT_TYPE).and_then(|t| t.to_str().ok()).is_some_and(|t| t.starts_with("application/json"));
            let faire = move || {
                let corps = if corps.is_empty() {
                    None
                } else if en_json {
                    Some(serde_json::from_slice(&corps).map_err(|e| Erreur::MalFormee(format!("JSON illisible : {e}")))?)
                } else {
                    return Err(Erreur::MalFormee("JSON attendu".to_owned()));
                };
                fonction(&app, &Demande { chemin: chemin.map_or_else(String::new, |Path(c)| c), parametres, corps })
            };
            match tokio::task::spawn_blocking(faire).await {
                Ok(Ok(Reponse(json))) => ([(header::CONTENT_TYPE, "application/json")], json).into_response(),
                Ok(Err(erreur)) => refuser(&erreur),
                Err(panique) => refuser(&Erreur::Panne(panique.to_string())),
            }
        },
    )
}

fn refuser(erreur: &Erreur) -> Response {
    let code = match erreur {
        Erreur::Introuvable(_) => StatusCode::NOT_FOUND,
        Erreur::Refus(_) => StatusCode::BAD_REQUEST,
        Erreur::Occupe(_) => StatusCode::CONFLICT,
        Erreur::MalFormee(_) => StatusCode::UNPROCESSABLE_ENTITY,
        Erreur::Disque(_) | Erreur::Panne(_) => {
            eprintln!("Demande en échec : {erreur}");
            return expliquer(StatusCode::INTERNAL_SERVER_ERROR, "Panne du serveur, voir son journal");
        }
    };
    expliquer(code, &erreur.to_string())
}

/// Refus, tel que la page sait le montrer.
pub fn expliquer(code: StatusCode, message: &str) -> Response {
    (code, [(header::CONTENT_TYPE, "application/json")], json!({ "detail": message }).to_string()).into_response()
}
