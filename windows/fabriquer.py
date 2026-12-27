"""Fabrique `Genealogie-Windows.zip` : l'application, un Python portable et ses dépendances. Usage : python windows/fabriquer.py <dossier de sortie>.

Seuls des fichiers suivis par git y entrent, pris dans la liste ci-dessous : ni .ged réel, ni `.env`, ni base.
"""

import hashlib
import io
import shutil
import subprocess
import sys
import tempfile
import urllib.request
import zipfile
from pathlib import Path

RACINE = Path(__file__).resolve().parent.parent
NOM = "Genealogie"
PYTHON = "3.14.6"
EMPREINTE = "df901e84a896ff1ee720ad03377e0c8d8c2244fda79808aeeaff6316df1cb75c"  # publiée sur python.org
URL = f"https://www.python.org/ftp/python/{PYTHON}/python-{PYTHON}-embed-amd64.zip"
LIVRES = ("serveur", "web", "exemples", "gedcom", "LICENSE", "windows/lanceur.py")
A_LA_RACINE = "windows/racine/"  # .bat et mode d'emploi, posés en haut du ZIP
SOUS_WINDOWS = "colorama==0.4.6"  # exigé par click sous Windows seulement : pip l'oublierait si la fabrication se fait sous Linux


def copier_application(cible: Path) -> None:
    suivis = subprocess.run(["git", "-C", str(RACINE), "ls-files", "-z", "--", *LIVRES, A_LA_RACINE], capture_output=True, check=True).stdout
    for nom in filter(None, suivis.decode("utf-8").split("\0")):
        destination = cible / nom.removeprefix(A_LA_RACINE)
        destination.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(RACINE / nom, destination)


def poser_python(cible: Path) -> None:
    with urllib.request.urlopen(URL, timeout=120) as reponse:
        archive = reponse.read()
    if hashlib.sha256(archive).hexdigest() != EMPREINTE:
        raise SystemExit(f"{URL} : empreinte inattendue, fabrication arrêtée")
    zipfile.ZipFile(io.BytesIO(archive)).extractall(cible)
    chemins = next(cible.glob("python*._pth"))  # seuls dossiers où ce Python cherche ses modules
    chemins.write_text(f"{chemins.stem}.zip\n.\nLib\\site-packages\n", encoding="utf-8")
    subprocess.run([sys.executable, "-m", "pip", "install", "--quiet", "--disable-pip-version-check", "--no-compile", "--only-binary=:all:",
                    "--platform", "win_amd64", "--implementation", "cp", "--python-version", PYTHON.rpartition(".")[0],
                    "--target", str(cible / "Lib" / "site-packages"), "-r", str(RACINE / "requirements.txt"), SOUS_WINDOWS], check=True)


def fabriquer(sortie: Path) -> Path:
    sortie.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as provisoire:
        application = Path(provisoire) / NOM
        copier_application(application)
        poser_python(application / "python")
        return Path(shutil.make_archive(str(sortie / f"{NOM}-Windows"), "zip", provisoire, NOM))


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit(__doc__)
    zip_ = fabriquer(Path(sys.argv[1]))
    print(f"{zip_} : {zip_.stat().st_size / 1e6:.0f} Mo")
