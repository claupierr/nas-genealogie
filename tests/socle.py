"""Outils communs des tests : dossiers jetables en mémoire, supprimés en fin de suite.

/dev/shm est un tmpfs : une base SQLite y valide ses écritures sans attendre le disque (ici, /tmp est sur
le disque système : ≈ 19 ms par validation, soit 0,8 s pour la suite). Repli sur le dossier temporaire
habituel si /dev/shm manque.
"""
import atexit
import os
import shutil
import sys
import tempfile
import time
from pathlib import Path

_MEMOIRE = Path("/dev/shm")


def dossier_jetable(prefixe: str) -> Path:
    """Dossier vide, propre au test, retiré à la fin du processus de test."""
    dossier = Path(tempfile.mkdtemp(prefix=prefixe, dir=_MEMOIRE if _MEMOIRE.is_dir() else None))
    atexit.register(shutil.rmtree, dossier, True)
    return dossier


def preparer(prefixe: str = "genealogie-test-") -> tuple[Path, Path]:
    """(dossier source, dossier des données) jetables, à donner au serveur essayé."""
    racine = dossier_jetable(prefixe)
    source = racine / "source"
    source.mkdir()
    return source, racine / "donnees"


def insister(action) -> None:
    """Remplacer ou effacer une base : Windows le refuse tant qu'une lecture dure, l'application réessaie de même (`stockage/bascule.rs`)."""
    limite = time.monotonic() + 30
    while True:
        try:
            return action()
        except PermissionError:
            if os.name != "nt" or time.monotonic() > limite:
                raise
            time.sleep(0.02)


sys.dont_write_bytecode = True
