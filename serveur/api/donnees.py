"""Routes de la gestion des données : état, fichiers et branches, rafraîchissement, compte rendu, réglages."""

import json
import sqlite3

from fastapi import APIRouter, Body, Depends

import configuration
from importation.moteur import Occupe, moteur
from stockage import arbre, choix, consultation, session

from .commun import base, choisis, erreur_requete
from .memoire import memoire

routeur = APIRouter()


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
def lire_etat(choix_: sqlite3.Connection = Depends(choisis)):
    """Ce dont chaque page a besoin à l'ouverture."""
    etat = {"base": configuration.BASE.exists(), "tache": moteur.etat(), "reglages": choix.reglages(choix_), "session": session.lire(choix_), "a_appliquer": False,
            "branches": [{"id": f["id"], "nom": f["branche"], "teinte": f["teinte"]} for f in choix.fichiers(choix_) if not f["ignore"]]}
    try:
        etat["source_modifiee"] = moteur.comparer_dossier(choix_)["change"]
    except OSError as erreur:
        etat["source_erreur"] = f"Dossier source illisible : {erreur.strerror}"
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
def lire_donnees(connexion: sqlite3.Connection = Depends(base), choix_: sqlite3.Connection = Depends(choisis)):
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
def lister_fichiers(choix_: sqlite3.Connection = Depends(choisis)):
    try:
        return {"dossier": str(configuration.SOURCE), "teintes": choix.TEINTES, **moteur.comparer_dossier(choix_)}
    except OSError as erreur:
        raise erreur_requete(ValueError(f"Dossier source illisible : {erreur.strerror}")) from None


@routeur.patch("/api/donnees/fichiers/{fichier}")
def modifier_fichier(fichier: int, champs: dict = Body(...), choix_: sqlite3.Connection = Depends(choisis)):
    try:
        choix.modifier_fichier(choix_, fichier, champs)
    except (LookupError, ValueError) as erreur:
        raise erreur_requete(erreur) from None
    return {}


@routeur.post("/api/donnees/rafraichir")
def rafraichir(decisions: dict | None = Body(None)):
    try:
        return moteur.rafraichir(decisions)
    except (ValueError, Occupe) as erreur:
        raise erreur_requete(erreur) from None
    except OSError as erreur:
        raise erreur_requete(ValueError(f"Dossier source illisible : {erreur.strerror}")) from None


@routeur.post("/api/donnees/confirmer")
def confirmer(accepter: bool = Body(..., embed=True)):
    try:
        moteur.confirmer(accepter)
    except ValueError as erreur:
        raise erreur_requete(erreur) from None
    return {}


@routeur.post("/api/donnees/revenir")
def revenir():
    try:
        moteur.revenir()
    except (ValueError, Occupe) as erreur:
        raise erreur_requete(erreur) from None
    return {}


@routeur.patch("/api/reglages")
def modifier_reglages(champs: dict = Body(...), choix_: sqlite3.Connection = Depends(choisis)):
    try:
        return choix.modifier_reglages(choix_, champs)
    except ValueError as erreur:
        raise erreur_requete(erreur) from None


@routeur.patch("/api/session")
def modifier_session(changements: dict = Body(...), choix_: sqlite3.Connection = Depends(choisis)):
    try:
        return session.modifier(choix_, changements)
    except ValueError as erreur:
        raise erreur_requete(erreur) from None
