//! Découpe des textes : blancs et chiffres de toutes les écritures. Les fichiers viennent de logiciels très divers.

/// Blancs d'Unicode, et les quatre séparateurs ASCII que Rust ne compte pas.
pub fn est_blanc(c: char) -> bool {
    c.is_whitespace() || ('\u{1c}'..='\u{1f}').contains(&c)
}

pub fn rogner(texte: &str) -> &str {
    texte.trim_matches(est_blanc)
}

pub fn mots(texte: &str) -> impl Iterator<Item = &str> {
    texte.split(est_blanc).filter(|m| !m.is_empty())
}

/// Un seul espace entre les mots, aucun aux bouts.
pub fn resserrer(texte: &str) -> String {
    joindre(mots(texte), " ")
}

pub fn joindre<'a>(morceaux: impl IntoIterator<Item = &'a str>, separateur: &str) -> String {
    let mut texte = String::new();
    for m in morceaux {
        if !texte.is_empty() {
            texte.push_str(separateur);
        }
        texte.push_str(m);
    }
    texte
}

/// Le zéro de chaque série de dix chiffres (catégorie Unicode Nd).
const ZEROS: [u32; 76] = [
    0x30, 0x660, 0x6F0, 0x7C0, 0x966, 0x9E6, 0xA66, 0xAE6, 0xB66, 0xBE6, 0xC66, 0xCE6, 0xD66, 0xDE6, 0xE50, 0xED0, 0xF20, 0x1040, 0x1090, 0x17E0,
    0x1810, 0x1946, 0x19D0, 0x1A80, 0x1A90, 0x1B50, 0x1BB0, 0x1C40, 0x1C50, 0xA620, 0xA8D0, 0xA900, 0xA9D0, 0xA9F0, 0xAA50, 0xABF0, 0xFF10, 0x104A0,
    0x10D30, 0x10D40, 0x11066, 0x110F0, 0x11136, 0x111D0, 0x112F0, 0x11450, 0x114D0, 0x11650, 0x116C0, 0x116D0, 0x116DA, 0x11730, 0x118E0, 0x11950,
    0x11BF0, 0x11C50, 0x11D50, 0x11DA0, 0x11F50, 0x16130, 0x16A60, 0x16AC0, 0x16B50, 0x16D70, 0x1CCF0, 0x1D7CE, 0x1D7D8, 0x1D7E2, 0x1D7EC, 0x1D7F6,
    0x1E140, 0x1E2F0, 0x1E4F0, 0x1E5F1, 0x1E950, 0x1FBF0,
];

fn chiffre(c: char) -> Option<i64> {
    let code = c as u32;
    let rang = ZEROS.partition_point(|z| *z <= code).checked_sub(1)?;
    (code - ZEROS[rang] < 10).then(|| i64::from(code - ZEROS[rang]))
}

/// Nombre écrit seulement avec des chiffres ; None sinon, ou s'il est démesuré.
pub fn entier(texte: &str) -> Option<i64> {
    if texte.is_empty() {
        return None;
    }
    texte.chars().try_fold(0i64, |n, c| n.checked_mul(10)?.checked_add(chiffre(c)?))
}

/// Première lettre en majuscule, le reste en minuscules.
pub fn capitaliser(texte: &str) -> String {
    let mut lettres = texte.chars();
    let Some(premiere) = lettres.next() else { return String::new() };
    let mut majuscules = premiere.to_uppercase();
    let tete: String = majuscules.next().into_iter().chain(majuscules.flat_map(char::to_lowercase)).collect();
    tete + &lettres.as_str().to_lowercase()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn les_chiffres_de_toutes_les_ecritures_se_lisent() {
        assert_eq!(entier("1850"), Some(1850));
        assert_eq!(entier("١٨٥٠"), Some(1850));
        assert_eq!(entier("𝟗𝟎"), Some(90));
        for faux in ["", "-1", "1a", " 1", "½", "²", "99999999999999999999"] {
            assert_eq!(entier(faux), None, "{faux}");
        }
    }

    #[test]
    fn les_separateurs_ascii_sont_des_blancs() {
        assert_eq!(resserrer("\u{1f}a \u{a0}b\u{85}c\u{1c}"), "a b c");
        assert_eq!(rogner("\u{1d} a b\t"), "a b");
    }

    #[test]
    fn une_branche_porte_une_seule_majuscule() {
        assert_eq!(capitaliser("ÉMILE"), "Émile");
        assert_eq!(capitaliser("ßx"), "Ssx");
        assert_eq!(capitaliser(""), "");
    }
}
