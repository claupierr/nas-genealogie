"""Session : ce que l'utilisateur regarde et comment, retrouvé sur chacun de ses appareils.

Un seul réglage, `session`, dans les choix de l'utilisateur. Une valeur est un texte, celui du paramètre du même nom dans l'adresse des pages
(web/js/noyau/adresse.js), un nombre borné, ou rien.
"""

import re

from .choix import ecrire_reglage, lire_reglage

_ANNEE = r"tout|\d{1,4}"  # « tout » : aucune limite de ce côté
_TEXTES = {cle: re.compile(motif) for cle, motif in {
    "personne": r"\d{1,9}-[^\s@]{1,40}", "sens": "ascendants|descendants", "de": _ANNEE, "a": _ANNEE, "barre_de": _ANNEE, "barre_a": _ANNEE,
    "branche": r"\d{1,4}", "sexe": "F|M", "perimetre": "directe|famille|tous|ascendants|descendants", "mode": "points", "faits": "naissance|deces", "prenoms": "tous",
    "coloration": "branche|generation|domaine|duree|mariage|enfants", "degrade": "ylorrd|jet|pubu|ylgn|oranges", "palette": "jet|paired|set1"}.items()}
# Réglages des dessins, avec leurs bornes : bulles et traits de la constellation (taille à l'échelle 1, épaisseur en pixels), sa rotation en degrés ;
# cercles de la carte et distance où deux lieux n'en font qu'un, en pixels
_NOMBRES = {"bulle_min": (2, 60), "bulle_max": (8, 240), "trait_min": (0.5, 10), "trait_max": (1, 25), "rotation": (-180, 180),
            "cercle_min": (3, 20), "cercle_max": (10, 120), "regroupement": (5, 120)}
_CLES = {*_TEXTES, *_NOMBRES}
_DEFAUT = {"de": "1850"}


def _valide(cle: str, valeur) -> bool:
    if valeur is None:
        return True
    if cle in _NOMBRES:
        return type(valeur) in (int, float) and _NOMBRES[cle][0] <= valeur <= _NOMBRES[cle][1]
    return isinstance(valeur, str) and bool(_TEXTES[cle].fullmatch(valeur))


def lire(connexion) -> dict:
    return {**_DEFAUT, **{c: v for c, v in (lire_reglage(connexion, "session") or {}).items() if c in _CLES and _valide(c, v)}}


def modifier(connexion, changements: dict) -> dict:
    """Une valeur invalide est laissée de côté sans refuser les autres : elle vient d'une adresse écrite à la main."""
    if inconnues := set(changements) - _CLES:
        raise ValueError(f"Session, clé inconnue : {', '.join(sorted(inconnues))}")
    with connexion:
        connexion.execute("BEGIN IMMEDIATE")  # lire puis écrire : deux appareils peuvent changer deux clés en même temps
        ecrire_reglage(connexion, "session", {**lire(connexion), **{c: v for c, v in changements.items() if _valide(c, v)}})
    return lire(connexion)
