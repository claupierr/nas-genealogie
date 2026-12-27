"""Déroulement d'un rafraîchissement : comparaison du dossier, construction en arrière-plan, confirmation, bascule.

Phases : repos → construction → repos (basculé), confirmation (l'utilisateur tranche) ou echec (l'ancienne base reste en place).
"""

import json
import logging
import subprocess
import sys
import threading
from contextlib import closing
from datetime import datetime
from pathlib import Path

import configuration
from calculs import derivation
from rapprochement.identite import Identites
from stockage import arbre, choix

from . import dossier

journal = logging.getLogger("uvicorn.error")
_TACHE = Path(__file__).with_name("tache.py")


class Occupe(Exception):
    """Un calcul est déjà en cours, ou attend une confirmation."""


class Moteur:
    def __init__(self):
        self._verrou = threading.Lock()
        self._etat = {"phase": "repos"}
        self.apres_bascule = lambda: None  # appelé quand une autre base entre en service

    # --- état ---
    def etat(self) -> dict:
        with self._verrou:
            return dict(self._etat)

    def _poser(self, **etat) -> None:
        with self._verrou:
            self._etat = etat

    def _reserver(self) -> None:
        """Passe en construction, ou refuse : un seul calcul à la fois."""
        with self._verrou:
            if self._etat["phase"] in ("construction", "confirmation"):
                raise Occupe("Un rafraîchissement est déjà en cours")
            self._etat = {"phase": "construction", "etape": "Préparation", "part": None}

    def verifier_libre(self) -> None:
        if self.etat()["phase"] in ("construction", "confirmation"):
            raise Occupe("Attendre la fin du rafraîchissement en cours")

    def demarrer(self) -> None:
        """Au lancement du service : une construction interrompue est oubliée, l'ancienne base n'a pas bougé."""
        configuration.DONNEES.mkdir(parents=True, exist_ok=True)
        configuration.BASE_NOUVELLE.unlink(missing_ok=True)

    # --- dossier source ---
    def comparer_dossier(self, choisis) -> dict:
        """Fichiers du dossier face à la base en service : inchangé, modifié, nouveau, disparu, ignoré."""
        presents = dossier.lister(configuration.SOURCE)
        importes = {}
        if configuration.BASE.exists():
            with closing(arbre.ouvrir(configuration.BASE)) as connexion:
                importes = {f["id"]: f["empreinte"] for f in connexion.execute("SELECT id, empreinte FROM fichiers")}
        connus = {f["nom"]: f for f in choix.fichiers(choisis)}
        lignes = []
        for nom, f in connus.items():
            if f["ignore"]:
                etat = "ignore_a_retirer" if f["id"] in importes else "ignore"
            elif nom not in presents:
                etat = "disparu" if f["id"] in importes else "absent"
            elif f["id"] not in importes:
                etat = "a_importer"
            else:
                etat = "inchange" if dossier.empreinte(presents[nom]) == importes[f["id"]] else "modifie"
            lignes.append({**f, "ignore": bool(f["ignore"]), "etat": etat})
        lignes += [{"id": None, "nom": nom, "etat": "nouveau"} for nom in presents if nom not in connus]
        return {"fichiers": lignes, "premier": not connus,
                "change": any(x["etat"] not in ("inchange", "ignore", "absent") for x in lignes)}

    # --- rafraîchissement ---
    def rafraichir(self, decisions: dict | None) -> dict:
        """decisions : {"nouveaux": {nom: "branche" | "ignorer" | id du fichier remplacé}, "retirer": [ids disparus acceptés]}."""
        self._reserver()
        lance = False
        try:
            choisis = choix.ouvrir(configuration.CHOIX)
            try:
                releve = self.comparer_dossier(choisis)
                if not releve["change"]:
                    return {"resultat": "inchange"}
                questions = self._questions(releve, decisions or {})
                if questions:
                    return {"resultat": "questions", **questions}
                plan = self._plan(choisis, releve, decisions or {})
            finally:
                choisis.close()
            if not plan["fichiers"]:
                raise ValueError("Aucun fichier .ged à lire dans le dossier source")
            self._lancer(plan)
            lance = True
            return {"resultat": "lance"}
        finally:
            if not lance:
                self._poser(phase="repos")

    @staticmethod
    def _questions(releve: dict, decisions: dict) -> dict | None:
        """Fichiers nouveaux ou disparus sur lesquels l'utilisateur ne s'est pas encore prononcé. Rien à demander au premier import."""
        if releve["premier"]:
            return None
        tranches, retires = decisions.get("nouveaux", {}), decisions.get("retirer", [])
        remplaces = set(tranches.values())
        nouveaux = [f["nom"] for f in releve["fichiers"] if f["etat"] == "nouveau" and f["nom"] not in tranches]
        disparus = [{"id": f["id"], "nom": f["nom"], "branche": f["branche"]} for f in releve["fichiers"]
                    if f["etat"] == "disparu" and f["id"] not in retires and f["id"] not in remplaces]
        return {"nouveaux": nouveaux, "disparus": disparus} if nouveaux or disparus else None

    def _plan(self, choisis, releve: dict, decisions: dict) -> dict:
        presents = dossier.lister(configuration.SOURCE)
        connus = {f["id"]: f for f in releve["fichiers"] if f["id"]}
        with choisis:
            for f in releve["fichiers"]:
                if f["etat"] != "nouveau":
                    continue
                decision = decisions.get("nouveaux", {}).get(f["nom"], "branche")
                if isinstance(decision, int) and not isinstance(decision, bool):
                    if connus.get(decision, {}).get("nom") in presents or decision not in connus:
                        raise ValueError(f"{f['nom']} : seul un fichier disparu du dossier peut être remplacé")
                    choix.renommer_fichier(choisis, decision, f["nom"])
                    connus[decision] = {**connus[decision], "nom": f["nom"]}
                elif decision in ("branche", "ignorer"):
                    numero = choix.ajouter_fichier(choisis, f["nom"])
                    if decision == "ignorer":
                        choisis.execute("UPDATE fichiers SET ignore = 1 WHERE id = ?", (numero,))
                else:
                    raise ValueError(f"{f['nom']} : décision inconnue")
        fichiers = [{"id": f["id"], "nom": f["nom"], "chemin": str(presents[f["nom"]])} for f in choix.fichiers(choisis)
                    if not f["ignore"] and f["nom"] in presents]
        return {"action": "construire", "fichiers": fichiers, "date": datetime.now().isoformat(timespec="seconds")}

    def appliquer_choix(self) -> None:
        """Refait les calculs après des fusions ou des rattachements."""
        if not configuration.BASE.exists():
            raise ValueError("Aucune donnée importée")
        self._reserver()
        self._lancer({"action": "rederiver"})

    def _lancer(self, plan: dict) -> None:
        plan |= {"nouvelle": str(configuration.BASE_NOUVELLE), "actuelle": str(configuration.BASE), "choix": str(configuration.CHOIX)}
        threading.Thread(target=self._suivre, args=(plan,), daemon=True).start()

    def _suivre(self, plan: dict) -> None:
        dernier = {}
        try:
            with subprocess.Popen([sys.executable, str(_TACHE)], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True) as processus:
                json.dump(plan, processus.stdin)
                processus.stdin.close()
                for ligne in processus.stdout:
                    dernier = json.loads(ligne)
                    if "etape" in dernier:
                        self._poser(phase="construction", **dernier)
            if "resultat" not in dernier:
                raise RuntimeError(dernier.get("erreur") or f"le calcul s'est arrêté (code {processus.returncode}), voir le journal du service")
            resultat = {"action": plan["action"], **dernier["resultat"]}
            if any(f["suspect"] for f in resultat.get("bilan", ())):
                self._poser(phase="confirmation", **resultat)
            else:
                self._basculer(resultat)
        except Exception as erreur:  # fil d'arrière-plan : l'échec est journalisé et montré, l'ancienne base reste en service
            journal.exception("Rafraîchissement en échec")
            configuration.BASE_NOUVELLE.unlink(missing_ok=True)
            self._poser(phase="echec", erreur=str(erreur))

    def _basculer(self, resultat: dict) -> None:
        if resultat["action"] == "construire" and configuration.BASE.exists():
            self._garder(configuration.BASE_PRECEDENTE)
        configuration.BASE_NOUVELLE.replace(configuration.BASE)
        self._actualiser_designations()
        self._poser(phase="repos", termine=resultat)
        self.apres_bascule()

    @staticmethod
    def _garder(copie: Path) -> None:
        """Second nom pour la base en service : elle ne manque à aucun moment, même si le serveur s'arrête pendant la bascule."""
        copie.unlink(missing_ok=True)
        copie.hardlink_to(configuration.BASE)

    @staticmethod
    def _actualiser_designations() -> None:
        """Les choix suivent la numérotation et l'identité de la base en service, qu'elle soit neuve ou remise en place."""
        with closing(arbre.ouvrir(configuration.BASE, ecriture=True)) as connexion, closing(choix.ouvrir(configuration.CHOIX)) as choisis:
            identites = Identites(connexion)
            with connexion, choisis:
                resolutions = derivation.resoudre(connexion, choisis, identites)
                choix.redesigner_toutes(choisis, {r: (*identites.fiches[x.individu], identites.de(x.individu)) for r, x in resolutions.items() if x.individu},
                                        [r for r, x in resolutions.items() if x.etat == "douteuse"])

    def confirmer(self, accepter: bool) -> None:
        with self._verrou:
            if self._etat["phase"] != "confirmation":
                raise ValueError("Rien à confirmer")
            resultat = {c: v for c, v in self._etat.items() if c != "phase"}
            self._etat = {"phase": "construction", "etape": "Bascule", "part": None}
        if accepter:
            try:
                self._basculer(resultat)
            except Exception as erreur:
                self._poser(phase="echec", erreur=str(erreur))
                raise
        else:
            configuration.BASE_NOUVELLE.unlink(missing_ok=True)
            self._poser(phase="repos")

    def revenir(self) -> None:
        """Échange la base en service et la précédente : l'opération s'annule en la refaisant."""
        if not configuration.BASE_PRECEDENTE.exists():
            raise ValueError("Aucune base précédente")
        self._reserver()
        try:
            self._garder(configuration.BASE_NOUVELLE)
            configuration.BASE_PRECEDENTE.replace(configuration.BASE)
            configuration.BASE_NOUVELLE.replace(configuration.BASE_PRECEDENTE)
            self._actualiser_designations()
        finally:
            self._poser(phase="repos")
        self.apres_bascule()


moteur = Moteur()
