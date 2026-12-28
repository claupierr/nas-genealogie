//! JSON des bases, écrit comme le fait la version 1 : un choix enregistré par l'une se relit et se compare dans l'autre.

use std::io;

use serde::Serialize;
use serde_json::Serializer;
use serde_json::ser::Formatter;

use crate::erreur::Resultat;

/// « {"a": 1, "b": [2, 3]} » : une espace après chaque signe.
struct Espace {
    /// Lettres hors ASCII en \uXXXX.
    ascii: bool,
}

impl Formatter for Espace {
    fn begin_array_value<W: ?Sized + io::Write>(&mut self, sortie: &mut W, premier: bool) -> io::Result<()> {
        if premier { Ok(()) } else { sortie.write_all(b", ") }
    }

    fn begin_object_key<W: ?Sized + io::Write>(&mut self, sortie: &mut W, premier: bool) -> io::Result<()> {
        if premier { Ok(()) } else { sortie.write_all(b", ") }
    }

    fn begin_object_value<W: ?Sized + io::Write>(&mut self, sortie: &mut W) -> io::Result<()> {
        sortie.write_all(b": ")
    }

    fn write_string_fragment<W: ?Sized + io::Write>(&mut self, sortie: &mut W, texte: &str) -> io::Result<()> {
        if !self.ascii || texte.is_ascii() {
            return sortie.write_all(texte.as_bytes());
        }
        for c in texte.chars() {
            if c.is_ascii() {
                sortie.write_all(&[c as u8])?;
            } else {
                for mot in c.encode_utf16(&mut [0; 2]) {
                    write!(sortie, "\\u{mot:04x}")?;
                }
            }
        }
        Ok(())
    }
}

fn formater(valeur: &impl Serialize, ascii: bool) -> Resultat<String> {
    let mut sortie = Vec::new();
    valeur.serialize(&mut Serializer::with_formatter(&mut sortie, Espace { ascii }))?;
    String::from_utf8(sortie).map_err(|e| crate::erreur::Erreur::Panne(e.to_string()))
}

pub fn ecrire(valeur: &impl Serialize) -> Resultat<String> {
    formater(valeur, false)
}

/// Pour les réglages, que la version 1 écrit sans accents.
pub fn ecrire_ascii(valeur: &impl Serialize) -> Resultat<String> {
    formater(valeur, true)
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    #[test]
    fn comme_la_version_1() {
        let v = json!({"a": [1, null, true], "é😀": {"b\n": "\"\u{1}"}, "x": [], "n": -12.5, "f": 3.0});
        assert_eq!(ecrire(&v).unwrap(), "{\"a\": [1, null, true], \"é😀\": {\"b\\n\": \"\\\"\\u0001\"}, \"x\": [], \"n\": -12.5, \"f\": 3.0}");
        assert_eq!(ecrire_ascii(&json!("é😀/")).unwrap(), "\"\\u00e9\\ud83d\\ude00/\"");
    }
}
