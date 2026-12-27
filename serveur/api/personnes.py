"""Routes de consultation : arbre, recherche, fiche, valeur retenue entre deux fichiers, personne centrale."""

import sqlite3
from collections import defaultdict

from fastapi import APIRouter, Body, Depends, Query

import configuration
from calculs import derivation
from calculs.sablier import rassembler
from importation.moteur import Occupe, moteur
from rapprochement.identite import Identites
from stockage import arbre, choix, consultation

from .commun import CHAMPS_PERSONNE, base, choisis, erreur_requete, ligne_personne
from .memoire import memoire

routeur = APIRouter()
CHAMPS_RETENUS = ("nom", "prenoms", "sexe", "BIRT", "BAPM", "DEAT", "BURI")


def _seuil(connexion) -> int:
    return choix.lire_reglage(connexion, "seuil_vivant")


def _retenues(connexion, choix_, personne: int) -> dict[int, set[str]]:
    """Individu → champs retenus, pour les fiches réunies en cette personne."""
    resultat = defaultdict(set)
    for reference, champ in choix.valeurs(choix_):
        ligne = connexion.execute("SELECT r.individu FROM resolutions r JOIN individus i ON i.id = r.individu WHERE r.reference = ? AND i.personne = ?",
                                  (reference, personne)).fetchone() or connexion.execute(
            "SELECT i.id FROM individus i WHERE i.personne = ? AND (i.fichier, i.xref) = (SELECT ?, ?)",
            (personne, *choix_.execute("SELECT fichier, xref FROM personnes WHERE id = ?", (reference,)).fetchone())).fetchone()
        if ligne:
            resultat[ligne[0]].add(champ)
    return resultat


@routeur.get("/api/recherche")
def rechercher(q: str = Query(max_length=100), connexion: sqlite3.Connection = Depends(base), choix_: sqlite3.Connection = Depends(choisis)):
    return consultation.rechercher(connexion, q, _seuil(choix_))


@routeur.get("/api/arbre/{ref}")
def lire_arbre(ref: str, connexion: sqlite3.Connection = Depends(base), choix_: sqlite3.Connection = Depends(choisis)):
    """Tous les ascendants directs et tous les descendants. Listes compactes : une personne est désignée par son rang dans `personnes`,
    0 pour la personne centrale. `parents` : [enfant, père, mère] ; `couples` : [personne, conjoint, enfants], dans l'ordre des unions."""
    try:
        centre = consultation.trouver(connexion, ref)
    except LookupError as erreur:
        raise erreur_requete(erreur) from None
    sablier, cartes = rassembler(memoire.graphe(connexion), centre), memoire.personnes(connexion, _seuil(choix_))
    rang = {p: k for k, p in enumerate(sablier.personnes)}
    return {"champs": CHAMPS_PERSONNE, "personnes": [ligne_personne(cartes[p]) for p in sablier.personnes],
            "parents": [(rang[p], rang.get(pere), rang.get(mere)) for p, (pere, mere) in sablier.parents.items()],
            "couples": [(rang[p], rang.get(conjoint), [rang[e] for e in enfants]) for p, unions in sablier.couples.items() for conjoint, enfants in unions],
            "fratrie": [rang[p] for p in sablier.fratrie]}


@routeur.get("/api/personnes/{ref}")
def lire_fiche(ref: str, connexion: sqlite3.Connection = Depends(base), choix_: sqlite3.Connection = Depends(choisis)):
    try:
        personne = consultation.trouver(connexion, ref)
    except LookupError as erreur:
        raise erreur_requete(erreur) from None
    return consultation.fiche(connexion, personne, _retenues(connexion, choix_, personne), _seuil(choix_))


def _designer(connexion, choix_, individu: int) -> int:
    identites = Identites(connexion, {individu})
    with choix_:
        return choix.designer(choix_, *identites.fiches[individu], identites.de(individu))


@routeur.put("/api/personnes/{ref}/valeurs")
def retenir_valeur(ref: str, champ: str = Body(...), fichier: int = Body(...), connexion: sqlite3.Connection = Depends(base),
                   choix_: sqlite3.Connection = Depends(choisis)):
    """Choisit la fiche dont la valeur s'affiche quand les fichiers ne sont pas d'accord."""
    try:
        moteur.verifier_libre()
        if champ not in CHAMPS_RETENUS:
            raise ValueError("Champ inconnu")
        personne = consultation.trouver(connexion, ref)
        membres = {li["fichier"]: li["id"] for li in connexion.execute("SELECT id, fichier FROM individus WHERE personne = ? ORDER BY id DESC", (personne,))}
        if fichier not in membres:
            raise LookupError("Cette personne n'est pas dans ce fichier")
    except (LookupError, ValueError, Occupe) as erreur:
        raise erreur_requete(erreur) from None
    reference = _designer(connexion, choix_, membres[fichier])
    rivales = [li[0] for f, x in connexion.execute("SELECT fichier, xref FROM individus WHERE personne = ? AND id <> ?", (personne, membres[fichier]))
               for li in choix_.execute("SELECT id FROM personnes WHERE fichier = ? AND xref = ?", (f, x))]
    choix.retenir_valeur(choix_, reference, champ, rivales)
    retenues = _retenues(connexion, choix_, personne)
    connexion.close()
    ecriture = arbre.ouvrir(configuration.BASE, ecriture=True)
    try:
        derivation.recomposer(ecriture, personne, {c: i for i, champs in retenues.items() for c in champs})
    finally:
        ecriture.close()
    return {}


@routeur.put("/api/centrale")
def definir_centrale(ref: str = Body(..., embed=True), connexion: sqlite3.Connection = Depends(base),
                     choix_: sqlite3.Connection = Depends(choisis)):
    try:
        moteur.verifier_libre()
        personne = consultation.trouver(connexion, ref)
    except (LookupError, Occupe) as erreur:
        raise erreur_requete(erreur) from None
    choix.definir_centrale(choix_, _designer(connexion, choix_, personne))
    return {}
