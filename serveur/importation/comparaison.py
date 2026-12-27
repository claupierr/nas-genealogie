"""Ce qui change d'une base à la suivante : personnes ajoutées, modifiées, disparues. Une simple renumérotation ne compte pas."""

from collections import Counter

SEUIL_DISPARITION = 0.10  # au-delà, l'export est probablement incomplet : confirmation demandée


def _fiches(connexion, fichier: int) -> dict[str, tuple]:
    """xref → (nom, prénoms, naissance), empreinte du contenu."""
    return {xref: ((nom, prenoms, naissance), empreinte) for xref, nom, prenoms, naissance, empreinte in connexion.execute(
        "SELECT xref, nom, prenoms, (SELECT date FROM evenements WHERE individu = individus.id AND type IN ('BIRT', 'BAPM') AND date <> '' "
        "ORDER BY type = 'BAPM' LIMIT 1), empreinte FROM individus WHERE fichier = ?", (fichier,))}


def comparer(ancienne, nouvelle) -> list[dict]:
    """Bilan par fichier présent dans l'une ou l'autre base."""
    noms = {f: nom for base in (ancienne, nouvelle) for f, nom in base.execute("SELECT id, nom FROM fichiers")}
    return [{"fichier": f, "nom": nom, **_bilan(_fiches(ancienne, f), _fiches(nouvelle, f))} for f, nom in sorted(noms.items())]


def _bilan(avant: dict, apres: dict) -> dict:
    modifiees = identiques = 0
    reste_avant, reste_apres = [], []
    for xref, (identite, empreinte) in avant.items():
        autre = apres.get(xref)
        # même identifiant : même fiche si au moins le nom complet ou la naissance n'a pas bougé
        if autre and (autre[0][:2] == identite[:2] or (identite[2] and autre[0][2] == identite[2])):
            identiques += autre[1] == empreinte
            modifiees += autre[1] != empreinte
        else:
            reste_avant.append((identite, empreinte))
            if autre:
                reste_apres.append(autre)
    reste_apres += [fiche for xref, fiche in apres.items() if xref not in avant]
    # fiches renumérotées : d'abord même contenu, puis même identité
    for rang in (1, 0):
        libres = Counter(fiche[rang] for fiche in reste_apres)
        restantes, prises = [], Counter()
        for fiche in reste_avant:
            if libres[fiche[rang]] > prises[fiche[rang]]:
                prises[fiche[rang]] += 1
                identiques += rang == 1
                modifiees += rang == 0
            else:
                restantes.append(fiche)
        reste_avant, suivantes = restantes, []
        for fiche in reste_apres:
            if prises[fiche[rang]]:
                prises[fiche[rang]] -= 1
            else:
                suivantes.append(fiche)
        reste_apres = suivantes
    return {"avant": len(avant), "apres": len(apres), "ajoutees": len(reste_apres), "modifiees": modifiees, "disparues": len(reste_avant),
            "suspect": bool(avant) and bool(apres) and len(reste_avant) > SEUIL_DISPARITION * len(avant)}
