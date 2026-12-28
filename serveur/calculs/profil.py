"""Ce qui colore une personne dans l'arbre et la constellation, en plus de son état civil : tiré des mesures des statistiques."""

from .statistiques import ACTIVITE, COUPLES, Mesure

CHAMPS = ("metier", "domaine", "duree", "mariage", "enfants")


def decrire(mesures: dict[str, Mesure], unions: dict[int, list[int]], personne: int) -> list:
    """Dans l'ordre de CHAMPS, None pour l'inconnu : premier métier et son domaine, âges au décès et au premier mariage, enfants de l'union qui en a le plus."""
    metiers, enfants = mesures["metiers"], mesures[COUPLES].nombres
    metier, domaine = (mesures[m].valeurs.get(personne, (None,))[0] for m in ("metiers", ACTIVITE))
    return [metiers.libelles.get(metier), domaine, mesures["vies"].nombres.get(personne), mesures["mariages"].nombres.get(personne),
            max((enfants[c] for c in unions.get(personne, ()) if c in enfants), default=None)]
