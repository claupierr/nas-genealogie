"""Fabrique `Genealogie-Windows.zip` : le programme, sa page et de quoi l'essayer. Usage : python windows/fabriquer.py <dossier de sortie> [programme].

À lancer après `cargo build --release` et `deno task construire`. Hors du programme et de la page construite, seuls des fichiers suivis par git
y entrent, pris dans la liste ci-dessous : ni .ged réel, ni `.env`, ni base.
"""

import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

RACINE = Path(__file__).resolve().parent.parent
NOM = "Genealogie"
LIVRES = ("exemples", "gedcom", "LICENSE")
A_LA_RACINE = "windows/racine/"  # .bat et mode d'emploi, posés en haut du ZIP
SYSTEME = "x86_64-pc-windows-msvc"


def copier_application(cible: Path) -> None:
    suivis = subprocess.run(["git", "-C", str(RACINE), "ls-files", "-z", "--", *LIVRES, A_LA_RACINE], capture_output=True, check=True).stdout
    for nom in filter(None, suivis.decode("utf-8").split("\0")):
        destination = cible / nom.removeprefix(A_LA_RACINE)
        destination.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(RACINE / nom, destination)


def licences() -> str:
    """Celles des bibliothèques réunies dans le programme : les distribuer avec lui est leur condition. Celles de la page sont dans web/licences.md."""
    lu = subprocess.run(["cargo", "metadata", "--format-version", "1", "--locked", "--filter-platform", SYSTEME], cwd=RACINE, capture_output=True, check=True)
    paquets = sorted((p for p in json.loads(lu.stdout)["packages"] if p["source"]), key=lambda p: (p["name"], p["version"]))
    parties = ["Bibliothèques réunies dans genealogie.exe, et leurs licences."]
    for p in paquets:
        textes = [f for f in sorted(Path(p["manifest_path"]).parent.iterdir()) if f.is_file() and f.name.upper().startswith(("LICENSE", "LICENCE", "COPYING", "NOTICE"))]
        parties.append(f"{'=' * 80}\n{p['name']} {p['version']} - {p['license']}\n{p['repository'] or ''}\n")
        parties += [f.read_text(encoding="utf-8", errors="replace").strip() + "\n" for f in textes]
    return "\n".join(parties)


def fabriquer(sortie: Path, programme: Path) -> Path:
    page = RACINE / "web"
    for attendu in (programme, page / "index.html"):
        if not attendu.is_file():
            raise SystemExit(f"{attendu} manque : construire d'abord le programme et la page")
    sortie.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as provisoire:
        application = Path(provisoire) / NOM
        copier_application(application)
        shutil.copytree(page, application / "web")
        (application / "bin").mkdir()
        shutil.copy(programme, application / "bin")
        (application / "bin" / "licences.txt").write_text(licences(), encoding="utf-8")
        return Path(shutil.make_archive(str(sortie / f"{NOM}-Windows"), "zip", provisoire, NOM))


if __name__ == "__main__":
    if len(sys.argv) not in (2, 3):
        raise SystemExit(__doc__)
    ici = RACINE / "target" / "release" / ("genealogie.exe" if os.name == "nt" else "genealogie")
    zip_ = fabriquer(Path(sys.argv[1]), Path(sys.argv[2]) if len(sys.argv) == 3 else ici)
    print(f"{zip_} : {zip_.stat().st_size / 1e6:.0f} Mo")
