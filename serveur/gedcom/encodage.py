"""Décodage d'un GEDCOM d'après son en-tête, vérifié sur les accents (UTF-8, UTF-16, ANSI, ANSEL)."""

import codecs
import re
import unicodedata

# ANSEL (ANSI Z39.47) : caractères isolés, puis signes diacritiques, écrits AVANT la lettre qu'ils modifient.
_ANSEL_LETTRES = {
    0xA1: "Ł", 0xA2: "Ø", 0xA3: "Đ", 0xA4: "Þ", 0xA5: "Æ", 0xA6: "Œ", 0xA7: "ʹ", 0xA8: "·", 0xA9: "♭", 0xAA: "®", 0xAB: "±",
    0xAC: "Ơ", 0xAD: "Ư", 0xAE: "ʼ", 0xB0: "ʻ", 0xB1: "ł", 0xB2: "ø", 0xB3: "đ", 0xB4: "þ", 0xB5: "æ", 0xB6: "œ", 0xB7: "ʺ",
    0xB8: "ı", 0xB9: "£", 0xBA: "ð", 0xBC: "ơ", 0xBD: "ư", 0xC0: "°", 0xC1: "ℓ", 0xC2: "℗", 0xC3: "©", 0xC4: "♯", 0xC5: "¿",
    0xC6: "¡", 0xCF: "ß"}
_ANSEL_SIGNES = {
    0xE0: "\u0309", 0xE1: "\u0300", 0xE2: "\u0301", 0xE3: "\u0302", 0xE4: "\u0303", 0xE5: "\u0304", 0xE6: "\u0306", 0xE7: "\u0307",
    0xE8: "\u0308", 0xE9: "\u030c", 0xEA: "\u030a", 0xEB: "\ufe20", 0xEC: "\ufe21", 0xED: "\u0315", 0xEE: "\u030b", 0xEF: "\u0310",
    0xF0: "\u0327", 0xF1: "\u0328", 0xF2: "\u0323", 0xF3: "\u0324", 0xF4: "\u0325", 0xF5: "\u0333", 0xF6: "\u0332", 0xF7: "\u0326",
    0xF8: "\u031c", 0xF9: "\u032e", 0xFA: "\ufe22", 0xFB: "\ufe23", 0xFE: "\u0313"}


def _decoder_ansel(octets: bytes) -> str:
    sortie, signes = [], []
    for octet in octets:
        if octet in _ANSEL_SIGNES:
            signes.append(_ANSEL_SIGNES[octet])
            continue
        sortie.append(chr(octet) if octet < 0x80 else _ANSEL_LETTRES.get(octet, "\ufffd"))
        if signes:
            sortie.extend(signes)
            signes.clear()
    return unicodedata.normalize("NFC", "".join(sortie))


def decoder(octets: bytes) -> tuple[str, str, list[str]]:
    """(texte, encodage retenu, avertissements)."""
    if octets.startswith(codecs.BOM_UTF8):
        return octets[3:].decode("utf-8"), "UTF-8", []
    if octets.startswith((codecs.BOM_UTF16_LE, codecs.BOM_UTF16_BE)):
        return octets.decode("utf-16"), "UTF-16", []
    if octets[:4] in (b"0\x00 \x00", b"\x000\x00 "):
        return octets.decode("utf-16-le" if octets[1] == 0 else "utf-16-be"), "UTF-16", ["UTF-16 sans marque d'ordre des octets"]
    trouve = re.search(rb"^\s*1 CHAR ([^\r\n]+)", octets[:20000], re.M)
    annonce = trouve.group(1).decode("latin-1").strip().upper() if trouve else ""
    try:
        texte = octets.decode("utf-8")
    except UnicodeDecodeError:
        texte = None
    if texte is not None:  # des accents mal codés ne forment pratiquement jamais de l'UTF-8 valide : la vérification prime sur l'annonce
        ecart = annonce not in ("UTF-8", "UTF8", "UNICODE", "ASCII", "") and not octets.isascii()
        return texte, "UTF-8", [f"encodage annoncé « {annonce} », contenu en UTF-8"] if ecart else []
    if annonce == "ANSEL":
        texte = _decoder_ansel(octets)
        return texte, "ANSEL", [f"{texte.count(chr(0xfffd))} caractères ANSEL inconnus"] if "\ufffd" in texte else []
    texte = octets.decode("cp1252", errors="replace")
    avertis = [] if annonce in ("ANSI", "CP1252", "WINDOWS-1252", "ANSI_1252") else \
        [f"encodage annoncé « {annonce or 'aucun'} », contenu lu en ANSI (Windows-1252)"]
    if "\ufffd" in texte:
        avertis.append(f"{texte.count(chr(0xfffd))} caractères illisibles")
    return texte, "ANSI", avertis
