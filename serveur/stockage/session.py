"""Session : ce que l'utilisateur regarde et comment, retrouvé sur chacun de ses appareils.

Un seul réglage, `session`, dans les choix de l'utilisateur. Une valeur est un texte, celui du paramètre du même nom dans l'adresse des pages
(web/js/noyau/adresse.js), un nombre borné, ou rien.
"""

import re

from .choix import ecrire_reglage, lire_reglage

_ANNEE = r"tout|\d{1,4}"  # « tout » : aucune limite de ce côté
_TEXTES = {cle: re.compile(motif) for cle, motif in {
    "personne": r"\d{1,9}-[^\s@]{1,40}", "sens": "ascendants|descendants", "de": _ANNEE, "a": _ANNEE, "barre_de": _ANNEE, "barre_a": _ANNEE,
    "branche": r"\d{1,4}", "sexe": "F|M", "perimetre": "directe|famille|tous", "mode": "points", "prenoms": "tous"}.items()}
_DEFAUT = {"de": "1850"}


def _valide(cle: str, valeur) -> bool:
    return valeur is None or isinstance(valeur, str) and bool(_TEXTES[cle].fullmatch(valeur))


def lire(connexion) -> dict:
    return {**_DEFAUT, **{c: v for c, v in (lire_reglage(connexion, "session") or {}).items() if c in _TEXTES and _valide(c, v)}}


def modifier(connexion, changements: dict) -> dict:
    """Une valeur invalide est laissée de côté sans refuser les autres : elle vient d'une adresse écrite à la main."""
    if inconnues := set(changements) - set(_TEXTES):
        raise ValueError(f"Session, clé inconnue : {', '.join(sorted(inconnues))}")
    with connexion:
        connexion.execute("BEGIN IMMEDIATE")  # lire puis écrire : deux appareils peuvent changer deux clés en même temps
        ecrire_reglage(connexion, "session", {**lire(connexion), **{c: v for c, v in changements.items() if _valide(c, v)}})
    return lire(connexion)
