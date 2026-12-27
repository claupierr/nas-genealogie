"""Découpage d'un texte GEDCOM en enregistrements, un par un (un fichier de 2 millions de lignes ne tient pas en arbre en mémoire).

Analyseur maison : ged4py n'annonce pas la version 7.0 et prend environ 4 minutes par fichier sur `nas`.
Un nœud est une liste [étiquette, valeur, enfants].
"""

import io
from collections.abc import Iterator
from typing import NamedTuple


class ErreurGedcom(Exception):
    """Fichier inutilisable ; le message est montré tel quel à l'utilisateur."""


class Enregistrement(NamedTuple):
    xref: str
    etiquette: str
    valeur: str
    enfants: list


LIGNES_ABIMEES_MAX = 0.01  # au-delà de cette part de lignes illisibles, le fichier est refusé


def enregistrements(texte: str, avertir) -> Iterator[Enregistrement]:
    """Enregistrements de niveau 0. `avertir(message)` reçoit les défauts tolérés ; un fichier abîmé lève ErreurGedcom."""
    pile: list[list] = []
    racine = None
    premiere = derniere = None
    abimees = numero = 0
    for numero, ligne in enumerate(io.StringIO(texte, newline=None), 1):
        ligne = ligne.rstrip("\n").lstrip(" \t\ufeff")
        if not ligne:
            continue
        morceaux = ligne.split(" ", 2)
        niveau = int(morceaux[0]) if morceaux[0].isdecimal() and len(morceaux) > 1 else -1
        if niveau < 0 or niveau > len(pile):  # ligne coupée par un logiciel fautif : rattachée à la valeur précédente
            abimees += 1
            if pile:
                pile[-1][1] += "\n" + ligne
            continue
        xref = ""
        if morceaux[1][:1] == "@" and len(morceaux) == 3:
            xref = morceaux[1]
            etiquette, _, valeur = morceaux[2].partition(" ")
        else:
            etiquette, valeur = morceaux[1], morceaux[2] if len(morceaux) == 3 else ""
        if valeur[:2] == "@@":
            valeur = valeur[1:]
        if niveau == 0:
            if racine:
                yield Enregistrement(racine[0], *racine[1])
            noeud = [etiquette, valeur, []]
            racine = (xref, noeud)  # la valeur peut encore grandir (CONT, CONC) : lue à la fin de l'enregistrement
            premiere = premiere or etiquette
            derniere = etiquette
            pile = [noeud]
            continue
        parent = pile[niveau - 1]
        if etiquette == "CONT":
            parent[1] += "\n" + valeur
            del pile[niveau:]
        elif etiquette == "CONC":
            parent[1] += valeur
            del pile[niveau:]
        else:
            noeud = [etiquette, valeur, []]
            parent[2].append(noeud)
            pile[niveau:] = [noeud]
    if racine:
        yield Enregistrement(racine[0], *racine[1])
    if premiere != "HEAD":
        raise ErreurGedcom("ce n'est pas un fichier GEDCOM (en-tête « 0 HEAD » absent)")
    if derniere != "TRLR":
        raise ErreurGedcom("fichier incomplet : la ligne de fin « 0 TRLR » manque, l'export a sans doute été interrompu")
    if abimees:
        if abimees > numero * LIGNES_ABIMEES_MAX:
            raise ErreurGedcom(f"fichier abîmé : {abimees} lignes illisibles sur {numero}")
        avertir(f"{abimees} lignes sans niveau, rattachées à la ligne précédente")


def enfant(enfants: list, etiquette: str):
    return next((e for e in enfants if e[0] == etiquette), None)


def valeur(enfants: list, etiquette: str) -> str:
    trouve = enfant(enfants, etiquette)
    return trouve[1].strip() if trouve else ""
