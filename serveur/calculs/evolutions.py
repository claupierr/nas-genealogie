"""Évolutions par pas de 25 ans : valeur centrale et étendue habituelle d'un âge ou d'un nombre d'enfants, part des enfants morts en bas âge,
part de chaque domaine d'activité."""

from collections import Counter

ADULTE = 5             # ans : un décès plus tôt relève de la mortalité infantile, et ne compte pas dans l'âge au décès
MORT, SURVIE = "mort", "survie"
_ASSEZ = 5             # valeurs, dans une période, pour en dire l'étendue
_ECART_SUR = 10        # années entre deux dates peu précises : au-delà, l'enfant a dépassé ADULTE quoi qu'il en soit
_BAS, _HAUT = 15, 85   # centiles


def centile(valeurs: list[int], rang: int) -> int:
    """valeurs : triées, au moins une."""
    return valeurs[min(len(valeurs) - 1, len(valeurs) * rang // 100)]


def decrire(valeurs: dict[int, list[int]]) -> list[dict]:
    """Période → valeurs. `bas` et `haut` : les 70 % du milieu s'y trouvent ; None si les valeurs sont trop peu nombreuses."""
    points = []
    for tranche, siennes in sorted(valeurs.items()):
        siennes = sorted(siennes)
        assez = len(siennes) >= _ASSEZ
        points.append({"tranche": tranche, "n": len(siennes), "valeur": centile(siennes, 50),
                       "bas": centile(siennes, _BAS) if assez else None, "haut": centile(siennes, _HAUT) if assez else None})
    return points


def taux(sorts: dict[int, list[str]]) -> list[dict]:
    """Période → sort de chaque enfant. `valeur` : part, en %, de ceux qui sont morts en bas âge."""
    return [{"tranche": t, "n": len(siens), "valeur": round(100 * siens.count(MORT) / len(siens), 1), "bas": None, "haut": None} for t, siens in sorted(sorts.items())]


def repartir(valeurs: dict[int, list[str]]) -> list[dict]:
    """Période → une valeur par personne. `parts` : combien ont chacune ; leur somme est `n`."""
    return [{"tranche": t, "n": len(siennes), "parts": dict(Counter(siennes))} for t, siennes in sorted(valeurs.items())]


def sort(age: int | None, naissance: int | None, deces: int | None, preuve: bool) -> str | None:
    """Ce qu'est devenu un enfant, ou None si l'on n'en sait rien. preuve : une union, un enfant, ou en vie assez longtemps après sa naissance."""
    if age is not None:
        return MORT if age < ADULTE else SURVIE
    if preuve or naissance is not None and deces is not None and deces - naissance >= _ECART_SUR:
        return SURVIE
    return None
