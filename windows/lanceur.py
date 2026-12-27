"""Généalogie sur un PC Windows, sans rien installer : prépare les réglages, lance le serveur pour ce seul PC, ouvre le navigateur.

Lancé par les fichiers .bat du ZIP avec le Python livré à côté. Options : --reglages (ouvre `.env`), --sans-navigateur (essais).
"""

import os
import socket
import sqlite3
import subprocess
import sys
import threading
import time
import traceback
import urllib.request
import webbrowser
from pathlib import Path

RACINE = Path(__file__).resolve().parent.parent
ADRESSE = "127.0.0.1"  # ce PC seulement : l'application n'a pas de mot de passe
PORTS = range(8103, 8113)
REGLAGES = r"""# Réglages de Généalogie. Après un changement : enregistrer, fermer la fenêtre noire, relancer l'application.

# Dossier de vos fichiers .ged. « gedcom » est celui livré avec l'application.
# Pour un autre dossier, remplacer la ligne ci-dessous, par exemple :
# GENEALOGIE_SOURCE=C:\Users\Camille\Documents\Genealogie
GENEALOGIE_SOURCE=gedcom
"""


def creer_reglages(racine: Path) -> Path:
    """`.env` du premier lancement ; ensuite, il appartient à l'utilisateur et n'est plus touché."""
    chemin = racine / ".env"
    if not chemin.exists():
        chemin.write_text(REGLAGES, encoding="utf-8", newline="\r\n")
    return chemin


def repond(port: int) -> bool:
    """Vrai si Généalogie, et non un autre logiciel, tient déjà ce port."""
    try:
        with urllib.request.urlopen(f"http://{ADRESSE}:{port}/", timeout=2) as reponse:
            return "<title>Généalogie</title>" in reponse.read(4096).decode("utf-8", "replace")
    except (OSError, ValueError):
        return False
    except Exception as erreur:  # réponse qui n'est pas du HTTP : un autre logiciel
        print(f"Port {port} pris par un autre logiciel ({type(erreur).__name__})")
        return False


def reserver() -> tuple[int, socket.socket | None]:
    """(port, prise réservée), ou (port, None) si l'application tourne déjà."""
    for port in PORTS:
        with socket.socket() as essai:
            essai.settimeout(1)
            occupe = essai.connect_ex((ADRESSE, port)) == 0
        if occupe:
            if repond(port):
                return port, None
            continue
        prise = socket.socket()
        if os.name != "nt":  # relance aussitôt après l'arrêt : même port. Sous Windows, inutile, et l'option y partagerait un port déjà pris
            prise.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        try:
            prise.bind((ADRESSE, port))
            return port, prise
        except OSError:  # port réservé par Windows : le suivant
            prise.close()
    raise RuntimeError(f"Aucun port libre entre {PORTS[0]} et {PORTS[-1]} : redémarrer le PC, puis réessayer.")


def sauvegarder_choix() -> None:
    import configuration
    import sauvegarde
    if not configuration.CHOIX.exists():
        return
    try:
        sauvegarde.sauvegarder()
    except (SystemExit, OSError, sqlite3.Error) as erreur:
        print(f"Attention : copie de sécurité de vos choix impossible ({erreur}).")


def montrer_dossier(source: Path) -> None:
    """Dossier vide : l'ouvrir dans l'Explorateur, c'est là que vont les fichiers."""
    from importation import dossier
    try:
        vide = not dossier.lister(source)
    except OSError as erreur:
        print(f"Attention : dossier des fichiers .ged illisible ({erreur.strerror}) : {source}\nLe corriger avec « Changer de dossier.bat ».")
        return
    if vide:
        print(f"Aucun fichier .ged pour l'instant. Les copier dans : {source}")
        if os.name == "nt":
            os.startfile(source)


def ouvrir_navigateur(serveur, adresse: str) -> None:
    while not serveur.started:
        if serveur.should_exit:
            return
        time.sleep(0.1)
    webbrowser.open(adresse)


def lancer(navigateur: bool) -> None:
    creer_reglages(RACINE)
    port, prise = reserver()
    adresse = f"http://{ADRESSE}:{port}"
    if prise is None:
        print(f"Généalogie est déjà lancée : {adresse}")
        if navigateur:
            webbrowser.open(adresse)
        return
    print("Démarrage de Généalogie…")
    import configuration
    import uvicorn
    from principal import app
    sauvegarder_choix()
    serveur = uvicorn.Server(uvicorn.Config(app, log_level="warning", access_log=False, server_header=False))
    if navigateur:
        montrer_dossier(configuration.SOURCE)
        threading.Thread(target=ouvrir_navigateur, args=(serveur, adresse), daemon=True).start()
    print(f"\n  Adresse : {adresse}\n\n  Laisser cette fenêtre ouverte. La fermer arrête l'application.\n", flush=True)
    serveur.run(sockets=[prise])
    if not serveur.started:
        raise RuntimeError("Le serveur n'a pas démarré.")


def main(options: list[str]) -> int:
    for flux in (sys.stdout, sys.stderr):
        flux.reconfigure(errors="replace")  # sortie redirigée vers un fichier : un caractère inconnu n'arrête rien
    sys.path.insert(0, str(RACINE / "serveur"))  # le Python portable n'ajoute aucun dossier de lui-même
    try:
        if "--reglages" in options:
            subprocess.run(["notepad.exe", str(creer_reglages(RACINE))], check=True)
            print("Si l'application est ouverte, fermer sa fenêtre noire puis la relancer.")
        else:
            lancer("--sans-navigateur" not in options)
    except KeyboardInterrupt:
        return 0
    except Exception as erreur:
        traceback.print_exc()
        print(f"\nGénéalogie s'est arrêtée : {erreur}")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
