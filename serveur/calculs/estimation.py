"""Années de naissance estimées des personnes sans date, de proche en proche, avec les écarts moyens observés dans la base.

Ordre : mariage, puis enfants, parents, fratrie et conjoint. (Le baptême sert déjà de date, voir `reunion`.) Une estimation respecte les
bornes connues et reste cohérente avec les parents et les enfants. Elle sert au dessin et au statut « vivant présumé », jamais aux statistiques.
"""

from collections import defaultdict
from statistics import median

AGE_PARENT_MINIMUM = 13
ECARTS_DEFAUT = {"mariage_M": 27, "mariage_F": 24, "pere": 32, "mere": 29}  # base trop petite pour mesurer


def _mediane(valeurs: list[int], defaut: int) -> int:
    return round(median(valeurs)) if len(valeurs) >= 10 else defaut


def estimer(personnes: dict[int, dict], couples: list[tuple], enfants: dict[int, list[int]]) -> dict[int, int]:
    """personnes : id → {sexe, naissance, signe_naissance, deces, signe_deces} ; couples : (id, père, mère, année) ;
    enfants : couple → personnes. Renvoie l'année estimée de chaque personne qu'on peut situer."""
    sures = {p: d["naissance"] for p, d in personnes.items() if d["naissance"] is not None and d["signe_naissance"] not in ("av", "ap")}
    parents: dict[int, set] = defaultdict(set)
    descendants: dict[int, set] = defaultdict(set)
    fratrie: dict[int, list] = defaultdict(list)
    conjoints: dict[int, set] = defaultdict(set)
    mariages: dict[int, list] = defaultdict(list)
    ages = defaultdict(list)
    for couple, pere, mere, annee in couples:
        if pere and mere:
            conjoints[pere].add(mere)
            conjoints[mere].add(pere)
        for parent, role, sexe in ((pere, "pere", "M"), (mere, "mere", "F")):
            if not parent:
                continue
            if annee:
                mariages[parent].append(annee)
                if parent in sures and 12 <= annee - sures[parent] <= 60:
                    ages[f"mariage_{sexe}"].append(annee - sures[parent])
            for e in enfants.get(couple, ()):
                parents[e].add(parent)
                descendants[parent].add(e)
                if parent in sures and e in sures and AGE_PARENT_MINIMUM <= sures[e] - sures[parent] <= 70:
                    ages[role].append(sures[e] - sures[parent])
        for e in enfants.get(couple, ()):
            fratrie[e].append(couple)
    ecart = {nom: _mediane(ages[nom], defaut) for nom, defaut in ECARTS_DEFAUT.items()}
    connues = dict(sures)

    def borner(p: int, annee: int) -> int:
        fiche = personnes[p]
        hautes = [connues[e] - AGE_PARENT_MINIMUM for e in descendants[p] if e in connues] + [m - AGE_PARENT_MINIMUM for m in mariages[p]]
        basses = [connues[x] + AGE_PARENT_MINIMUM for x in parents[p] if x in connues]
        if fiche["deces"] is not None and fiche["signe_deces"] != "ap":
            hautes.append(fiche["deces"])
        if fiche["signe_naissance"] == "av":
            hautes.append(fiche["naissance"])
        elif fiche["signe_naissance"] == "ap":
            basses.append(fiche["naissance"])
        if basses:
            annee = max(annee, *basses)
        return min(annee, *hautes) if hautes else annee

    def proposer(p: int) -> int | None:
        sexe = personnes[p]["sexe"] or "M"
        if mariages[p]:
            return min(mariages[p]) - ecart[f"mariage_{sexe}"]
        nes = [connues[e] for e in descendants[p] if e in connues]
        if nes:
            return round(median(nes)) - ecart["mere" if sexe == "F" else "pere"]
        des = [connues[x] + ecart["mere" if personnes[x]["sexe"] == "F" else "pere"] for x in parents[p] if x in connues]
        if des:
            return round(sum(des) / len(des))
        proches = [connues[f] for c in fratrie[p] for f in enfants[c] if f != p and f in connues] or \
                  [connues[c] for c in conjoints[p] if c in connues]
        return round(median(proches)) if proches else None

    a_faire = [p for p in personnes if p not in connues]
    while a_faire:  # une vague ne s'appuie que sur les précédentes : le résultat ne dépend pas de l'ordre de lecture
        vague = {p: borner(p, annee) for p in a_faire if (annee := proposer(p)) is not None}
        if not vague:
            break
        connues.update(vague)
        a_faire = [p for p in a_faire if p not in vague]
    for p in a_faire:  # seule borne connue, faute de parent situé : naissance « avant » ou « après », ou décès
        fiche = personnes[p]
        if fiche["naissance"] is not None:
            connues[p] = fiche["naissance"]
    return {p: annee for p, annee in connues.items() if p not in sures}
