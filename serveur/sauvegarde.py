"""Sauvegarde des choix et réglages, compressée ; les 5 dernières sont gardées. L'arbre n'y est pas : il se reconstruit depuis les .ged."""

import gzip
import shutil
import sqlite3
import tempfile
from datetime import date
from pathlib import Path

import configuration

GARDEES = 5


def sauvegarder() -> Path:
    if not configuration.CHOIX.exists():
        raise SystemExit("Aucun choix à sauvegarder")
    configuration.SAUVEGARDES.mkdir(parents=True, exist_ok=True)
    cible = configuration.SAUVEGARDES / f"choix-{date.today().isoformat()}.sqlite.gz"
    with tempfile.TemporaryDirectory(dir=configuration.SAUVEGARDES) as dossier:
        copie, compressee = Path(dossier, "choix.sqlite"), Path(dossier, "choix.gz")
        source, destination = sqlite3.connect(configuration.CHOIX), sqlite3.connect(copie)
        try:
            source.backup(destination)
            if destination.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
                raise SystemExit("Copie abîmée : sauvegarde abandonnée, les précédentes sont gardées")
        finally:
            source.close()
            destination.close()
        with copie.open("rb") as lue, gzip.open(compressee, "wb") as ecrite:
            shutil.copyfileobj(lue, ecrite)
        compressee.replace(cible)
    for ancienne in sorted(configuration.SAUVEGARDES.glob("choix-*.sqlite.gz"))[:-GARDEES]:
        ancienne.unlink()
    return cible


if __name__ == "__main__":
    print(f"Sauvegarde : {sauvegarder()}")
