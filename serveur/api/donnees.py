"""Routes de la gestion des données : état, fichiers et branches, rafraîchissement, compte rendu, réglages."""

import json

from fastapi import APIRouter, Body, HTTPException

import configuration
from importation.moteur import Occupe, moteur
from stockage import arbre, choix, consultation, session

from .commun import Base, Choix, refus
from .memoire import memoire

routeur = APIRouter()


def _illisible(erreur: OSError) -> str:
    return f"Dossier source illisible : {erreur.strerror}"


def _encore_connue(connexion, ref: str | None) -> str | None:
    """La personne de la session, sauf si la base en service ne la connaît plus."""
    if ref is None:
        return None
    try:
        consultation.trouver(connexion, ref)
    except LookupError:
        return None
    return ref


@routeur.get("/api/etat")
def lire_etat(choix_: Choix):
    """Ce dont chaque page a besoin à l'ouverture."""
    etat = {"base": configuration.BASE.exists(), "tache": moteur.etat(), "reglages": choix.reglages(choix_), "session": session.lire(choix_), "a_appliquer": False,
            "branches": [{"id": f["id"], "nom": f["branche"]} for f in choix.fichiers(choix_) if not f["ignore"]]}
    try:
        etat["source_modifiee"] = moteur.comparer_dossier(choix_)["change"]
    except OSError as erreur:
        etat["source_erreur"] = _illisible(erreur)
    if etat["base"]:
        connexion = arbre.ouvrir(configuration.BASE)
        try:
            etat["date"] = arbre.lire_meta(connexion, "date")
            etat["centrale"] = consultation.centrale(connexion, choix.designation_centrale(choix_))
            etat["session"]["personne"] = _encore_connue(connexion, etat["session"].get("personne"))
            etat["annees"] = memoire.annees(connexion)
            etat["jonction"] = arbre.lire_meta(connexion, "jonction", "null") != "null"
            etat["a_appliquer"] = int(arbre.lire_meta(connexion, "version_choix", "0")) != choix.version(choix_)
        finally:
            connexion.close()
    return etat


@routeur.get("/api/donnees")
def lire_donnees(connexion: Base):
    """Compte rendu de la base en service."""
    jonction = json.loads(arbre.lire_meta(connexion, "jonction", "null"))
    return {
        "date": arbre.lire_meta(connexion, "date"), "precedente": configuration.BASE_PRECEDENTE.exists(),
        "personnes": connexion.execute("SELECT COUNT(*) FROM personnes").fetchone()[0],
        "fichiers": [{"id": f["id"], "nom": f["nom"], **json.loads(f["compte_rendu"])} for f in connexion.execute("SELECT * FROM fichiers ORDER BY id")],
        "jonction": jonction and [dict(connexion.execute("SELECT ref, nom, prenoms FROM personnes WHERE id = ?", (p,)).fetchone()) for p in jonction],
        "anomalies": [dict(li) for li in connexion.execute(
            "SELECT type, detail, ref, nom, prenoms FROM anomalies JOIN personnes ON personnes.id = personne ORDER BY type, anomalies.id")]}


@routeur.get("/api/donnees/fichiers")
def lister_fichiers(choix_: Choix):
    try:
        return {"dossier": str(configuration.SOURCE), **moteur.comparer_dossier(choix_)}
    except OSError as erreur:
        raise HTTPException(400, _illisible(erreur)) from None


@routeur.patch("/api/donnees/fichiers/{fichier}")
def modifier_fichier(fichier: int, choix_: Choix, champs: dict = Body(...)):
    with refus(LookupError, ValueError):
        choix.modifier_fichier(choix_, fichier, champs)
    return {}


@routeur.post("/api/donnees/rafraichir")
def rafraichir(decisions: dict | None = Body(None)):
    try:
        with refus(ValueError, Occupe):
            return moteur.rafraichir(decisions)
    except OSError as erreur:
        raise HTTPException(400, _illisible(erreur)) from None


@routeur.post("/api/donnees/confirmer")
def confirmer(accepter: bool = Body(..., embed=True)):
    with refus(ValueError):
        moteur.confirmer(accepter)
    return {}


@routeur.post("/api/donnees/revenir")
def revenir():
    with refus(ValueError, Occupe):
        moteur.revenir()
    return {}


@routeur.patch("/api/reglages")
def modifier_reglages(choix_: Choix, champs: dict = Body(...)):
    with refus(ValueError):
        return choix.modifier_reglages(choix_, champs)


@routeur.patch("/api/session")
def modifier_session(choix_: Choix, changements: dict = Body(...)):
    with refus(ValueError):
        return session.modifier(choix_, changements)
