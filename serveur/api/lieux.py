"""Routes des lieux à vérifier : liste, recherche d'une position, corrections."""

import sqlite3
from collections import defaultdict

from fastapi import APIRouter, Body, Depends

from calculs import localisation
from calculs.deplacements import ENFANT
from rapprochement.texte import neutraliser
from stockage import choix, referentiels

from .commun import base, choisis, erreur_requete
from .memoire import memoire

routeur = APIRouter()
TROUVES_MAX = 30


@routeur.get("/api/lieux")
def lister(connexion: sqlite3.Connection = Depends(base), choix_: sqlite3.Connection = Depends(choisis)):
    """Communes à vérifier ou déjà corrigées, celles qui concernent le plus de personnes d'abord."""
    _, sites, faits = memoire.faits(connexion)
    situations = localisation.situer(sites, choix.lieux(choix_))
    propositions = localisation.Propositions(sites, situations, referentiels.villes(), referentiels.iso_de())
    personnes = defaultdict(set)
    for p, siens in faits.items():
        for f in siens:
            if f.site is not None and f.type != ENFANT and situations[f.site].etat != localisation.FICHIER:
                personnes[f.site].add(p)
    lignes = []
    for k, concernees in personnes.items():
        site, situation = sites[k], situations[k]
        proposition = propositions.pour(site) if situation.etat in localisation.A_VERIFIER else None
        lignes.append({"cle": site.cle, "commune": site.commune, "code": site.code, "departement": site.departement, "pays": site.pays,
                       "etat": situation.etat, "point": situation.point, "lu": site.lu, "personnes": len(concernees),
                       "alentours": propositions.alentours(site), "proposition": proposition and {"point": proposition[0], "motif": proposition[1]}})
    return sorted(lignes, key=lambda li: (-li["personnes"], li["cle"]))


@routeur.get("/api/lieux/recherche")
def rechercher(q: str, connexion: sqlite3.Connection = Depends(base), choix_: sqlite3.Connection = Depends(choisis)):
    """Communes de l'arbre déjà situées, puis villes du monde, dont le nom commence par ce texte."""
    texte = neutraliser(q)
    if not texte:
        return []
    _, sites, _ = memoire.faits(connexion)
    situations = localisation.situer(sites, choix.lieux(choix_))
    pays = referentiels.pays()
    trouves = [{"nom": s.commune, "precision": ", ".join(filter(None, (s.departement, s.pays))), "point": x.point}
               for s, x in zip(sites, situations) if x.point and neutraliser(s.commune).startswith(texte)]
    trouves += [{"nom": nom, "precision": pays.get(iso, iso), "point": (latitude, longitude)}
                for nom, iso, latitude, longitude in referentiels.villes() if neutraliser(nom).startswith(texte)]
    return sorted(trouves, key=lambda t: neutraliser(t["nom"]) != texte)[:TROUVES_MAX]


@routeur.put("/api/lieux")
def corriger(corrections: list[dict] = Body(..., embed=True), connexion: sqlite3.Connection = Depends(base),
             choix_: sqlite3.Connection = Depends(choisis)):
    """[{cle, point}] : voir stockage/choix.corriger_lieux. S'applique à toutes les occurrences de la commune, sans rafraîchissement."""
    connues = {s.cle for s in memoire.faits(connexion)[1]}
    try:
        if any(c.get("cle") not in connues for c in corrections):
            raise LookupError("Lieu inconnu dans la base actuelle")
        choix.corriger_lieux(choix_, corrections)
    except (LookupError, ValueError) as erreur:
        raise erreur_requete(erreur) from None
    return {}
