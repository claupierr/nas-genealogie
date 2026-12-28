"""Outils communs des routes : connexions par requête, refus, personnes d'une adresse et leur présentation."""

import sqlite3
from contextlib import contextmanager
from typing import Annotated, Literal

from fastapi import Depends, HTTPException

import configuration
from calculs import profil
from importation.moteur import Occupe
from stockage import arbre, choix, consultation

Sens = Literal["ascendants", "descendants"]
Perimetre = Literal["directe", "famille", "tous", "ascendants", "descendants"]
CHAMPS_PERSONNE = ("ref", "nom", "prenoms", "sexe", "branche", "naissance", "signe_naissance", "lieu_naissance", "deces", "signe_deces", "deces_connu", "vivant",
                   "fin")  # fin de vie, connue ou estimée (calculs/vies.py)
CHAMPS_LIGNEE = (*CHAMPS_PERSONNE, *profil.CHAMPS)  # l'arbre et la constellation colorent selon ces derniers


def _base():
    if not configuration.BASE.exists():
        raise HTTPException(404, "Aucune donnée importée : ouvrir Gestion des données et rafraîchir")
    connexion = arbre.ouvrir(configuration.BASE)
    try:
        yield connexion
    finally:
        connexion.close()


def _choisis():
    connexion = choix.ouvrir(configuration.CHOIX)
    try:
        yield connexion
    finally:
        connexion.close()


Base = Annotated[sqlite3.Connection, Depends(_base)]       # l'arbre en service, en lecture
Choix = Annotated[sqlite3.Connection, Depends(_choisis)]


@contextmanager
def refus(*attendues: type[Exception]):
    """Ces erreurs, levées par une demande irrecevable, deviennent une réponse ; toute autre reste une panne, visible au journal."""
    try:
        yield
    except attendues as erreur:
        raise HTTPException(404 if isinstance(erreur, LookupError) else 409 if isinstance(erreur, Occupe) else 400, str(erreur)) from None


def trouver(connexion, ref: str) -> int:
    """Personne citée par une adresse ; réponse 404 si la base ne la connaît pas."""
    with refus(LookupError):
        return consultation.trouver(connexion, ref)


def personne_focus(connexion, choix_, ref: str | None) -> int:
    """Personne demandée ; à défaut, la personne centrale."""
    return trouver(connexion, ref or consultation.centrale(connexion, choix.designation_centrale(choix_)))


def ligne_personne(d: dict) -> list:
    """Liste compacte, dans l'ordre de CHAMPS_PERSONNE."""
    return [d[c] for c in CHAMPS_PERSONNE]


def lignee(personnes: list[int], statistiques) -> dict:
    """`champs` et `personnes` d'un dessin, dans l'ordre reçu."""
    s = statistiques
    return {"champs": CHAMPS_LIGNEE, "personnes": [ligne_personne(s.personnes[p]) + profil.decrire(s.mesures, s.graphe.unions, p) for p in personnes]}
