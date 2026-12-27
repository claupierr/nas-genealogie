"""Début et fin de chaque vie, connus ou estimés."""

from statistics import median
from typing import NamedTuple


class Vie(NamedTuple):
    debut: int
    fin: int        # décès, connu ou estimé ; année en cours pour un vivant


def situer(personnes: dict[int, dict], graphe, annee: int) -> dict[int, Vie]:
    """personnes : id → {naissance, signe_naissance, deces, vivant}. Une personne sans naissance, même estimée, n'est pas située.
    Sans décès connu, la durée de vie médiane de la base, mais pas avant la naissance du dernier enfant."""
    durees = [d["deces"] - d["naissance"] for d in personnes.values()
              if d["deces"] is not None and d["naissance"] is not None and d["signe_naissance"] != "est" and 0 <= d["deces"] - d["naissance"] <= 110]
    duree = round(median(durees)) if durees else 60
    vies = {}
    for p, d in personnes.items():
        debut = d["naissance"]
        if debut is None:
            continue
        if d["vivant"]:
            fin = annee
        elif d["deces"] is not None:
            fin = d["deces"]
        else:
            fin = max([debut + duree, *(n for e in graphe.enfants(p) if (n := personnes[e]["naissance"]) is not None)])
        vies[p] = Vie(debut, max(debut, min(fin, annee)))
    return vies
