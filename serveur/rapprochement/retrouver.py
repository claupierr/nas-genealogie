"""Retrouver, dans une nouvelle base, les personnes désignées par les choix de l'utilisateur, même si l'export les a renumérotées."""

from collections import defaultdict
from typing import NamedTuple

from .identite import Identites, comparer

SCORE_MEME_XREF = 4   # même identifiant et identité compatible
SCORE_AUTRE_XREF = 6  # autre identifiant : il faut davantage qu'un nom
MARGE = 2             # avance exigée sur le deuxième candidat


class Resolution(NamedTuple):
    individu: int | None
    etat: str  # sure, douteuse (à soumettre), absente (son fichier n'est pas dans la base)
    candidats: list[int]


def retrouver(identites: Identites, designees: list[dict]) -> dict[int, Resolution]:
    if not designees:
        return {}
    par_xref = {fiche: i for i, fiche in identites.fiches.items()}
    fichiers = {fichier for fichier, _ in par_xref}
    par_nom, par_naissance = defaultdict(list), defaultdict(list)
    for i, (nom, prenoms, _) in identites.noms.items():
        fichier = identites.fiches[i][0]
        par_nom[fichier, nom, prenoms].append(i)
        naissance = identites.dates.get(i, {}).get("BIRT") or identites.dates.get(i, {}).get("BAPM")
        if naissance:
            par_naissance[fichier, *naissance].append(i)
    resultat = {}
    for d in designees:
        if d["fichier"] not in fichiers:
            resultat[d["id"]] = Resolution(None, "absente", [])
            continue
        identite, meme_fiche = d["identite"], par_xref.get((d["fichier"], d["xref"].partition(" ")[0]))
        possibles = {*par_nom[d["fichier"], identite["nom"], identite["prenoms"]], *([meme_fiche] if meme_fiche else ())}
        if identite["naissance"]:
            possibles.update(par_naissance[d["fichier"], *identite["naissance"]])
        notes = []
        for i in possibles:
            comparaison = comparer(identite, identites.de(i))
            if comparaison:
                notes.append((comparaison.score + (1 if i == meme_fiche else 0), i))
        notes.sort(key=lambda n: (-n[0], n[1]))
        resultat[d["id"]] = _trancher(notes, meme_fiche)
    return resultat


def _trancher(notes: list[tuple[int, int]], meme_fiche: int | None) -> Resolution:
    if notes:
        score, meilleur = notes[0]
        # à identités égales, le même identifiant départage (le point de plus donné ci-dessus)
        avance = score - notes[1][0] if len(notes) > 1 else MARGE
        if meilleur == meme_fiche and score > SCORE_MEME_XREF and avance >= 1:
            return Resolution(meilleur, "sure", [])
        if score >= SCORE_AUTRE_XREF and avance >= MARGE:
            return Resolution(meilleur, "sure", [])
    return Resolution(None, "douteuse", [i for score, i in notes[:5] if score > 0])
