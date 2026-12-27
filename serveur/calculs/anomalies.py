"""Incohérences à vérifier dans le logiciel de généalogie : signalées, jamais corrigées."""

from .branches import boucles

AGE_MAXIMUM, PARENT_MINIMUM, MERE_MAXIMUM, PERE_MAXIMUM = 105, 12, 55, 80


def relever(personnes: dict[int, dict], parents: dict[int, set]) -> list[tuple[str, int, str]]:
    """(type, personne, précision). Seules les années connues comptent : ni estimations, ni « avant » ou « après »."""
    trouvees = [("Boucle", p, "ancêtre d'elle-même") for p in sorted(boucles(parents))]

    def sure(p: int, champ: str) -> int | None:
        d = personnes[p]
        return None if d[f"signe_{champ}"] in ("av", "ap") else d[champ]

    for p in personnes:
        ne, mort = sure(p, "naissance"), sure(p, "deces")
        if ne is not None and mort is not None:
            if mort < ne:
                trouvees.append(("Décès avant la naissance", p, f"{ne}, {mort}"))
            elif mort - ne > AGE_MAXIMUM:
                trouvees.append((f"Plus de {AGE_MAXIMUM} ans", p, f"{mort - ne} ans"))
        for parent in parents.get(p, ()):
            ne_parent = sure(parent, "naissance")
            if ne is None or ne_parent is None:
                continue
            age = ne - ne_parent
            if age < PARENT_MINIMUM:
                trouvees.append((f"Parent de moins de {PARENT_MINIMUM} ans", parent, f"{age} ans à la naissance d'un enfant"))
            elif age > (MERE_MAXIMUM if personnes[parent]["sexe"] == "F" else PERE_MAXIMUM):
                trouvees.append(("Parent très âgé", parent, f"{age} ans à la naissance d'un enfant"))
    return trouvees
