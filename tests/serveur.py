"""Le programme `genealogie`, lancé comme en service sur les dossiers jetables d'une suite, et de quoi l'interroger.

Programme essayé : GENEALOGIE_PROGRAMME, sinon le plus récent de `target/release` et `target/debug` (`cargo build`).
"""

import http.client
import json
import os
import socket
import subprocess
import time
from pathlib import Path
from typing import NamedTuple
from urllib.parse import quote

RACINE = Path(__file__).resolve().parent.parent


def programme() -> Path:
    if choisi := os.environ.get("GENEALOGIE_PROGRAMME"):
        return Path(choisi)
    nom = "genealogie.exe" if os.name == "nt" else "genealogie"
    compiles = [p for p in (RACINE / "target" / d / nom for d in ("release", "debug")) if p.is_file()]
    assert compiles, "programme absent : cargo build"
    return max(compiles, key=lambda p: p.stat().st_mtime)


def environnement(source: Path, donnees: Path) -> dict:
    return {**os.environ, "GENEALOGIE_SOURCE": str(source), "GENEALOGIE_DONNEES": str(donnees)}


def port_libre() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class Reponse(NamedTuple):
    status_code: int
    headers: http.client.HTTPMessage
    text: str

    def json(self):
        return json.loads(self.text)

    def raise_for_status(self) -> "Reponse":
        assert self.status_code < 400, self.text
        return self


class Serveur:
    """`with Serveur(source, donnees) as s:` ou, pour une classe d'essais, `cls.enterClassContext(Serveur(…))`."""

    def __init__(self, source: Path, donnees: Path):
        self.source, self.donnees = source, donnees
        self.journal = donnees.with_name(f"{donnees.name}-journal.txt")

    def __enter__(self) -> "Serveur":
        self.port = port_libre()
        self.adresse = f"http://127.0.0.1:{self.port}/"
        with self.journal.open("wb") as journal:
            self._processus = subprocess.Popen([programme(), "servir", "--port", str(self.port)], env=environnement(self.source, self.donnees),
                                               stdout=journal, stderr=journal)
        limite = time.monotonic() + 10
        while True:
            assert self._processus.poll() is None and time.monotonic() < limite, self.messages()
            try:
                self.get("/sante").raise_for_status()
                return self
            except OSError:
                time.sleep(0.02)

    def __exit__(self, *_) -> None:
        self._processus.terminate()
        self._processus.wait(20)
        assert "panicked" not in self.messages(), self.messages()

    def messages(self) -> str:
        """Ce que le serveur a écrit dans son journal."""
        return self.journal.read_text(encoding="utf-8")

    def request(self, methode: str, chemin: str, json: object = None, headers: dict | None = None) -> Reponse:
        connexion = http.client.HTTPConnection("127.0.0.1", self.port, timeout=30)
        try:
            corps = None if json is None else _json(json)
            connexion.request(methode, quote(chemin, safe="/?&=%+"), corps, {**({"content-type": "application/json"} if corps else {}), **(headers or {})})
            reponse = connexion.getresponse()
            return Reponse(reponse.status, reponse.headers, reponse.read().decode())
        finally:
            connexion.close()

    def get(self, chemin: str, **plus) -> Reponse:
        return self.request("GET", chemin, **plus)

    def post(self, chemin: str, **plus) -> Reponse:
        return self.request("POST", chemin, **plus)

    def put(self, chemin: str, **plus) -> Reponse:
        return self.request("PUT", chemin, **plus)

    def patch(self, chemin: str, **plus) -> Reponse:
        return self.request("PATCH", chemin, **plus)

    def lire(self, chemin: str):
        return self.get(chemin).raise_for_status().json()

    def attendre(self) -> dict:
        """État de l'import, une fois fini ou en attente d'une réponse."""
        limite = time.monotonic() + 30
        while (tache := self.lire("/api/etat")["tache"])["phase"] == "construction":
            assert time.monotonic() < limite, tache
            time.sleep(0.02)
        return tache

    def lancer(self, chemin: str = "/api/donnees/rafraichir") -> dict:
        self.post(chemin).raise_for_status()
        return self.attendre()


def _json(valeur: object) -> bytes:
    return json.dumps(valeur).encode()
