"""Dates GEDCOM : bornes grégoriennes (AAAA-MM-JJ), précision et texte français. Calendriers grégorien, julien et républicain.

Le texte d'origine est gardé par l'appelant. Une date illisible donne la précision « texte », sans bornes : affichable, jamais calculée.
"""

import re
from datetime import date
from functools import lru_cache
from typing import NamedTuple


class Bornes(NamedTuple):
    debut: str | None
    fin: str | None
    precision: str  # jour, mois, annee, approximative, intervalle, avant, apres, texte


ILLISIBLE = Bornes(None, None, "texte")
CONNUES = ("jour", "mois", "annee", "approximative", "intervalle")  # précisions qui situent la date, et ne font pas que la borner
SIGNES = {"approximative": "v", "intervalle": "v", "avant": "av", "apres": "ap"}  # devant l'année affichée ; sinon elle est sûre
MARGE_ANNEE, MARGE_FINE = 5 * 365, 365  # « vers 1730 » : 5 ans de part et d'autre ; « vers mars 1730 » : un an

_MOIS = ("JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC")
_REPUBLICAINS = ("VEND", "BRUM", "FRIM", "NIVO", "PLUV", "VENT", "GERM", "FLOR", "PRAI", "MESS", "THER", "FRUC", "COMP")
_MOIS_FR = ("janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre")
_REPUBLICAINS_FR = ("vendémiaire", "brumaire", "frimaire", "nivôse", "pluviôse", "ventôse", "germinal", "floréal", "prairial", "messidor",
                    "thermidor", "fructidor", "jour complémentaire")
_ROMAINS = ("I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII", "XIII", "XIV")
_CALENDRIER = re.compile(r"(?:@#D([A-Z ]+)@|\b(GREGORIAN|JULIAN|FRENCH_R|HEBREW))\s*")
_SIMPLE = re.compile(r"(?:(\d{1,2}) )?(?:([A-Z]{3,4}) )?(\d{1,4})(?:/(\d{2}))?$")


# --- Calendriers : jour ordinal de `datetime.date` (1 = 1er janvier de l'an 1) ---------------------

def _ordinal_julien(annee: int, mois: int, jour: int) -> int:
    a = (14 - mois) // 12
    y, m = annee + 4800 - a, mois + 12 * a - 3
    return jour + (153 * m + 2) // 5 + 365 * y + y // 4 - 32083 - 1721425


def _ordinal_republicain(annee: int, mois: int, jour: int) -> int:
    """An I, 1er vendémiaire : 22 septembre 1792 ; les ans III, VII et XI ont un sixième jour complémentaire."""
    return date(1792, 9, 21).toordinal() + 365 * (annee - 1) + annee // 4 + 30 * (mois - 1) + jour


def _etendue(calendrier: str, annee: int, mois: int | None, jour: int | None) -> tuple[int, int]:
    """Premier et dernier jour ordinal d'un jour, d'un mois ou d'une année ; ValueError si la date n'existe pas."""
    if calendrier == "FRENCH R":
        if not 1 <= annee <= 14:
            raise ValueError("an républicain hors de I à XIV")
        jours_comp = 6 if annee % 4 == 3 else 5
        if jour:
            if jour > (jours_comp if mois == 13 else 30):
                raise ValueError("jour républicain impossible")
            return (_ordinal_republicain(annee, mois, jour),) * 2
        fin = (mois, jours_comp if mois == 13 else 30) if mois else (13, jours_comp)
        return _ordinal_republicain(annee, mois or 1, 1), _ordinal_republicain(annee, *fin)
    if annee < 1:
        raise ValueError("année nulle")
    ordinal = _ordinal_julien if calendrier == "JULIAN" else lambda a, m, j: date(a, m, j).toordinal()
    suivant = (lambda a, m: (a + m // 12, m % 12 + 1))
    if jour:
        debut = ordinal(annee, mois, jour)
        if calendrier == "JULIAN" and not 1 <= jour <= ordinal(*suivant(annee, mois), 1) - ordinal(annee, mois, 1):
            raise ValueError("jour julien impossible")
        return debut, debut
    return ordinal(annee, mois or 1, 1), ordinal(*suivant(annee, mois or 12), 1) - 1


def _lire_simple(texte: str, calendrier: str) -> tuple[str, int, int | None, int | None]:
    """(calendrier, année, mois, jour) d'une date sans qualificatif."""
    prefixe = _CALENDRIER.match(texte)
    if prefixe:
        calendrier = (prefixe.group(1) or prefixe.group(2).replace("_", " ")).strip()
        texte = texte[prefixe.end():]
    morceaux = _SIMPLE.match(texte.strip())
    if not morceaux or calendrier not in ("GREGORIAN", "JULIAN", "FRENCH R"):
        raise ValueError("forme de date inconnue")
    jour, nom_mois, annee, double = morceaux.groups()
    noms = _REPUBLICAINS if calendrier == "FRENCH R" else _MOIS
    if (nom_mois and nom_mois not in noms) or (jour and not nom_mois) or jour in ("0", "00"):
        raise ValueError("mois inconnu")
    annee = int(annee)
    if double:  # 1699/00 : année ancien style (Pâques) puis nouveau style, retenue
        annee += 1
        if annee % 100 != int(double):
            raise ValueError("année double incohérente")
    return calendrier, annee, noms.index(nom_mois) + 1 if nom_mois else None, int(jour) if jour else None


def _calendrier_de(texte: str) -> str:
    prefixe = _CALENDRIER.match(texte)
    return (prefixe.group(1) or prefixe.group(2).replace("_", " ")).strip() if prefixe else "GREGORIAN"


def _decouper(texte: str) -> tuple[str, list[str]]:
    """(qualificatif, dates) : BET a AND b et FROM a TO b donnent deux dates, le calendrier de la première valant pour la seconde."""
    for debut, milieu in (("BET ", " AND "), ("FROM ", " TO ")):
        if texte.startswith(debut) and milieu in texte:
            return debut.strip(), texte[len(debut):].split(milieu, 1)
    for mot in ("ABT", "CAL", "EST", "BEF", "AFT", "FROM", "TO", "INT"):
        if texte.startswith(mot + " "):
            return mot, [texte[len(mot) + 1:].split("(")[0].strip()]
    return "", [texte]


def _iso(ordinal: int) -> str:
    return date.fromordinal(max(1, ordinal)).isoformat()


@lru_cache(maxsize=50_000)
def interpreter(texte: str) -> Bornes:
    texte = " ".join(texte.upper().split())
    mot, dates = _decouper(texte)
    try:
        lues, calendrier = [], "GREGORIAN"
        for d in dates:
            lue = _lire_simple(d, calendrier)
            calendrier = lue[0]
            lues.append(lue)
        debut, fin = _etendue(*lues[0])
        if len(lues) == 2:
            fin = _etendue(*lues[1])[1]
            return Bornes(_iso(debut), _iso(fin), "intervalle") if fin >= debut else ILLISIBLE
    except ValueError:
        return ILLISIBLE
    precision = "jour" if lues[0][3] else "mois" if lues[0][2] else "annee"
    if mot in ("ABT", "CAL", "EST"):
        marge = MARGE_ANNEE if precision == "annee" else MARGE_FINE
        return Bornes(_iso(debut - marge), _iso(fin + marge), "approximative")
    if mot in ("BEF", "TO"):
        return Bornes(None, _iso(debut - 1 if mot == "BEF" else fin), "avant")
    if mot in ("AFT", "FROM"):
        return Bornes(_iso(fin + 1 if mot == "AFT" else debut), None, "apres")
    return Bornes(_iso(debut), _iso(fin), precision)


def annee(bornes: Bornes) -> int | None:
    """Année qui représente la date : milieu de l'intervalle, ou la borne seule pour « avant » et « après »."""
    if bornes.precision == "texte":
        return None
    if bornes.precision == "avant":
        return date.fromordinal(date.fromisoformat(bornes.fin).toordinal() + 1).year
    if bornes.precision == "apres":
        return date.fromordinal(max(1, date.fromisoformat(bornes.debut).toordinal() - 1)).year
    return (int(bornes.debut[:4]) + int(bornes.fin[:4])) // 2


# --- Texte français --------------------------------------------------------------------------------

def _dire_simple(calendrier: str, annee_: int, mois: int | None, jour: int | None) -> str:
    noms = _REPUBLICAINS_FR if calendrier == "FRENCH R" else _MOIS_FR
    jour_dit = "" if not jour else ("1er" if jour == 1 else str(jour)) + " "
    dit = f"{jour_dit}{noms[mois - 1] + ' ' if mois else ''}{'an ' + _ROMAINS[annee_ - 1] if calendrier == 'FRENCH R' else annee_}"
    if calendrier == "JULIAN":
        return dit + " (calendrier julien)"
    if calendrier == "FRENCH R":
        debut, fin = (date.fromordinal(o) for o in _etendue(calendrier, annee_, mois, jour))
        if jour:
            return f"{dit} ({_dire_simple('GREGORIAN', debut.year, debut.month, debut.day)})"
        if mois:
            return f"{dit} ({_MOIS_FR[debut.month - 1]} {debut.year})"
        return f"{dit} ({debut.year}-{fin.year})"
    return dit


def en_francais(texte: str) -> str:
    """« BEF NOV 1678 » → « avant novembre 1678 » ; le texte d'origine si la date est illisible."""
    if interpreter(texte) is ILLISIBLE:
        return texte.strip("() ")
    mot, dates = _decouper(" ".join(texte.upper().split()))
    calendrier = _calendrier_de(dates[0])
    dites = [_dire_simple(*_lire_simple(d, calendrier)) for d in dates]
    if mot == "BET":
        return f"entre {dites[0]} et {dites[1]}"
    if mot == "FROM" and len(dites) == 2:
        return f"de {dites[0]} à {dites[1]}"
    prefixe = {"ABT": "vers ", "CAL": "vers ", "EST": "vers ", "BEF": "avant ", "AFT": "après ", "FROM": "depuis ", "TO": "jusqu'à "}
    return prefixe.get(mot, "") + dites[0]
