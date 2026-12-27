"""Routes de la carte des migrations : déplacements et lieux d'un périmètre, personnes d'un lieu, parcours d'une personne."""

import sqlite3
from collections import Counter

from fastapi import APIRouter, Depends

from calculs import deplacements
from calculs.deplacements import DECES, ENFANT, NAISSANCE
from calculs.statistiques import ASCENDANTS, DESCENDANTS
from stockage import choix, consultation

from .commun import CHAMPS_PERSONNE, Perimetre, base, choisis, erreur_requete, ligne_personne, racine
from .memoire import memoire, points_de

routeur = APIRouter()


def _autour(autour: str | None = None, connexion: sqlite3.Connection = Depends(base), choix_: sqlite3.Connection = Depends(choisis)) -> int:
    """Personne dont on montre les ascendants ou les descendants ; à défaut, la personne centrale."""
    try:
        return consultation.trouver(connexion, autour) if autour else racine(connexion, choix_)
    except LookupError as erreur:
        raise erreur_requete(erreur) from None


def _perimetre(connexion, choix_, graphe, faits: dict, perimetre: str, autour: int):
    if perimetre in (ASCENDANTS, DESCENDANTS):
        return graphe.seuls(autour, perimetre == ASCENDANTS)
    return faits if perimetre == "tous" else graphe.lignee(racine(connexion, choix_), perimetre == "famille")


@routeur.get("/api/carte")
def lire_carte(perimetre: Perimetre = "directe", autour: int = Depends(_autour), connexion: sqlite3.Connection = Depends(base), choix_: sqlite3.Connection = Depends(choisis)):
    """Déplacements et faits par commune et par année. Listes compactes : `champs…` donne le sens de chaque position."""
    graphe, sites, faits = memoire.faits(connexion)
    personnes = memoire.personnes(connexion, choix.lire_reglage(choix_, "seuil_vivant"))
    points, minimum = points_de(sites, choix_), choix.lire_reglage(choix_, "distance_min")
    rang_site, rang_personne, trajets, comptes = {}, {}, [], Counter()
    absents = {"sans_lieu": 0, "a_verifier": 0, "sans_date": 0}

    def numero(rangs: dict, cle: int) -> int:
        return rangs.setdefault(cle, len(rangs))

    for p in sorted(_perimetre(connexion, choix_, graphe, faits, perimetre, autour)):
        siens, branche = faits.get(p, ()), personnes[p]["branche"]
        for f in siens:
            if f.type == ENFANT:
                continue  # déjà compté comme naissance de l'enfant
            if f.site is None:
                absents["sans_lieu"] += 1
            elif not points[f.site]:
                absents["a_verifier"] += 1
            elif f.annee is None:
                absents["sans_date"] += 1
            else:
                comptes[numero(rang_site, f.site), f.annee, branche, f.type if f.type in (NAISSANCE, DECES) else ""] += 1
        for quitte, f in deplacements.deplacements(siens, points, minimum):
            trajets.append((numero(rang_personne, p), numero(rang_site, quitte), numero(rang_site, f.site), f.annee, f.signe))
    return {"champs_personne": CHAMPS_PERSONNE, "personnes": [ligne_personne(personnes[p]) for p in rang_personne],
            "champs_site": ("cle", "commune", "departement", "pays", "latitude", "longitude"),
            "sites": [(s.cle, s.commune, s.departement, s.pays, *points[k]) for k in rang_site for s in (sites[k],)],
            "champs_trajet": ("personne", "de", "a", "annee", "signe"), "trajets": sorted(trajets, key=lambda t: (t[3], t[0])),
            "champs_compte": ("site", "annee", "branche", "type", "n"), "comptes": [(*c, n) for c, n in comptes.items()],
            "absents": absents, "distance_min": minimum}


@routeur.get("/api/carte/lieu")
def lire_lieu(cle: str, perimetre: Perimetre = "directe", autour: int = Depends(_autour), connexion: sqlite3.Connection = Depends(base), choix_: sqlite3.Connection = Depends(choisis)):
    """Personnes concernées par une commune, un fait par ligne : [rang dans `personnes`, type, année, signe]."""
    graphe, sites, faits = memoire.faits(connexion)
    site = next((k for k, s in enumerate(sites) if s.cle == cle), None)
    if site is None:
        raise erreur_requete(LookupError("Lieu inconnu dans la base actuelle"))
    personnes, rang, lignes = memoire.personnes(connexion, choix.lire_reglage(choix_, "seuil_vivant")), {}, []
    for p in _perimetre(connexion, choix_, graphe, faits, perimetre, autour):
        lignes += [(rang.setdefault(p, len(rang)), f.type, f.annee, f.signe) for f in faits.get(p, ()) if f.site == site and f.type != ENFANT]
    return {"commune": sites[site].commune, "champs_personne": CHAMPS_PERSONNE, "personnes": [ligne_personne(personnes[p]) for p in rang], "faits": lignes}


@routeur.get("/api/parcours/{ref}")
def lire_parcours(ref: str, connexion: sqlite3.Connection = Depends(base), choix_: sqlite3.Connection = Depends(choisis)):
    """Lieux successifs où une personne est attestée ; les faits successifs dans une même commune n'en font qu'un."""
    try:
        personne = consultation.trouver(connexion, ref)
    except LookupError as erreur:
        raise erreur_requete(erreur) from None
    _, sites, faits = memoire.faits(connexion)
    points, etapes = points_de(sites, choix_), []
    for f in deplacements.parcours(faits.get(personne, []), points):
        if not etapes or etapes[-1]["cle"] != sites[f.site].cle:
            s = sites[f.site]
            etapes.append({"cle": s.cle, "commune": s.commune, "latitude": points[f.site][0], "longitude": points[f.site][1], "faits": []})
        etapes[-1]["faits"].append({"type": f.type, "annee": f.annee, "signe": f.signe})
    return etapes
