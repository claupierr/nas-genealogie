"""Mise en service d'un fichier de base : effacer, remplacer, doubler, même quand une page est en train de le lire.

Linux remplace sans gêne un fichier ouvert. Windows le refuse tant qu'une lecture dure : on réessaie jusqu'à ce qu'elle finisse.
"""

import os
import shutil
import time
from pathlib import Path

DELAI = 60 if os.name == "nt" else 0  # secondes ; ailleurs, un refus est un vrai problème de droits : inutile d'attendre
PAUSE = 0.02  # courte : saisir l'instant où aucune page ne lit


def _insister(action) -> None:
    limite = time.monotonic() + DELAI
    while True:
        try:
            action()
            return
        except PermissionError:
            if time.monotonic() >= limite:
                raise
            time.sleep(PAUSE)


def effacer(chemin: Path) -> None:
    _insister(lambda: chemin.unlink(missing_ok=True))


def remplacer(nouvelle: Path, cible: Path) -> None:
    """`nouvelle` prend la place de `cible` d'un coup : elle ne manque à aucun moment."""
    _insister(lambda: nouvelle.replace(cible))


def doubler(source: Path, copie: Path) -> None:
    """Second nom pour `source`, immédiat ; vraie copie sur un disque sans lien physique (clé USB)."""
    effacer(copie)
    try:
        copie.hardlink_to(source)
    except OSError:
        shutil.copyfile(source, copie)
