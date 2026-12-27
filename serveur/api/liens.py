"""Routes qui suivent les liens de famille de proche en proche : parenté, dessin du lien entre deux personnes."""

import sqlite3

from fastapi import APIRouter, Depends

from calculs import liaison, parente
from stockage import choix, consultation

from .commun import CHAMPS_PERSONNE, base, choisis, erreur_requete, ligne_personne
from .memoire import memoire

routeur = APIRouter()


@routeur.get("/api/parente")
def lire_parente(de: str, a: str, connexion: sqlite3.Connection = Depends(base), choix_: sqlite3.Connection = Depends(choisis)):
    """Ce que `de` est pour `a` : étapes nommées, chemin complet, et lien de sang quand le chemin le plus court passe par une union."""
    try:
        depart, arrivee = consultation.trouver(connexion, de), consultation.trouver(connexion, a)
    except LookupError as erreur:
        raise erreur_requete(erreur) from None
    graphe = memoire.graphe(connexion)
    suite = parente.chemin(graphe, depart, arrivee)
    if not suite or len(suite) == 1:
        return {"etapes": [], "chemin": [], "sang": None}
    cartes = consultation.cartes(connexion, suite, choix.lire_reglage(choix_, "seuil_vivant"))

    def sexe(p: int) -> str:
        return cartes[p]["sexe"]

    etapes = parente.decrire(graphe, suite, sexe)
    alliance = any(e.lien in parente.CONJOINTS for e in etapes)
    return {"etapes": [{"lien": e.lien, "personne": cartes[e.personne]} for e in etapes], "chemin": [cartes[p] for p in suite],
            "sang": parente.par_le_sang(graphe, depart, arrivee, sexe) if alliance else None}


@routeur.get("/api/liaison")
def lire_liaison(de: str, a: str, connexion: sqlite3.Connection = Depends(base), choix_: sqlite3.Connection = Depends(choisis)):
    """De quoi dessiner le lien. Une personne est désignée par son rang dans `personnes`. `chemin` : de `de` à `a`, vide si rien ne les relie ;
    `pas` : 1 vers un parent, -1 vers un enfant, 0 vers un conjoint ; `parents` : [enfant, père, mère] ; `sang` : ils ont un ancêtre commun."""
    try:
        depart, arrivee = consultation.trouver(connexion, de), consultation.trouver(connexion, a)
    except LookupError as erreur:
        raise erreur_requete(erreur) from None
    trouve, cartes = liaison.relier(memoire.graphe(connexion), depart, arrivee), memoire.personnes(connexion, choix.lire_reglage(choix_, "seuil_vivant"))
    rang = {p: k for k, p in enumerate(trouve.personnes)}
    return {"champs": CHAMPS_PERSONNE, "personnes": [ligne_personne(cartes[p]) for p in trouve.personnes], "chemin": [rang[p] for p in trouve.chemin],
            "pas": trouve.pas, "parents": [(rang[p], rang.get(pere), rang.get(mere)) for p, (pere, mere) in trouve.parents.items()], "sang": trouve.sang}
