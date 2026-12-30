//! Serveur web : pages et API JSON.
//!
//! L'affichage ne lit que la base ; les .ged ne sont ouverts qu'au rafraîchissement, demandé par un bouton. Sans mot de passe : réservé à cet
//! ordinateur ou à un réseau privé ; les noms inconnus et les écritures venues d'un autre site sont refusés.

use std::ffi::OsStr;
use std::net::TcpListener;
use std::path::Path;
use std::sync::Arc;
use std::time::Duration;
use std::{future, thread};

use axum::extract::{RawQuery, Request, State};
use axum::http::{HeaderName, HeaderValue, Method, StatusCode, header};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Redirect, Response};
use axum::routing::{get, get_service};
use axum::{Router, serve};
use tower_http::CompressionLevel;
use tower_http::compression::CompressionLayer;
use tower_http::compression::predicate::{NotForContentType, Predicate, SizeAbove};
use tower_http::services::{ServeDir, ServeFile};

use crate::api::commun::{Application, preparer};
use crate::api::memoire::Memoire;
use crate::api::{self, expliquer};
use crate::configuration::Emplacements;
use crate::erreur::{Resultat, refus};
use crate::importation::moteur::Moteur;
use crate::provenance::{autre_site, nom_admis};

/// Données sur des personnes vivantes : la page ne peut rien charger ni envoyer hors de ce serveur.
const SECURITE: [(HeaderName, &str); 3] = [
    (
        header::CONTENT_SECURITY_POLICY,
        "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
    ),
    (header::X_CONTENT_TYPE_OPTIONS, "nosniff"),
    (header::REFERRER_POLICY, "no-referrer"),
];
/// Fond de carte : lu par morceaux, déjà compressé.
const FOND: &str = "application/vnd.pmtiles";
/// Octets : en deçà, compresser ne gagne rien.
const COMPRESSER_AU_DELA: u64 = 1024;
/// Écrans de la page, une adresse chacun : la page elle-même (`page/src/pages/Application.tsx`) montre celui qui est demandé.
const ECRANS: [&str; 6] = ["constellation", "carte", "statistiques", "donnees", "lieux", "regroupements"];
/// Demandes traitées à la fois ; les suivantes attendent leur tour.
const DEMANDES_MAX: usize = 32;
/// Sans visite pendant ce temps, les calculs gardés sont oubliés : près de 300 Mo pour 100 000 personnes, refaits en quelques secondes.
const OUBLIER_APRES: Duration = Duration::from_secs(30 * 60);
/// Entre deux vérifications.
const RONDE: Duration = Duration::from_secs(60);

/// Répond jusqu'à l'arrêt du service. `pret` est appelée quand plus rien ne peut empêcher de répondre.
pub fn servir(emplacements: Emplacements, noms: Vec<String>, ecoute: TcpListener, pret: impl FnOnce()) -> Resultat<()> {
    if !emplacements.web.join("index.html").is_file() {
        return refus(format!("Pages introuvables dans {} : laisser le programme dans le dossier de l'application", emplacements.web.display()));
    }
    let application = demarrer(Arc::new(emplacements))?;
    let web = pages(&application.emplacements.web);
    let compression = CompressionLayer::new()
        .quality(CompressionLevel::Fastest)
        .compress_when(SizeAbove::new(COMPRESSER_AU_DELA).and(NotForContentType::IMAGES).and(NotForContentType::const_new(FOND)));
    let routeur = api::routes()
        .route("/sante", get(|| async { "ok" }))
        .method_not_allowed_fallback(|| async { expliquer(StatusCode::METHOD_NOT_ALLOWED, "Method Not Allowed") })
        .route("/api/{*reste}", axum::routing::any(|| async { expliquer(StatusCode::NOT_FOUND, "Not Found") }))
        .fallback_service(web)
        .layer(middleware::from_fn_with_state(Arc::from(noms), garder))
        .layer(compression)
        .with_state(application);
    let execution = tokio::runtime::Builder::new_multi_thread().worker_threads(2).max_blocking_threads(DEMANDES_MAX).enable_all().build()?;
    let fait = execution.block_on(async {
        ecoute.set_nonblocking(true)?; // exigé par tokio
        let ecoute = tokio::net::TcpListener::from_std(ecoute)?;
        pret();
        serve(ecoute, routeur).with_graceful_shutdown(arret()).await
    });
    execution.shutdown_background(); // un calcul en cours ne retient pas l'arrêt
    Ok(fait?)
}

fn demarrer(emplacements: Arc<Emplacements>) -> Resultat<Arc<Application>> {
    let memoire = Arc::new(Memoire::default());
    let (lieux, calculs) = (emplacements.clone(), memoire.clone());
    let calculer = move || {
        let (lieux, calculs) = (lieux.clone(), calculs.clone());
        thread::spawn(move || {
            if let Err(e) = preparer(&lieux, &calculs) {
                eprintln!("Calculs d'avance en échec : {e}"); // ils seront refaits, et l'erreur montrée, à la première demande
            }
        });
    };
    calculer();
    let gardee = memoire.clone();
    thread::spawn(move || {
        loop {
            thread::sleep(RONDE);
            gardee.oublier_apres(OUBLIER_APRES);
        }
    });
    Ok(Arc::new(Application { moteur: Moteur::demarrer(emplacements.clone(), calculer)?, memoire, emplacements }))
}

/// Page de l'application, et fichiers qu'elle charge.
fn pages(web: &Path) -> Router {
    let page = || get_service(ServeFile::new(web.join("index.html")));
    let ecrans = ECRANS.iter().fold(Router::new().route("/index.html", get(|RawQuery(q)| rediriger("", q))), |routeur, ecran| {
        routeur.route(&format!("/{ecran}"), page()).route(&format!("/{ecran}.html"), get(move |RawQuery(q)| rediriger(ecran, q)))
    });
    ecrans.fallback_service(ServeDir::new(web).redirect_to_trailing_slash(false)).layer(middleware::from_fn(presenter))
}

/// Adresses d'avant la v2 (`carte.html?…`), gardées dans des favoris : le même écran, avec ce qu'elles demandaient.
async fn rediriger(ecran: &str, demande: Option<String>) -> Redirect {
    Redirect::temporary(&format!("/{ecran}{}", demande.map(|d| format!("?{d}")).unwrap_or_default()))
}

/// Nature des fichiers que le serveur ne connaît pas, et refus dits comme ceux de l'API.
async fn presenter(demande: Request, suite: Next) -> Response {
    let fond = Path::new(demande.uri().path()).extension() == Some(OsStr::new("pmtiles"));
    let mut reponse = suite.run(demande).await;
    match reponse.status() {
        StatusCode::NOT_FOUND => return expliquer(StatusCode::NOT_FOUND, "Not Found"),
        StatusCode::METHOD_NOT_ALLOWED => {
            let mut refus = expliquer(StatusCode::METHOD_NOT_ALLOWED, "Method Not Allowed");
            refus.headers_mut().insert(header::ALLOW, HeaderValue::from_static("GET, HEAD"));
            return refus;
        }
        _ => {}
    }
    if let Some(nature) = reponse.headers_mut().get_mut(header::CONTENT_TYPE) {
        match nature.to_str().unwrap_or_default() {
            _ if fond => *nature = HeaderValue::from_static(FOND),
            "text/html" => *nature = HeaderValue::from_static("text/html; charset=utf-8"),
            "text/javascript" => *nature = HeaderValue::from_static("text/javascript; charset=utf-8"),
            "text/css" => *nature = HeaderValue::from_static("text/css; charset=utf-8"),
            _ => {}
        }
    }
    reponse
}

/// Refuse les noms inconnus et les écritures venues d'un autre site, et protège chaque réponse.
async fn garder(State(noms): State<Arc<[String]>>, demande: Request, suite: Next) -> Response {
    if !nom_admis(demande.headers(), &noms) {
        return (StatusCode::FORBIDDEN, "Nom d'adresse inconnu : l'ajouter à GENEALOGIE_NOMS s'il est bien le vôtre").into_response();
    }
    if ![Method::GET, Method::HEAD].contains(demande.method()) && autre_site(demande.headers()) {
        return (StatusCode::FORBIDDEN, "Requête venue d'un autre site : refusée").into_response();
    }
    let garde = if demande.uri().path().starts_with("/api/") { "no-store" } else { "no-cache" };
    let mut reponse = suite.run(demande).await;
    let entetes = reponse.headers_mut();
    for (nom, valeur) in SECURITE {
        entetes.insert(nom, HeaderValue::from_static(valeur));
    }
    entetes.insert(header::CACHE_CONTROL, HeaderValue::from_static(garde));
    reponse
}

/// Arrêt demandé : Ctrl-C, ou par systemd.
async fn arret() {
    let clavier = async {
        if tokio::signal::ctrl_c().await.is_err() {
            future::pending::<()>().await;
        }
    };
    #[cfg(unix)]
    let service = async {
        match tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate()) {
            Ok(mut signal) => signal.recv().await,
            Err(_) => future::pending().await,
        }
    };
    #[cfg(not(unix))]
    let service = future::pending::<Option<()>>();
    let (mut clavier, mut service) = (std::pin::pin!(clavier), std::pin::pin!(service));
    future::poll_fn(|c| {
        if clavier.as_mut().poll(c).is_ready() || service.as_mut().poll(c).is_ready() { std::task::Poll::Ready(()) } else { std::task::Poll::Pending }
    })
    .await;
}
