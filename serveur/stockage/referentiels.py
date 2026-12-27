"""Listes fournies avec l'application : villes du monde et pays (GeoNames, voir web/carte/ORIGINE.md), métiers par grand domaine. Aucune recherche hors du serveur."""

import json
from functools import lru_cache
from pathlib import Path

from rapprochement.texte import neutraliser

_DOSSIER = Path(__file__).resolve().parent.parent / "referentiels"


@lru_cache(maxsize=1)
def villes() -> list[tuple[str, str, float, float]]:
    """(nom, pays ISO, latitude, longitude) des villes de 5 000 habitants et plus, de la plus peuplée à la moins peuplée."""
    return [tuple(v) for v in json.loads((_DOSSIER / "villes.json").read_text(encoding="utf-8"))]


@lru_cache(maxsize=1)
def pays() -> dict[str, str]:
    """Code ISO → nom français."""
    return {iso: p["nom"] for iso, p in json.loads((_DOSSIER / "pays.json").read_text(encoding="utf-8"))["pays"].items()}


@lru_cache(maxsize=1)
def iso_de() -> dict[str, str]:
    """Nom français sans accents ni majuscules → code ISO."""
    return {neutraliser(nom): iso for iso, nom in pays().items()}


@lru_cache(maxsize=1)
def domaines() -> dict[str, list[str]]:
    """Grand domaine → métiers."""
    return json.loads((_DOSSIER / "domaines.json").read_text(encoding="utf-8"))
