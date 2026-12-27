"""Construction d'une base, dans un processus à part : l'application reste fluide pendant le calcul.

Lancé par `moteur` : le plan arrive en JSON sur l'entrée standard, l'avancement et le résultat sortent en JSON, une ligne par message.
"""

import json
import shutil
import sys
from pathlib import Path

if __package__ in (None, ""):
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from calculs import derivation  # noqa: E402
from gedcom.lecture import ErreurGedcom  # noqa: E402
from importation import comparaison, construction  # noqa: E402
from stockage import arbre, choix  # noqa: E402


def _dire(**message) -> None:
    print(json.dumps(message, ensure_ascii=False), flush=True)


def _avancer(etape: str, part: float | None = None) -> None:
    _dire(etape=etape, part=part)


def construire(plan: dict) -> dict:
    """Base neuve depuis les .ged du plan, comparée à la base en service."""
    connexion = arbre.creer(Path(plan["nouvelle"]))
    for f in plan["fichiers"]:
        _avancer(f"Lecture de {f['nom']}", 0)
        try:
            construction.importer(connexion, f["id"], f["nom"], Path(f["chemin"]).read_bytes(), _avancer)
        except ErreurGedcom as erreur:
            raise ErreurGedcom(f"{f['nom']} : {erreur}") from erreur
    construction.indexer(connexion)
    connexion.commit()
    choisis = choix.ouvrir(Path(plan["choix"]))
    derivation.deriver(connexion, choisis, _avancer)
    arbre.ecrire_meta(connexion, "date", plan["date"])
    connexion.commit()
    _avancer("Contrôle")
    if connexion.execute("PRAGMA quick_check").fetchone()[0] != "ok":
        raise ErreurGedcom("la base construite est abîmée (disque plein ou défaillant ?)")
    bilan = []
    if Path(plan["actuelle"]).exists():
        ancienne = arbre.ouvrir(Path(plan["actuelle"]))
        bilan = comparaison.comparer(ancienne, connexion)
        ancienne.close()
    douteux = connexion.execute("SELECT COUNT(*) FROM resolutions WHERE etat = 'douteuse'").fetchone()[0]
    connexion.close()
    return {"bilan": bilan, "orphelins": douteux}


def rederiver(plan: dict) -> dict:
    """Mêmes fichiers, nouveaux choix : copie de la base en service, dont seule la partie dérivée est refaite."""
    shutil.copyfile(plan["actuelle"], plan["nouvelle"])
    connexion = arbre.ouvrir(Path(plan["nouvelle"]), ecriture=True)
    connexion.row_factory = None
    connexion.executescript("PRAGMA journal_mode = OFF; PRAGMA synchronous = OFF; PRAGMA cache_size = -64000;")
    derivation.deriver(connexion, choix.ouvrir(Path(plan["choix"])), _avancer)
    connexion.close()
    return {}


if __name__ == "__main__":
    sys.stdin.reconfigure(encoding="utf-8")  # comme `moteur` : Windows prendrait sinon son propre encodage
    sys.stdout.reconfigure(encoding="utf-8")
    demande = json.load(sys.stdin)
    try:
        _dire(resultat={"construire": construire, "rederiver": rederiver}[demande["action"]](demande))
    except (ErreurGedcom, OSError) as erreur:
        _dire(erreur=str(erreur))
        sys.exit(1)
