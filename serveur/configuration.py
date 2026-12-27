"""Emplacements : variable d'environnement, sinon `.env` du projet, sinon valeur par défaut. Lus au démarrage."""

import os
from pathlib import Path

RACINE = Path(__file__).resolve().parent.parent
WEB = RACINE / "web"


def _lire_env(chemin: Path) -> dict[str, str]:
    valeurs: dict[str, str] = {}
    if not chemin.is_file():
        return valeurs
    for numero, ligne in enumerate(chemin.read_text(encoding="utf-8-sig").splitlines(), 1):
        ligne = ligne.strip()
        if not ligne or ligne.startswith("#"):
            continue
        cle, signe, valeur = ligne.partition("=")
        if not signe:
            raise ValueError(f"{chemin}, ligne {numero} : « CLE=valeur » attendu")
        valeurs[cle.strip()] = valeur.strip().strip("'\"")
    return valeurs


_ENV = _lire_env(RACINE / ".env")


def _chemin(cle: str, defaut: Path) -> Path:
    """Un chemin relatif part du dossier du projet, d'où que le serveur soit lancé."""
    return RACINE / os.environ.get(cle, _ENV.get(cle, str(defaut)))


SOURCE = _chemin("GENEALOGIE_SOURCE", RACINE / "gedcom")  # .ged : lecture seule, jamais d'écriture
DONNEES = _chemin("GENEALOGIE_DONNEES", RACINE / "data")

BASE = DONNEES / "arbre.sqlite"                    # reconstruite depuis les .ged
BASE_NOUVELLE = DONNEES / "arbre-nouvelle.sqlite"  # en construction, ou en attente de confirmation
BASE_PRECEDENTE = DONNEES / "arbre-precedente.sqlite"
CHOIX = DONNEES / "choix.sqlite"                   # fusions, valeurs retenues, réglages : ne se recalcule pas
SAUVEGARDES = DONNEES / "sauvegardes"
