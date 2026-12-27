"""Dossier source des .ged, ouvert en lecture seule : liste et empreintes des fichiers."""

import unicodedata
from pathlib import Path

from .construction import empreinte_fichier

_connues: dict[Path, tuple[tuple[int, int], str]] = {}  # chemin → ((taille, date), empreinte) : relu seulement si l'un des deux change


def lister(dossier: Path) -> dict[str, Path]:
    """Nom → chemin des .ged. OSError si le dossier est inaccessible (à ne pas confondre avec un dossier vide)."""
    return {unicodedata.normalize("NFC", c.name): c for c in sorted(dossier.iterdir()) if c.suffix.lower() == ".ged" and c.is_file()}


def empreinte(chemin: Path) -> str:
    """D'après le contenu : une simple copie du même export ne compte pas comme un changement."""
    infos = chemin.stat()
    marque = (infos.st_size, infos.st_mtime_ns)
    if _connues.get(chemin, (None,))[0] != marque:
        _connues[chemin] = (marque, empreinte_fichier(chemin.read_bytes()))
    return _connues[chemin][1]
