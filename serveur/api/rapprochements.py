"""Routes des fusions : personnes communes proposées, décisions, choix à rattacher après un export renuméroté."""

import json

from fastapi import APIRouter, Body

from gedcom import dates
from importation.moteur import Occupe, moteur
from rapprochement.identite import Identites
from stockage import choix

from .commun import Base, Choix, refus

routeur = APIRouter()


def _resume(connexion, individu: int) -> dict:
    """Une fiche telle que son fichier la donne, pour la comparer à une autre."""
    i = connexion.execute("SELECT id, fichier, xref, nom, prenoms, sexe FROM individus WHERE id = ?", (individu,)).fetchone()

    def nom(numero: int | None) -> str:
        ligne = numero and connexion.execute("SELECT prenoms, nom FROM individus WHERE id = ?", (numero,)).fetchone()
        return " ".join(ligne) if ligne else ""

    faits = {li["type"]: {"date": dates.en_francais(li["date"]) if li["date"] else "", "lieu": li["commune"] or ""} for li in connexion.execute(
        "SELECT type, date, commune FROM evenements LEFT JOIN lieux ON lieux.id = lieu WHERE individu = ? AND type IN ('BIRT', 'BAPM', 'DEAT', 'BURI') "
        "ORDER BY evenements.id DESC", (individu,))}
    parents = connexion.execute("SELECT mari, femme FROM enfants JOIN unions ON unions.id = union_id WHERE individu = ?", (individu,)).fetchone() or ()
    conjoints = [f if m == individu else m for m, f in connexion.execute("SELECT mari, femme FROM unions WHERE ? IN (mari, femme) ORDER BY id", (individu,))]
    return {"individu": i["id"], "fichier": i["fichier"], "ref": f"{i['fichier']}-{i['xref'].strip('@')}", "nom": i["nom"], "prenoms": i["prenoms"],
            "naissance": faits.get("BIRT") or faits.get("BAPM"), "deces": faits.get("DEAT") or faits.get("BURI"),
            "parents": [n for n in map(nom, parents) if n], "conjoints": [n for n in map(nom, conjoints) if n]}


@routeur.get("/api/rapprochements")
def lister(connexion: Base, choix_: Choix):
    """Paires proposées ou déjà tranchées, et choix dont la personne n'a pas été retrouvée avec certitude."""
    designees = {(li["fichier"], li["xref"]): li["id"] for li in choix_.execute("SELECT id, fichier, xref FROM personnes")}
    numero = {(li["fichier"], li["xref"]): li["id"] for li in connexion.execute("SELECT id, fichier, xref FROM individus")} if designees else {}
    individu_de = {r: numero[fiche] for fiche, r in designees.items() if fiche in numero}
    decisions = {tuple(sorted((individu_de[a], individu_de[b]))): meme for a, b, meme in choix.rapprochements(choix_)
                 if a in individu_de and b in individu_de}
    paires = {(li["a"], li["b"]): json.loads(li["motifs"]) for li in connexion.execute("SELECT a, b, motifs FROM communs ORDER BY score DESC, a")}
    for paire in decisions:
        paires.setdefault(paire, [])
    orphelins = []
    for li in connexion.execute("SELECT reference, candidats FROM resolutions WHERE etat = 'douteuse'"):
        designee = choix_.execute("SELECT identite FROM personnes WHERE id = ?", (li["reference"],)).fetchone()
        if designee:
            orphelins.append({"id": li["reference"], "identite": json.loads(designee["identite"]),
                              "candidats": [_resume(connexion, i) for i in json.loads(li["candidats"])]})
    return {"paires": [{"a": _resume(connexion, a), "b": _resume(connexion, b), "motifs": motifs, "meme": decisions.get((a, b))}
                       for (a, b), motifs in paires.items()], "orphelins": orphelins}


@routeur.post("/api/rapprochements")
def decider(connexion: Base, choix_: Choix, decisions: list[dict] = Body(..., embed=True)):
    """[{a, b, meme}] : individus de la base en service ; meme vrai, faux, ou nul pour retirer la décision."""
    with refus(ValueError, Occupe):
        moteur.verifier_libre()
        identites = Identites(connexion, {i for d in decisions for i in (d.get("a"), d.get("b")) if isinstance(i, int)})
        for d in decisions:
            if d.get("a") not in identites.fiches or d.get("b") not in identites.fiches or d["a"] == d["b"] or d.get("meme") not in (True, False, None):
                raise ValueError("Décision invalide")
        with choix_:
            for d in decisions:
                a, b = (choix.designer(choix_, *identites.fiches[i], identites.de(i)) for i in (d["a"], d["b"]))
                choix.decider(choix_, a, b, d["meme"])
    return {}


@routeur.post("/api/rapprochements/appliquer")
def appliquer():
    with refus(ValueError, Occupe):
        moteur.appliquer_choix()
    return {}


@routeur.post("/api/orphelins/{personne}")
def rattacher(personne: int, connexion: Base, choix_: Choix, individu: int | None = Body(..., embed=True)):
    """Rattache le choix à la fiche indiquée, ou l'abandonne (null)."""
    with refus(LookupError, ValueError, Occupe):
        moteur.verifier_libre()
        if individu is None:
            choix.abandonner(choix_, personne)
        else:
            identites = Identites(connexion, {individu})
            if individu not in identites.fiches:
                raise LookupError("Fiche inconnue")
            choix.rattacher(choix_, personne, *identites.fiches[individu], identites.de(individu))
    return {}
