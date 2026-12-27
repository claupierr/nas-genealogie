"""Outils communs des routes : connexions par requête, erreurs, présentation d'une personne."""

from typing import Literal

from fastapi import HTTPException

import configuration
from calculs import profil
from importation.moteur import Occupe
from stockage import arbre, choix, consultation

Sens = Literal["ascendants", "descendants"]
Perimetre = Literal["directe", "famille", "tous", "ascendants", "descendants"]
CHAMPS_PERSONNE = ("ref", "nom", "prenoms", "sexe", "branche", "naissance", "signe_naissance", "lieu_naissance", "deces", "signe_deces", "deces_connu", "vivant",
                   "fin")  # fin de vie, connue ou estimée (calculs/vies.py)
CHAMPS_LIGNEE = (*CHAMPS_PERSONNE, *profil.CHAMPS)  # l'arbre et la constellation colorent selon ces derniers


def base():
    if not configuration.BASE.exists():
        raise HTTPException(404, "Aucune donnée importée : ouvrir Gestion des données et rafraîchir")
    connexion = arbre.ouvrir(configuration.BASE)
    try:
        yield connexion
    finally:
        connexion.close()


def choisis():
    connexion = choix.ouvrir(configuration.CHOIX)
    try:
        yield connexion
    finally:
        connexion.close()


def erreur_requete(erreur: Exception) -> HTTPException:
    return HTTPException(404 if isinstance(erreur, LookupError) else 409 if isinstance(erreur, Occupe) else 400, str(erreur))


def racine(connexion, choix_) -> int:
    """Personne centrale par défaut, autour de laquelle se définit un périmètre."""
    return consultation.trouver(connexion, consultation.centrale(connexion, choix.designation_centrale(choix_)))


def ligne_personne(d: dict) -> list:
    """Liste compacte, dans l'ordre de CHAMPS_PERSONNE."""
    return [d[c] for c in CHAMPS_PERSONNE]


def lignee(personnes: list[int], statistiques) -> dict:
    """`champs` et `personnes` d'un dessin, dans l'ordre reçu."""
    s = statistiques
    return {"champs": CHAMPS_LIGNEE, "personnes": [ligne_personne(s.personnes[p]) + profil.decrire(s.mesures, s.graphe.unions, p) for p in personnes]}
