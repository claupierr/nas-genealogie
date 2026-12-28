//! Par quel nom une demande est arrivée, et depuis quel site.
//!
//! Sans mot de passe, n'écouter que sur cet ordinateur ne suffit pas : un site piégé peut faire pointer son propre nom vers 127.0.0.1, et le
//! navigateur croirait alors lire ce site. Sont donc seuls admis les noms que personne ne peut acheter, et ceux que l'on a réglés.

use std::net::{IpAddr, Ipv6Addr};

use axum::http::{HeaderMap, HeaderValue, header};

/// Terminaisons réservées aux réseaux privés, ou attribuées par Tailscale à ses propres machines.
const PRIVEES: [&str; 7] = [".localhost", ".local", ".lan", ".home", ".home.arpa", ".internal", ".ts.net"];

/// Vrai si l'adresse demandée est un nombre, un nom privé ou l'un des noms réglés. Un navigateur envoie toujours « Host ».
pub fn nom_admis(entetes: &HeaderMap, regles: &[String]) -> bool {
    match entetes.get(header::HOST) {
        None => true,
        Some(hote) => hote.to_str().is_ok_and(|h| admis(h, regles)),
    }
}

/// Vrai si le navigateur dit que la demande part d'un autre site.
pub fn autre_site(entetes: &HeaderMap) -> bool {
    !matches!(entetes.get("sec-fetch-site").map(HeaderValue::as_bytes), None | Some(b"same-origin" | b"none"))
}

fn admis(hote: &str, regles: &[String]) -> bool {
    if let Some(reste) = hote.strip_prefix('[') {
        return reste.split_once(']').is_some_and(|(nombre, _)| nombre.parse::<Ipv6Addr>().is_ok());
    }
    let nom = hote.split_once(':').map_or(hote, |(nom, _)| nom).trim_end_matches('.').to_ascii_lowercase();
    let prive = !nom.contains('.') || PRIVEES.iter().any(|fin| nom.ends_with(fin));
    !nom.is_empty() && (prive || nom.parse::<IpAddr>().is_ok() || regles.contains(&nom))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn noms_prives_nombres_et_noms_regles() {
        let regles = ["arbre.exemple.fr".to_owned()];
        for hote in [
            "localhost:8103",
            "127.0.0.1:8103",
            "192.168.1.10",
            "[::1]:8103",
            "[fd7a::1]",
            "nas:8103",
            "NAS",
            "nas.local",
            "nas.lan:80",
            "nas.tail0000.ts.net",
            "nas.tail0000.ts.net.:8443",
            "host.docker.internal:8103",
            "arbre.exemple.fr",
            "Arbre.Exemple.FR:443",
        ] {
            assert!(admis(hote, &regles), "{hote}");
        }
        for hote in [
            "",
            ":8103",
            "piege.example",
            "piege.example:8103",
            "127.0.0.1.piege.example",
            "localhost.piege.example:8103",
            "piegets.net",
            "arbre.exemple.fr.piege.example",
            "faux.arbre.exemple.fr",
            "[piege.example]:8103",
            "[::1",
        ] {
            assert!(!admis(hote, &regles), "{hote}");
        }
    }

    #[test]
    fn hote_absent_ou_illisible() {
        let mut entetes = HeaderMap::new();
        assert!(nom_admis(&entetes, &[]));
        entetes.insert(header::HOST, HeaderValue::from_bytes(b"\xe9t\xe9.example").unwrap());
        assert!(!nom_admis(&entetes, &[]));
    }
}
