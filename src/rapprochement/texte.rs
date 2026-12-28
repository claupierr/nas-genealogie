//! Neutralisation des accents, majuscules et ponctuation, pour comparer et chercher.

use unicode_normalization::UnicodeNormalization;
use unicode_normalization::char::canonical_combining_class;

/// Lettres et chiffres de toutes les écritures (catégories Unicode L et N).
fn est_lettre_ou_chiffre(c: char) -> bool {
    c.is_ascii_alphanumeric() || !c.is_ascii() && LETTRES.is_match(c.encode_utf8(&mut [0; 4]))
}

static LETTRES: std::sync::LazyLock<regex::Regex> = std::sync::LazyLock::new(|| regex::Regex::new(r"^[\p{L}\p{N}]$").expect("motif"));

fn separer_ligatures(texte: &str) -> String {
    let mut separe = String::with_capacity(texte.len());
    for c in texte.chars() {
        match c {
            'œ' => separe.push_str("oe"),
            'æ' => separe.push_str("ae"),
            'ß' => separe.push_str("ss"),
            'ø' => separe.push('o'),
            'ł' => separe.push('l'),
            'đ' => separe.push('d'),
            _ => separe.push(c),
        }
    }
    separe
}

/// « Lefèvre-d’Œuf » → « lefevre d oeuf ».
pub fn neutraliser(texte: &str) -> String {
    let mut neutre = String::with_capacity(texte.len());
    let mut coupe = false;
    let mut ajouter = |c: char| {
        if est_lettre_ou_chiffre(c) {
            if coupe && !neutre.is_empty() {
                neutre.push(' ');
            }
            coupe = false;
            neutre.push(c);
        } else {
            coupe = true;
        }
    };
    if texte.is_ascii() {
        texte.chars().for_each(|c| ajouter(c.to_ascii_lowercase()));
    } else {
        separer_ligatures(&texte.to_lowercase()).nfkd().filter(|c| canonical_combining_class(*c) == 0).for_each(ajouter);
    }
    neutre
}

#[cfg(test)]
mod tests {
    use super::neutraliser;

    #[test]
    fn accents_ligatures_et_ponctuation() {
        for (texte, attendu) in [
            ("Lefèvre-d’Œuf", "lefevre d oeuf"),
            ("GROẞ", "gross"),
            ("İstanbul", "istanbul"),
            ("ΟΔΟΣ", "οδος"),
            ("_a_b_", "a b"),
            ("x² ½ Ⅳ", "x2 1 2 iv"),
            ("a\u{301}\u{300}", "a"),
            (" ? ", ""),
            ("中文 क्षि", "中文 कष"),
        ] {
            assert_eq!(neutraliser(texte), attendu, "{texte}");
        }
    }
}
