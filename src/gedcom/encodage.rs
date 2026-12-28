//! Décodage d'un GEDCOM d'après son en-tête, vérifié sur les accents (UTF-8, UTF-16, ANSI, ANSEL).

use std::sync::LazyLock;

use regex::bytes::Regex;
use unicode_normalization::UnicodeNormalization;

use crate::erreur::{Erreur, Resultat};
use crate::texte::rogner;

const INCONNU: char = char::REPLACEMENT_CHARACTER;

pub struct Decode {
    pub texte: String,
    pub encodage: &'static str,
    pub avertissements: Vec<String>,
}

impl Decode {
    fn sur(texte: String, encodage: &'static str) -> Self {
        Self { texte, encodage, avertissements: Vec::new() }
    }

    fn avec(texte: String, encodage: &'static str, avertissement: String) -> Self {
        Self { texte, encodage, avertissements: vec![avertissement] }
    }
}

/// ANSEL (ANSI Z39.47), caractères isolés.
fn ansel_lettre(octet: u8) -> char {
    match octet {
        0..0x80 => octet as char,
        0xA1 => 'Ł',
        0xA2 => 'Ø',
        0xA3 => 'Đ',
        0xA4 => 'Þ',
        0xA5 => 'Æ',
        0xA6 => 'Œ',
        0xA7 => 'ʹ',
        0xA8 => '·',
        0xA9 => '♭',
        0xAA => '®',
        0xAB => '±',
        0xAC => 'Ơ',
        0xAD => 'Ư',
        0xAE => 'ʼ',
        0xB0 => 'ʻ',
        0xB1 => 'ł',
        0xB2 => 'ø',
        0xB3 => 'đ',
        0xB4 => 'þ',
        0xB5 => 'æ',
        0xB6 => 'œ',
        0xB7 => 'ʺ',
        0xB8 => 'ı',
        0xB9 => '£',
        0xBA => 'ð',
        0xBC => 'ơ',
        0xBD => 'ư',
        0xC0 => '°',
        0xC1 => 'ℓ',
        0xC2 => '℗',
        0xC3 => '©',
        0xC4 => '♯',
        0xC5 => '¿',
        0xC6 => '¡',
        0xCF => 'ß',
        _ => INCONNU,
    }
}

/// Signes diacritiques d'ANSEL, écrits AVANT la lettre qu'ils modifient.
fn ansel_signe(octet: u8) -> Option<char> {
    Some(match octet {
        0xE0 => '\u{309}',
        0xE1 => '\u{300}',
        0xE2 => '\u{301}',
        0xE3 => '\u{302}',
        0xE4 => '\u{303}',
        0xE5 => '\u{304}',
        0xE6 => '\u{306}',
        0xE7 => '\u{307}',
        0xE8 => '\u{308}',
        0xE9 => '\u{30c}',
        0xEA => '\u{30a}',
        0xEB => '\u{fe20}',
        0xEC => '\u{fe21}',
        0xED => '\u{315}',
        0xEE => '\u{30b}',
        0xEF => '\u{310}',
        0xF0 => '\u{327}',
        0xF1 => '\u{328}',
        0xF2 => '\u{323}',
        0xF3 => '\u{324}',
        0xF4 => '\u{325}',
        0xF5 => '\u{333}',
        0xF6 => '\u{332}',
        0xF7 => '\u{326}',
        0xF8 => '\u{31c}',
        0xF9 => '\u{32e}',
        0xFA => '\u{fe22}',
        0xFB => '\u{fe23}',
        0xFE => '\u{313}',
        _ => return None,
    })
}

fn decoder_ansel(octets: &[u8]) -> String {
    let (mut sortie, mut signes) = (String::with_capacity(octets.len()), Vec::new());
    for &octet in octets {
        if let Some(signe) = ansel_signe(octet) {
            signes.push(signe);
            continue;
        }
        sortie.push(ansel_lettre(octet));
        sortie.extend(signes.drain(..));
    }
    sortie.nfc().collect()
}

/// Windows-1252 : comme Latin-1, sauf 0x80 à 0x9F.
fn cp1252(octet: u8) -> char {
    const HAUTS: [char; 32] = [
        '€', INCONNU, '‚', 'ƒ', '„', '…', '†', '‡', 'ˆ', '‰', 'Š', '‹', 'Œ', INCONNU, 'Ž', INCONNU, INCONNU, '‘', '’', '“', '”', '•', '–', '—', '˜',
        '™', 'š', '›', 'œ', INCONNU, 'ž', 'Ÿ',
    ];
    if (0x80..0xA0).contains(&octet) { HAUTS[usize::from(octet - 0x80)] } else { octet as char }
}

fn utf16(octets: &[u8], petit_boutiste: bool) -> Resultat<String> {
    let abime = || Erreur::Refus("texte UTF-16 abîmé".to_owned());
    if octets.len() % 2 == 1 {
        return Err(abime());
    }
    let mots = octets.as_chunks().0.iter().map(|m| if petit_boutiste { u16::from_le_bytes(*m) } else { u16::from_be_bytes(*m) });
    char::decode_utf16(mots).collect::<Result<_, _>>().map_err(|_| abime())
}

fn annonce(octets: &[u8]) -> String {
    static CHAR: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?m-u)^\s*1 CHAR ([^\r\n]+)").expect("motif"));
    CHAR.captures(&octets[..octets.len().min(20_000)])
        .map(|c| rogner(&c[1].iter().map(|o| *o as char).collect::<String>()).to_uppercase())
        .unwrap_or_default()
}

fn inconnus(texte: &str) -> usize {
    texte.matches(INCONNU).count()
}

pub fn decoder(octets: &[u8]) -> Resultat<Decode> {
    if let Some(suite) = octets.strip_prefix(b"\xef\xbb\xbf") {
        let texte = std::str::from_utf8(suite).map_err(|_| Erreur::Refus("texte UTF-8 abîmé".to_owned()))?;
        return Ok(Decode::sur(texte.to_owned(), "UTF-8"));
    }
    for (marque, petit) in [(b"\xff\xfe", true), (b"\xfe\xff", false)] {
        if let Some(suite) = octets.strip_prefix(marque) {
            return Ok(Decode::sur(utf16(suite, petit)?, "UTF-16"));
        }
    }
    for (debut, petit) in [(b"0\0 \0", true), (b"\x000\0 ", false)] {
        if octets.starts_with(debut) {
            return Ok(Decode::avec(utf16(octets, petit)?, "UTF-16", "UTF-16 sans marque d'ordre des octets".to_owned()));
        }
    }
    let annonce = annonce(octets);
    // des accents mal codés ne forment pratiquement jamais de l'UTF-8 valide : la vérification prime sur l'annonce
    if let Ok(texte) = std::str::from_utf8(octets) {
        let mut lu = Decode::sur(texte.to_owned(), "UTF-8");
        if !matches!(annonce.as_str(), "UTF-8" | "UTF8" | "UNICODE" | "ASCII" | "") && !octets.is_ascii() {
            lu.avertissements.push(format!("encodage annoncé « {annonce} », contenu en UTF-8"));
        }
        return Ok(lu);
    }
    if annonce == "ANSEL" {
        let texte = decoder_ansel(octets);
        return Ok(match inconnus(&texte) {
            0 => Decode::sur(texte, "ANSEL"),
            n => Decode::avec(texte, "ANSEL", format!("{n} caractères ANSEL inconnus")),
        });
    }
    let mut lu = Decode::sur(octets.iter().map(|o| cp1252(*o)).collect(), "ANSI");
    if !matches!(annonce.as_str(), "ANSI" | "CP1252" | "WINDOWS-1252" | "ANSI_1252") {
        let dite = if annonce.is_empty() { "aucun" } else { &annonce };
        lu.avertissements.push(format!("encodage annoncé « {dite} », contenu lu en ANSI (Windows-1252)"));
    }
    match inconnus(&lu.texte) {
        0 => {}
        n => lu.avertissements.push(format!("{n} caractères illisibles")),
    }
    Ok(lu)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ansel_place_le_signe_apres_la_lettre() {
        assert_eq!(decoder_ansel(b"Ren\xe2e Lef\xe1evre \xa5\xb6 \xe8\xe3a"), "René Lefèvre Æœ a\u{308}\u{302}".nfc().collect::<String>());
    }

    #[test]
    fn le_contenu_prime_sur_l_annonce() {
        let lu = decoder("0 HEAD\n1 CHAR ANSI\n1 NOTE é".as_bytes()).unwrap();
        assert_eq!((lu.encodage, lu.avertissements.len()), ("UTF-8", 1));
        let lu = decoder(b"0 HEAD\n1 CHAR UTF-8\n1 NOTE \xe9\x80a\x81").unwrap();
        assert_eq!((lu.encodage, lu.avertissements.len()), ("ANSI", 2));
        assert!(lu.texte.ends_with("é€a\u{fffd}"));
    }

    #[test]
    fn utf16_avec_ou_sans_marque() {
        let nu: Vec<u8> = "0 HEAD é".encode_utf16().flat_map(u16::to_be_bytes).collect();
        assert_eq!(decoder(&nu).unwrap().texte, "0 HEAD é");
        assert_eq!(decoder(&[b"\xfe\xff".as_slice(), &nu].concat()).unwrap().texte, "0 HEAD é");
        assert!(decoder(&nu[..nu.len() - 1]).is_err());
    }

    /// Le même texte, écrit de chaque façon par un logiciel de généalogie.
    #[test]
    fn chaque_encodage_rend_le_meme_texte() {
        let texte = |annonce: &str| format!("0 HEAD\n1 CHAR {annonce}\n0 @I1@ INDI\n1 NAME Élise Noémie/GÜNTHER/\n0 TRLR\n");
        let latin = |annonce| texte(annonce).chars().map(|c| u8::try_from(u32::from(c)).unwrap()).collect::<Vec<u8>>();
        let ansel = |t: String| {
            let signe = |c| match c {
                'É' => vec![0xe2, b'E'],
                'é' => vec![0xe2, b'e'],
                'Ü' => vec![0xe8, b'U'],
                c => vec![c as u8],
            };
            t.chars().flat_map(signe).collect::<Vec<u8>>()
        };
        let utf16 = std::iter::once(0xfeff).chain(texte("UNICODE").encode_utf16()).flat_map(u16::to_le_bytes).collect();
        for (octets, encodage, avertissements) in [
            (texte("UTF-8").into_bytes(), "UTF-8", 0),
            (format!("\u{feff}{}", texte("UTF-8")).into_bytes(), "UTF-8", 0),
            (utf16, "UTF-16", 0),
            (latin("ANSI"), "ANSI", 0),
            (ansel(texte("ANSEL")), "ANSEL", 0),
            (latin("UTF-8"), "ANSI", 1),
            (texte("ANSI").into_bytes(), "UTF-8", 1),
        ] {
            let lu = decoder(&octets).unwrap();
            assert_eq!((lu.encodage, lu.avertissements.len()), (encodage, avertissements));
            assert!(lu.texte.contains("Élise Noémie/GÜNTHER/"), "{encodage}");
        }
    }
}
