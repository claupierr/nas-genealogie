"""Routes des écritures à regrouper : variantes proposées d'un prénom, d'un nom ou d'un métier, et décisions de l'utilisateur."""

import sqlite3
from collections import Counter, defaultdict
from typing import Literal

from fastapi import APIRouter, Body, Depends

from calculs import statistiques, variantes
from stockage import choix

from .commun import base, choisis, erreur_requete
from .memoire import memoire

routeur = APIRouter()
Domaine = Literal["prenoms", "noms", "metiers"]


def _ecritures(connexion, choix_, domaine: str) -> tuple[dict[int, dict], dict[int, tuple[str, ...]], dict[str, str], Counter]:
    """(personnes, leurs valeurs telles qu'écrites, forme de chaque valeur, nombre de personnes par valeur)."""
    personnes, textes = memoire.textes(connexion, choix.lire_reglage(choix_, "seuil_vivant"))
    cles = textes.cles[domaine]
    effectifs = statistiques.effectifs(cles)
    if domaine == variantes.PRENOMS:
        effectifs += variantes.paires(cles.values(), effectifs)
    return personnes, cles, textes.formes[domaine], effectifs


def _sexes(personnes: dict[int, dict], cles: dict[int, tuple[str, ...]]) -> dict[str, str]:
    comptes = defaultdict(Counter)
    for p, siennes in cles.items():
        for c in siennes:
            comptes[c][personnes[p]["sexe"]] += 1
    return {c: max(sorted(n), key=n.get) for c, n in comptes.items()}


@routeur.get("/api/regroupements")
def lister(domaine: Domaine, connexion: sqlite3.Connection = Depends(base), choix_: sqlite3.Connection = Depends(choisis)):
    """Variantes proposées ou déjà décidées, celles qui concernent le plus de personnes d'abord. `decision` : null, « reunie » ou « separee »."""
    personnes, cles, formes, effectifs = _ecritures(connexion, choix_, domaine)
    regroupements = variantes.Regroupements(choix.regroupements(choix_, domaine))
    propositions = variantes.proposer(domaine, effectifs, regroupements, _sexes(personnes, cles) if domaine == variantes.PRENOMS else {})

    def dite(cle: str) -> dict:
        return {"cle": cle, "libelle": formes.get(cle) or " ".join(formes.get(mot, mot) for mot in cle.split()), "n": effectifs[cle]}

    lignes = [{"variante": dite(v), "vers": dite(vers), "decision": None} for v, vers in propositions]
    lignes += [{"variante": dite(v), "vers": vers and dite(vers), "decision": "reunie" if vers else "separee"}
               for v, vers in regroupements.choix.items() if v in effectifs]
    return sorted(lignes, key=lambda li: (-li["variante"]["n"], li["variante"]["cle"]))


@routeur.put("/api/regroupements")
def decider(domaine: Domaine = Body(...), decisions: list[dict] = Body(...), connexion: sqlite3.Connection = Depends(base),
            choix_: sqlite3.Connection = Depends(choisis)):
    """[{variante, vers}] : `vers` la valeur qui représente la variante, null pour les garder séparées ; sans `vers`, la décision est retirée."""
    connues = _ecritures(connexion, choix_, domaine)[3]
    actuels = choix.regroupements(choix_, domaine)
    try:
        for d in decisions:
            variante, vers = d.get("variante"), d.get("vers")
            if not isinstance(variante, str) or not isinstance(vers, str | None):
                raise ValueError("variante et vers : textes attendus")
            if (variante not in connues and variante not in actuels) or (vers is not None and vers not in connues):
                raise LookupError("Écriture inconnue dans la base actuelle")
            actuels[variante] = vers
            if vers is not None and variantes.Regroupements(actuels).suivre(vers) == variante:
                raise ValueError("Ces deux écritures se renverraient l'une à l'autre")
    except (LookupError, ValueError) as erreur:
        raise erreur_requete(erreur) from None
    choix.regrouper(choix_, domaine, [(d["variante"], d["vers"]) for d in decisions if "vers" in d])
    choix.oublier_regroupements(choix_, domaine, [d["variante"] for d in decisions if "vers" not in d])
    return {}
