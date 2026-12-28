"""Essai du ZIP Windows comme le ferait un débutant : décompresser, lancer, importer. Usage : python tests/essai_zip.py <Genealogie-Windows.zip>.

Sous Windows, lance le vrai .bat. Ailleurs, seulement le programme, s'il est fait pour ce système.
"""

import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request
import zipfile
from pathlib import Path

WINDOWS = os.name == "nt"
ADRESSE = "http://127.0.0.1:8103"


def demander(chemin: str, methode: str = "GET", corps=None):
    requete = urllib.request.Request(ADRESSE + chemin, method=methode, data=None if corps is None else json.dumps(corps).encode(),
                                     headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(requete, timeout=90) as reponse:
        return json.load(reponse)


def attendre(condition, quoi: str, delai: int = 90):
    limite = time.monotonic() + delai
    while not (resultat := condition()):
        if time.monotonic() > limite:
            raise SystemExit(f"ÉCHEC : {quoi}, rien après {delai} s")
        time.sleep(0.2)
    return resultat


def en_ligne() -> bool:
    try:
        with urllib.request.urlopen(f"{ADRESSE}/sante", timeout=2) as reponse:
            return reponse.read() == b"ok"
    except OSError:
        return False


def verifier(condition, quoi: str) -> None:
    if not condition:
        raise SystemExit(f"ÉCHEC : {quoi}")
    print(f"ok : {quoi}", flush=True)


def commande(dossier: Path) -> list[str]:
    return [*(["cmd", "/c", str(dossier / "Lancer Genealogie.bat")] if WINDOWS else [str(dossier / "bin" / "genealogie"), "lancer"]), "--sans-navigateur"]


def lancer(dossier: Path) -> subprocess.Popen:
    processus = subprocess.Popen(commande(dossier), cwd=tempfile.gettempdir(), stdin=subprocess.DEVNULL)
    try:
        attendre(lambda: en_ligne() or processus.poll() is not None, "démarrage", 45)
    except SystemExit:
        arreter(processus)
        raise
    verifier(processus.poll() is None, "l'application démarre")
    return processus


def arreter(processus: subprocess.Popen) -> None:
    if WINDOWS:
        subprocess.run(["taskkill", "/T", "/F", "/PID", str(processus.pid)], check=True, capture_output=True)  # le .bat et son programme
    else:
        processus.terminate()
    processus.wait(30)
    attendre(lambda: not en_ligne(), "arrêt")


def rafraichir(decisions=None) -> dict:
    reponse = demander("/api/donnees/rafraichir", "POST", decisions)
    verifier(reponse["resultat"] == "lance", f"rafraîchissement lancé ({reponse['resultat']})")
    tache = attendre(lambda: (t := demander("/api/etat")["tache"])["phase"] != "construction" and t, "fin du rafraîchissement")
    verifier(tache["phase"] == "repos", f"rafraîchissement terminé {tache.get('erreur', '')}")
    return demander("/api/donnees")


def essayer(dossier: Path) -> None:
    verifier(not (dossier / ".env").exists() and not (dossier / "data").exists(), "le ZIP ne contient ni réglages ni données")
    verifier([f.name for f in (dossier / "gedcom").iterdir()] == ["LISEZ-MOI.md"], "le dossier gedcom est livré vide")
    processus = lancer(dossier)
    try:
        verifier("GENEALOGIE_SOURCE=gedcom" in (dossier / ".env").read_text(encoding="utf-8"), "réglages créés")
        with urllib.request.urlopen(f"{ADRESSE}/js/index.js") as reponse:
            verifier(reponse.headers.get_content_type() == "text/javascript", "scripts servis avec le bon type")
        try:
            urllib.request.urlopen(urllib.request.Request(f"{ADRESSE}/api/etat", headers={"Host": "piege.example:8103"}), timeout=5).close()
            raise SystemExit("ÉCHEC : nom d'un site piégé accepté")
        except urllib.error.HTTPError as erreur:
            verifier(erreur.code == 403, "nom d'un site piégé refusé")
        for exemple in (dossier / "exemples").glob("*.ged"):
            shutil.copy(exemple, dossier / "gedcom" / exemple.name.replace("exemple", "été"))
        premier = rafraichir()
        verifier(premier["personnes"] > 20 and {f["nom"] for f in premier["fichiers"]} == {"MOREL_été.ged", "VASSEUR_été.ged"}, "exemples importés, accents gardés")

        # des pages lisent la base pendant qu'une autre prend sa place
        fini, refus = threading.Event(), []

        def lire():
            while not fini.is_set():
                try:
                    demander("/api/donnees")
                except (OSError, ValueError) as erreur:
                    refus.append(repr(erreur))
                time.sleep(0.05)

        lecteurs = [threading.Thread(target=lire, daemon=True) for _ in range(4)]
        for lecteur in lecteurs:
            lecteur.start()
        morel = dossier / "gedcom" / "MOREL_été.ged"
        morel.write_text(morel.read_text(encoding="utf-8").replace("0 TRLR", "0 @I999@ INDI\n1 NAME Zoé/MOREL/\n1 SEX F\n0 TRLR"), encoding="utf-8")
        verifier(rafraichir()["personnes"] == premier["personnes"] + 1, "base remplacée pendant des lectures")
        demander("/api/donnees/revenir", "POST")
        verifier(demander("/api/donnees")["personnes"] == premier["personnes"], "retour à la base précédente")
        fini.set()
        for lecteur in lecteurs:
            lecteur.join(30)
        verifier(not refus, f"aucune lecture refusée {refus[:3]}")

        second = subprocess.run(commande(dossier), stdin=subprocess.DEVNULL, timeout=60)
        verifier(second.returncode == 0, "un second lancement rejoint le premier")
    finally:
        arreter(processus)
    processus = lancer(dossier)
    try:
        verifier(demander("/api/donnees")["personnes"] == premier["personnes"], "données retrouvées au lancement suivant")
        verifier(any((dossier / "data" / "sauvegardes").glob("choix-*.gz")), "choix sauvegardés")
    finally:
        arreter(processus)


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit(__doc__)
    if en_ligne():
        raise SystemExit("Une application occupe déjà le port 8103 : l'essai la prendrait pour la sienne")
    with tempfile.TemporaryDirectory(prefix="Essai été ", ignore_cleanup_errors=True) as provisoire:
        zipfile.ZipFile(sys.argv[1]).extractall(provisoire)
        if not WINDOWS:
            (Path(provisoire) / "Genealogie" / "bin" / "genealogie").chmod(0o755)  # un ZIP extrait par Python perd ce droit
        essayer(Path(provisoire) / "Genealogie")
    print("ZIP : tout est bon")
