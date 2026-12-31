# Pilote Firefox commun à plusieurs projets (tracker, cockpit, généalogie).
"""Pilote minimal de Firefox sans fenêtre par WebDriver BiDi (sockets web), pour les captures d'écran et les tests des pages.

Aucun module en plus de `websockets` (déjà dans Miniconda) : ni Selenium, ni geckodriver. Firefox est lancé avec un profil
jeté à la fin (jamais le profil de l'utilisateur) et n'écoute que sur 127.0.0.1.

Deux rôles : `Firefox`, le processus et sa connexion (lancé une fois, ≈ 9 s), et `Onglet`, une page avec sa taille d'écran, ses
gestes et son journal d'erreurs. Un onglet neuf n'hérite de rien de la page (la vue de la carte est en `sessionStorage`, propre
à l'onglet ; les réglages sont sur le serveur) : il vaut un autre appareil. Les tests partagent un Firefox et ouvrent un onglet
par usage ; `Navigateur` lance son propre Firefox avec un onglet (outils d'essai et de capture).

    with Firefox() as f, f.onglet(1400, 900) as n:          # ou : with Navigateur(1400, 900) as n:
        n.aller("http://127.0.0.1:8197/", attendre="document.querySelectorAll('#table tbody tr').length > 0")
        n.capture("vols.png")
        print(n.erreurs())
"""

from __future__ import annotations

import base64
import json
import math
import os
import re
import shutil
import socket
import subprocess
import tempfile
import time
from pathlib import Path

try:
    from websockets.exceptions import ConnectionClosed, WebSocketException
    from websockets.sync.client import connect
except ImportError:  # les tests de pages sont alors ignorés
    connect = None
    ConnectionClosed = WebSocketException = OSError


# Police abandonnée parce que l'essai a déjà changé de page (NS_BINDING_ABORTED), fréquent sur un PC rapide. Un fichier absent a un autre code.
POLICE_INTERROMPUE = re.compile(r"^downloadable font: download failed .*status=2152398850\b")


def disponible() -> bool:
    return connect is not None and shutil.which("firefox") is not None


def _port_libre() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def valeur(distante):
    """Valeur BiDi distante → objet Python."""
    type_ = distante.get("type")
    v = distante.get("value")
    if type_ in ("undefined", "null"):
        return None
    if type_ in ("string", "boolean"):
        return v
    if type_ == "number":
        return float(v) if isinstance(v, str) else v
    if type_ in ("array", "set"):
        return [valeur(x) for x in v]
    if type_ == "object" or type_ == "map":
        return {(cle if isinstance(cle, str) else valeur(cle)): valeur(x) for cle, x in v}
    return v


class Firefox:
    """Le processus Firefox et sa connexion BiDi. Les événements reçus en attendant une réponse sont gardés pour les onglets."""

    def __init__(self):
        if not disponible():
            raise RuntimeError("Firefox ou websockets absent")
        self.profil = tempfile.mkdtemp(prefix="banc-ff-")
        Path(self.profil, "user.js").write_text('user_pref("remote.active-protocols", 1);\n'
                                                'user_pref("browser.shell.checkDefaultBrowser", false);\n'
                                                'user_pref("datareporting.policy.dataSubmissionEnabled", false);\n', encoding="utf-8")
        self.port = _port_libre()
        environnement = {**os.environ, "MOZ_HEADLESS": "1"}
        self.processus = subprocess.Popen(
            ["firefox", "--no-remote", "--headless", "--profile", self.profil, "--remote-debugging-port", str(self.port), "about:blank"],
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, env=environnement)
        self._numero = 0
        self._evenements: list[dict] = []
        self.ws = self._connecter()
        self._appeler("session.new", {"capabilities": {}})
        self._appeler("session.subscribe", {"events": ["log.entryAdded"]})
        self.premier = self._appeler("browsingContext.getTree", {})["contexts"][0]["context"]    # onglet ouvert au lancement

    def _connecter(self):
        limite = time.monotonic() + 90
        derniere = None
        while time.monotonic() < limite:
            if self.processus.poll() is not None:
                raise RuntimeError("Firefox s'est arrêté au démarrage")
            try:
                self._connexion = connect(f"ws://127.0.0.1:{self.port}/session", open_timeout=3, max_size=None)
                return self._connexion.__enter__()          # gestionnaire de contexte : seul usage non déprécié de websockets
            except (OSError, TimeoutError, WebSocketException) as erreur:   # Firefox démarre : on réessaie jusqu'à la limite
                derniere = erreur
                time.sleep(0.2)
        raise RuntimeError(f"connexion à Firefox impossible : {derniere}")

    def _appeler(self, methode: str, parametres: dict, delai: float = 60):
        self._numero += 1
        numero = self._numero
        self.ws.send(json.dumps({"id": numero, "method": methode, "params": parametres}))
        limite = time.monotonic() + delai
        while True:
            restant = limite - time.monotonic()
            if restant <= 0:
                raise TimeoutError(f"{methode} : pas de réponse en {delai} s")
            message = json.loads(self.ws.recv(timeout=restant))
            if message.get("id") == numero:
                if message.get("type") == "error":
                    raise RuntimeError(f"{methode} : {message.get('error')} : {message.get('message')}")
                return message["result"]
            self._evenements.append(message)

    def relever(self):
        """Événements arrivés depuis le dernier appel, ajoutés au journal commun."""
        while True:
            try:
                self._evenements.append(json.loads(self.ws.recv(timeout=0.05)))
            except TimeoutError:
                return

    def onglet(self, largeur: int = 1400, hauteur: int = 900) -> "Onglet":
        """Onglet neuf, mis au premier plan (un onglet d'arrière-plan ralentit ses minuteries et ses images)."""
        contexte = self._appeler("browsingContext.create", {"type": "tab"})["context"]
        self._appeler("browsingContext.activate", {"context": contexte})
        return Onglet(self, contexte, largeur, hauteur)

    def fermer(self):
        try:
            self._connexion.__exit__(None, None, None)
        except ConnectionClosed:            # Firefox a déjà coupé la connexion : rien de plus à fermer
            pass
        self.processus.terminate()
        try:
            self.processus.wait(timeout=10)
        except subprocess.TimeoutExpired:
            self.processus.kill()
        shutil.rmtree(self.profil, ignore_errors=True)

    def __enter__(self):
        return self

    def __exit__(self, *_):
        self.fermer()


class Onglet:
    """Une page : navigation, script, capture, gestes (souris, doigt, molette, pincement) et erreurs JavaScript de cet onglet."""

    def __init__(self, firefox: Firefox, contexte: str, largeur: int, hauteur: int):
        self.firefox = firefox
        self.contexte = contexte
        self._appeler("browsingContext.setViewport", {"context": self.contexte, "viewport": {"width": largeur, "height": hauteur}})

    def _appeler(self, methode: str, parametres: dict, delai: float = 60):
        return self.firefox._appeler(methode, parametres, delai)

    # --- actions ---------------------------------------------------------------------------------------------
    def aller(self, url: str, attendre: str | None = None, delai: float = 40):
        self._appeler("browsingContext.navigate", {"context": self.contexte, "url": url, "wait": "complete"}, delai=delai)
        if attendre:
            self.attendre(attendre, delai)

    def evaluer(self, expression: str):
        resultat = self._appeler("script.evaluate", {"expression": expression, "target": {"context": self.contexte},
                                                     "awaitPromise": True, "resultOwnership": "none"})
        if resultat["type"] == "exception":
            raise RuntimeError(f"JS : {resultat['exceptionDetails']['text']}")
        return valeur(resultat["result"])

    def attendre(self, expression: str, delai: float = 30):
        limite = time.monotonic() + delai
        while time.monotonic() < limite:
            try:
                if self.evaluer(f"Boolean({expression})"):
                    return
            except RuntimeError:
                pass          # la page n'est pas encore prête (document en cours de remplacement) : on réessaie
            time.sleep(0.3)
        raise TimeoutError(f"condition non atteinte en {delai} s : {expression}\nerreurs JS : {self.erreurs()}")

    def capture(self, chemin: str | Path):
        resultat = self._appeler("browsingContext.captureScreenshot", {"context": self.contexte, "origin": "viewport"})
        Path(chemin).write_bytes(base64.b64decode(resultat["data"]))

    def pointer(self, x: int, y: int, clic: bool = False):
        actions = [{"type": "pointerMove", "x": int(x), "y": int(y)}]
        if clic:
            actions += [{"type": "pointerDown", "button": 0}, {"type": "pointerUp", "button": 0}]
        self._appeler("input.performActions", {"context": self.contexte, "actions": [
            {"type": "pointer", "id": "souris", "parameters": {"pointerType": "mouse"}, "actions": actions}]})

    def toucher(self, x: int, y: int):
        """Appui bref du doigt (pointeur de type « touch ») au point donné."""
        self._appeler("input.performActions", {"context": self.contexte, "actions": [
            {"type": "pointer", "id": "doigt", "parameters": {"pointerType": "touch"},
             "actions": [{"type": "pointerMove", "x": int(x), "y": int(y)}, {"type": "pointerDown", "button": 0}, {"type": "pause", "duration": 80},
                         {"type": "pointerUp", "button": 0}]}]})

    def toucher_deux_fois(self, x: int, y: int, glisse_y: int = 0, pas: int = 10):
        """Double appui du doigt au point donné ; `glisse_y` : le second reste posé et glisse d'autant de pixels (positif : vers le bas)."""
        glisse = [{"type": "pointerMove", "x": int(x), "y": int(y + glisse_y * k / pas), "duration": 20} for k in range(1, pas + 1)] if glisse_y else []
        self._appeler("input.performActions", {"context": self.contexte, "actions": [
            {"type": "pointer", "id": "doigt", "parameters": {"pointerType": "touch"},
             "actions": [{"type": "pointerMove", "x": int(x), "y": int(y)}, {"type": "pointerDown", "button": 0}, {"type": "pause", "duration": 60},
                         {"type": "pointerUp", "button": 0}, {"type": "pause", "duration": 80}, {"type": "pointerDown", "button": 0},
                         {"type": "pause", "duration": 60}, *glisse, {"type": "pointerUp", "button": 0}]}]})

    def glisser_doigt(self, x0: int, y0: int, x1: int, y1: int, duree_ms: int = 250, pas: int = 12):
        """Glissé du doigt de (x0, y0) à (x1, y1), en `pas` mouvements réguliers sur `duree_ms`."""
        mouvements = [{"type": "pointerMove", "x": int(x0 + (x1 - x0) * k / pas), "y": int(y0 + (y1 - y0) * k / pas), "duration": duree_ms // pas}
                      for k in range(1, pas + 1)]
        self._appeler("input.performActions", {"context": self.contexte, "actions": [
            {"type": "pointer", "id": "doigt", "parameters": {"pointerType": "touch"},
             "actions": [{"type": "pointerMove", "x": int(x0), "y": int(y0)}, {"type": "pointerDown", "button": 0}, *mouvements,
                         {"type": "pointerUp", "button": 0}]}]})

    def molette(self, x: int, y: int, delta_y: int):
        """Un tour de molette au point donné (delta négatif : vers le haut, zoom avant dans les graphiques)."""
        self._appeler("input.performActions", {"context": self.contexte, "actions": [
            {"type": "wheel", "id": "molette", "actions": [{"type": "scroll", "x": int(x), "y": int(y), "deltaX": 0, "deltaY": int(delta_y)}]}]})

    def pincer(self, x: int, y: int, ecart_debut: int, ecart_fin: int, duree_ms: int = 300, pas: int = 10, tour: int = 0):
        """Pincement à deux doigts centré en (x, y) : l'écart passe de `ecart_debut` à `ecart_fin` pixels (plus grand : zoom avant), et la ligne des
        doigts, horizontale au départ, tourne de `tour` degrés."""
        def place(sens, part):
            demi, angle = sens * (ecart_debut + (ecart_fin - ecart_debut) * part) / 2, math.radians(tour * part)
            return {"type": "pointerMove", "x": round(x + demi * math.cos(angle)), "y": round(y + demi * math.sin(angle))}

        def doigt(sens):
            mouvements = [{**place(sens, k / pas), "duration": duree_ms // pas} for k in range(1, pas + 1)]
            return [place(sens, 0), {"type": "pointerDown", "button": 0},
                    *mouvements, {"type": "pointerUp", "button": 0}]
        self._appeler("input.performActions", {"context": self.contexte, "actions": [
            {"type": "pointer", "id": f"doigt{k}", "parameters": {"pointerType": "touch"}, "actions": doigt(sens)} for k, sens in ((1, -1), (2, 1))]})

    def touches(self, *valeurs: str):
        """Appuis clavier successifs (caractères, ou codes WebDriver : \ue00c Échap, \ue007 Entrée, \ue014 droite…)."""
        actions = []
        for v in valeurs:
            actions += [{"type": "keyDown", "value": v}, {"type": "keyUp", "value": v}]
        self._appeler("input.performActions", {"context": self.contexte, "actions": [
            {"type": "key", "id": "clavier", "actions": actions}]})

    # Animations finies (hors animations sans fin, p. ex. un picto qui tourne) : un menu qui se déplie, une fenêtre qui apparaît bougent
    # encore ; mesurer la position pendant ce temps fait tomber le clic à côté (échec intermittent, plus fréquent sur le nas chargé).
    ANIMATIONS_FINIES = ("document.getAnimations().every((a) => a.playState !== 'running'"
                         " || a.effect?.target?.checkVisibility() === false"  # dans un « details » replié, une transition attend sans fin
                         " || a.effect?.getComputedTiming().iterations === Infinity)")

    def centre(self, selecteur: str) -> tuple[int, int]:
        self.attendre(self.ANIMATIONS_FINIES, 10)
        # l'élément est d'abord amené à l'écran s'il n'y est pas (page qui défile), comme le ferait l'utilisateur
        r = self.evaluer(f"(() => {{ const e = document.querySelector({json.dumps(selecteur)}); e.scrollIntoView({{ block: 'nearest' }});"
                         f" const b = e.getBoundingClientRect();"
                         f" return [b.x + b.width / 2, b.y + b.height / 2]; }})()")
        return int(r[0]), int(r[1])

    def cliquer(self, selecteur: str):
        self.pointer(*self.centre(selecteur), clic=True)

    def survoler(self, selecteur: str):
        self.pointer(*self.centre(selecteur))

    # --- journal des erreurs ---------------------------------------------------------------------------------
    def erreurs(self) -> list[str]:
        """Erreurs et exceptions JavaScript vues par la console de cet onglet depuis son ouverture."""
        self.firefox.relever()
        sorties = []
        for message in self.firefox._evenements:
            if message.get("method") == "log.entryAdded":
                entree = message["params"]
                if entree.get("level") == "error" and (entree.get("source") or {}).get("context") == self.contexte:
                    if POLICE_INTERROMPUE.search(entree.get("text") or ""):
                        continue
                    objets = [x for x in entree.get("args", []) if x.get("type") not in ("string", "number")]  # sinon écrits « [object Object] »
                    pile = [f"{c['url'].rsplit('/', 1)[-1]}:{c['lineNumber']}" for c in (entree.get("stackTrace") or {}).get("callFrames", [])[:4]]
                    sorties.append(f"{entree.get('text')} {json.dumps(objets, ensure_ascii=False)[:600] if objets else ''} {pile}")
        return sorties

    def fermer(self):
        self._appeler("browsingContext.close", {"context": self.contexte})

    def __enter__(self):
        return self

    def __exit__(self, *_):
        self.fermer()


class Navigateur(Onglet):
    """Un Firefox à lui seul, avec son onglet de lancement : outils d'essai et de capture (les tests partagent un `Firefox`)."""

    def __init__(self, largeur: int = 1400, hauteur: int = 900):
        firefox = Firefox()
        super().__init__(firefox, firefox.premier, largeur, hauteur)

    def fermer(self):
        self.firefox.fermer()
