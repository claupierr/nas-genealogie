"""Routes de consultation : arbre, recherche, fiche, valeur retenue entre deux fichiers, personne centrale."""

from collections import defaultdict

from fastapi import APIRouter, Body, Query

import configuration
from calculs import derivation
from calculs.sablier import rassembler
from importation.moteur import Occupe, moteur
from rapprochement.identite import Identites
from stockage import arbre, choix, consultation, fiche

from .commun import Base, Choix, lignee, refus, trouver
from .memoire import memoire

routeur = APIRouter()
CHAMPS_RETENUS = ("nom", "prenoms", "sexe", "BIRT", "BAPM", "DEAT", "BURI")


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
def rechercher(connexion: Base, choix_: Choix, q: str = Query(max_length=100)):
    return consultation.rechercher(connexion, q, choix.seuil_vivant(choix_))


@routeur.get("/api/arbre/{ref}")
def lire_arbre(ref: str, connexion: Base, choix_: Choix):
    """Tous les ascendants directs et tous les descendants. Listes compactes : une personne est désignée par son rang dans `personnes`,
    0 pour la personne centrale. `parents` : [enfant, père, mère] ; `couples` : [personne, conjoint, enfants], dans l'ordre des unions."""
    sablier = rassembler(memoire.graphe(connexion), trouver(connexion, ref))
    rang = {p: k for k, p in enumerate(sablier.personnes)}
    return {**lignee(sablier.personnes, memoire.lignees(connexion, choix_)),
            "parents": [(rang[p], rang.get(pere), rang.get(mere)) for p, (pere, mere) in sablier.parents.items()],
            "couples": [(rang[p], rang.get(conjoint), [rang[e] for e in enfants]) for p, unions in sablier.couples.items() for conjoint, enfants in unions],
            "fratrie": [rang[p] for p in sablier.fratrie]}


@routeur.get("/api/personnes/{ref}")
def lire_fiche(ref: str, connexion: Base, choix_: Choix):
    personne = trouver(connexion, ref)
    return fiche.lire(connexion, personne, _retenues(connexion, choix_, personne), choix.seuil_vivant(choix_))


def _designer(connexion, choix_, individu: int) -> int:
    identites = Identites(connexion, {individu})
    with choix_:
        return choix.designer(choix_, *identites.fiches[individu], identites.de(individu))


@routeur.put("/api/personnes/{ref}/valeurs")
def retenir_valeur(ref: str, connexion: Base, choix_: Choix, champ: str = Body(...), fichier: int = Body(...)):
    """Choisit la fiche dont la valeur s'affiche quand les fichiers ne sont pas d'accord."""
    with refus(LookupError, ValueError, Occupe):
        moteur.verifier_libre()
        if champ not in CHAMPS_RETENUS:
            raise ValueError("Champ inconnu")
        personne = consultation.trouver(connexion, ref)
        membres = {li["fichier"]: li["id"] for li in connexion.execute("SELECT id, fichier FROM individus WHERE personne = ? ORDER BY id DESC", (personne,))}
        if fichier not in membres:
            raise LookupError("Cette personne n'est pas dans ce fichier")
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
def definir_centrale(connexion: Base, choix_: Choix, ref: str = Body(..., embed=True)):
    with refus(LookupError, Occupe):
        moteur.verifier_libre()
        personne = consultation.trouver(connexion, ref)
    choix.definir_centrale(choix_, _designer(connexion, choix_, personne))
    return {}
