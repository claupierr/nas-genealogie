"""Routes des statistiques : nombres par mesure, toutes les valeurs d'une mesure, personnes que compte un nombre."""

import sqlite3
from collections import Counter
from typing import Literal

from fastapi import APIRouter, Depends, Query

from calculs import variantes
from calculs.statistiques import ASCENDANTS, COUPLES, Critere, Filtre, par_anciennete
from rapprochement.texte import neutraliser
from stockage import choix, consultation

from .commun import CHAMPS_PERSONNE, Sens, base, choisis, erreur_requete, ligne_personne, racine
from .memoire import memoire

routeur = APIRouter()
PAGE = 100  # lignes envoyées à la fois
COMMUNES = 8  # communes associées à un nom
_DOMAINE_DE = {"prenoms": variantes.PRENOMS, "prenoms_tous": variantes.PRENOMS, "transmis": variantes.PRENOMS, "transmis_tous": variantes.PRENOMS,
               "noms": variantes.NOMS, "metiers": variantes.METIERS, "metiers_repris": variantes.METIERS}


def _statistiques(connexion: sqlite3.Connection = Depends(base), choix_: sqlite3.Connection = Depends(choisis)):
    return memoire.statistiques(connexion, choix_)


def _filtre(focus: str | None = None, sens: Sens = ASCENDANTS, de: int | None = None, a: int | None = None, sexe: Literal["F", "M"] | None = None,
            connexion: sqlite3.Connection = Depends(base), choix_: sqlite3.Connection = Depends(choisis)) -> Filtre:
    """focus : personne dont on compte les ascendants ou les descendants ; à défaut, la personne centrale."""
    try:
        return Filtre(consultation.trouver(connexion, focus) if focus else racine(connexion, choix_), sens, de, a, sexe)
    except LookupError as erreur:
        raise erreur_requete(erreur) from None


def _connue(statistiques, mesure: str) -> str:
    if mesure not in statistiques.mesures:
        raise erreur_requete(LookupError(f"Statistique inconnue : {mesure}"))
    return mesure


@routeur.get("/api/statistiques")
def lire(mesure: list[str] = Query(...), statistiques=Depends(_statistiques), filtre: Filtre = Depends(_filtre)):
    """Nombres de chaque mesure demandée, `personnes` retenues en tout, et la personne dont c'est la lignée."""
    return {"focus": {c: statistiques.personnes[filtre.focus][c] for c in CHAMPS_PERSONNE}, "personnes": len(statistiques.retenues(filtre)),
            "mesures": {nom: statistiques.chiffres(_connue(statistiques, nom), filtre) for nom in mesure}}


@routeur.get("/api/statistiques/valeurs")
def lire_valeurs(mesure: str, q: str = "", tri: Literal["nombre", "anciennete"] = "nombre", debut: int = Query(0, ge=0),
                 statistiques=Depends(_statistiques), filtre: Filtre = Depends(_filtre)):
    """Valeurs d'une mesure, par pages. `q` : début d'un mot de la valeur. `tri=anciennete` : noms dans l'ordre de leur première apparition."""
    lignes, cherche = statistiques.valeurs(_connue(statistiques, mesure), filtre), neutraliser(q)
    if cherche:
        lignes = [li for li in lignes if f" {cherche}" in f" {neutraliser(li['libelle'])}"]
    if tri == "anciennete" and mesure == variantes.NOMS:
        lignes = par_anciennete(lignes)
    return {"total": len(lignes), "lignes": lignes[debut:debut + PAGE]}


@routeur.get("/api/statistiques/liste")
def lister(mesure: str, cle: str | None = None, tranche: int | None = None, commune: str | None = None, ensemble: bool = False, debut: int = Query(0, ge=0),
           statistiques=Depends(_statistiques), filtre: Filtre = Depends(_filtre), choix_: sqlite3.Connection = Depends(choisis)):
    """Personnes (ou couples) que compte un nombre, par pages ; avec la première, leur évolution, et pour un nom ses communes."""
    _connue(statistiques, mesure)
    trouves = statistiques.lister(mesure, filtre, Critere(cle, tranche, commune, ensemble))
    personnes, couples = statistiques.personnes, statistiques.graphe.couples if mesure == COUPLES else None
    page = [[p for p in (couples[e].pere, couples[e].mere) if p] if couples else [p] for e, p in trouves[debut:debut + PAGE]]
    reponse = {"total": len(trouves), "champs_personne": CHAMPS_PERSONNE, "lignes": [[ligne_personne(personnes[p]) for p in ligne] for ligne in page]}
    if debut:
        return reponse
    periodes = statistiques.tranches(mesure)
    tous = trouves if tranche is None else statistiques.lister(mesure, filtre, Critere(cle, None, commune, ensemble))
    reponse["evolution"] = sorted(Counter(periodes[e] for e, _ in tous if e in periodes).items())
    if cle is not None:
        reponse |= statistiques.libelle(mesure, cle)
        if mesure in _DOMAINE_DE:
            regroupements = variantes.Regroupements(choix.regroupements(choix_, _DOMAINE_DE[mesure]))
            reponse["variantes"] = [statistiques.libelle(mesure, v)["libelle"] for v in regroupements.choix if v != cle and regroupements.suivre(v) == cle]
    if commune is not None:
        reponse["commune"] = statistiques.libelle("communes_naissance", commune)["libelle"]
    if mesure == variantes.NOMS and cle is not None:
        lieux = statistiques.mesures["communes_naissance"].valeurs
        communes = Counter(lieux[p][0] for _, p in trouves if p in lieux)
        reponse["communes"] = [{**statistiques.libelle("communes_naissance", c), "n": n} for c, n in sorted(communes.items(), key=lambda e: (-e[1], e[0]))[:COMMUNES]]
    return reponse
