"""Neutralisation des accents, majuscules et ponctuation, pour comparer et chercher."""

import re
import unicodedata
from functools import lru_cache

_LIGATURES = str.maketrans({"œ": "oe", "æ": "ae", "ß": "ss", "ø": "o", "ł": "l", "đ": "d"})


@lru_cache(maxsize=100_000)
def neutraliser(texte: str) -> str:
    sans_accent = "".join(c for c in unicodedata.normalize("NFKD", texte.lower().translate(_LIGATURES)) if not unicodedata.combining(c))
    return " ".join(re.findall(r"[^\W_]+", sans_accent))
