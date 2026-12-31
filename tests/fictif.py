"""Familles fictives au format GEDCOM : deux branches, Morel et Vasseur, qui se rejoignent par Henri et Jeanne.

Elles couvrent les cas délicats : unions multiples, parent inconnu, implexe, calendriers, identifiants en double, encodages.
Lancé seul, ce fichier réécrit les fichiers d'essai du dossier `exemples/`.
Une personne : (clé, prénoms, nom, sexe, naissance, lieu, décès, plus) ; une union : (père, mère, enfants, date).
"""

import os
from pathlib import Path

LYON, ARRAS, PRIVAS = "Lyon,69000,Rhône,Rhône-Alpes,FRANCE,", "Arras,62000,Pas-de-Calais,Nord-Pas-de-Calais,FRANCE,", "Privas,07000,Ardèche,Rhône-Alpes,FRANCE,"


def _carte(latitude: str, longitude: str) -> list[str]:
    return ["3 MAP", f"4 LATI {latitude}", f"4 LONG {longitude}"]


# Aubenas n'a pas de position ; Privas-le-Vieux est placé sur un homonyme, à Brest
AUBENAS, VIEUX = PRIVAS.replace("Privas,07000", "Aubenas,07200"), PRIVAS.replace("Privas,", "Privas-le-Vieux,")
CRUAS, TOURNON = PRIVAS.replace("Privas,07000", "Cruas,07350"), PRIVAS.replace("Privas,07000", "Tournon,07300")
POSITIONS = {LYON: _carte("N45.75", "E4.85"), ARRAS: _carte("N50.29", "E2.78"), PRIVAS: _carte("N44.73", "E4.60"), CRUAS: _carte("N44.66", "E4.76"),
             TOURNON: _carte("N45.07", "E4.83"), VIEUX: _carte("N48.39", "W4.49")}

# Henri et Jeanne, leurs enfants, le mari de Sophie : connus des deux fichiers
COMMUNS = [
    ("henri", "Henri Louis", "MOREL", "M", "3 MAR 1919", LYON, "5 JUN 1994", "1 OCCU Instituteur"),
    ("jeanne", "Jeanne", "VASSEUR", "F", "11 NOV 1923", ARRAS, "2 FEB 2011", ""),
    ("emile", "Émile", "MOREL", "M", "8 MAY 1948", LYON, "", ""),
    ("sophie", "Sophie", "MOREL", "F", "20 JUL 1976", LYON, "", ""),
    ("paul", "Paul", "PERRIN", "M", "1 JAN 1974", ARRAS, "", ""),
]
UNIONS_COMMUNES = [("henri", "jeanne", ["emile"], "6 SEP 1947"), ("emile", "", ["sophie"], ""), ("paul", "sophie", [], "4 AUG 2001")]

MOREL = COMMUNS + [
    ("auguste", "Auguste", "MOREL", "M", "12 JAN 1888", PRIVAS, "1961", "1 OCCU Cultivateur\n1 NOTE Première ligne\n2 CONT deuxième ligne,\n2 CONC  suite"),
    ("marie", "Marie", "FABRE", "F", "ABT 1892", LYON, "BEF 1976", ""),
    ("rose", "Rose", "BLANC", "F", "", PRIVAS, "", ""),            # première épouse, sans date : estimée
    ("lucien", "Lucien", "MOREL", "M", "7 APR 1911", PRIVAS, "8 APR 1911", ""),
    # implexe : les parents d'Auguste et de Marie ont les mêmes parents (Antoine et Claudine)
    ("pierre", "Pierre", "MOREL", "M", "@#DFRENCH R@ 1 VEND 8", PRIVAS, "", ""),
    ("anne", "Anne", "MOREL", "F", "BET 1801 AND 1805", PRIVAS, "", ""),
    ("antoine", "Antoine", "MOREL", "M", "", "", "", ""),
    ("claudine", "Claudine", "?", "F", "", "", "", ""),
    ("jules", "Jules", "MOREL", "M", "4 MAR 1850", PRIVAS, "", ""),
    ("noemie", "Noémie", "FABRE", "F", "5 MAR 1855", PRIVAS, "", ""),
]
UNIONS_MOREL = UNIONS_COMMUNES + [
    ("auguste", "marie", ["henri"], "2 MAY 1914"), ("auguste", "rose", ["lucien"], "3 MAY 1910"), ("jules", "", ["auguste"], ""),
    ("", "noemie", ["marie"], ""), ("antoine", "claudine", ["pierre", "anne"], "@#DFRENCH R@ 10 BRUM 5"), ("pierre", "", ["jules"], ""),
    ("", "anne", ["noemie"], "")]

# À ajouter à MOREL : assez de communes d'Ardèche pour contredire la position de Privas-le-Vieux
DISPERSES = [("ida", "Ida", "MOREL", "F", "1 JAN 1851", AUBENAS, "", ""), ("leon", "Léon", "MOREL", "M", "1 JAN 1852", VIEUX, "", ""),
             ("nina", "Nina", "MOREL", "F", "1 JAN 1853", CRUAS, "", ""), ("omer", "Omer", "MOREL", "M", "1 JAN 1854", TOURNON, "", "")]

# Un métier écrit au féminin, à regrouper avec celui d'Auguste, et un décès localisé
ECRITURES = [("lea", "Léa", "MOREL", "F", "1 JAN 1856", PRIVAS, "", f"1 OCCU Cultivatrice\n1 DEAT\n2 DATE 3 MAR 1930\n2 PLAC {LYON}")]

VASSEUR = COMMUNS + [
    ("louis", "Louis", "VASSEUR", "M", "9 SEP 1890", ARRAS, "1957", ""),
    ("berthe", "Berthe", "LEMOINE", "F", "1 OCT 1896", ARRAS, "3 MAR 1983", ""),
    ("homonyme", "Auguste", "MOREL", "M", "12 JAN 1838", ARRAS, "1901", ""),  # même nom qu'Auguste, autre personne
    ("odile", "Odile", "LEMOINE", "F", "@#DJULIAN@ 5 OCT 1582", ARRAS, "", ""),
]
UNIONS_VASSEUR = UNIONS_COMMUNES + [("louis", "berthe", ["jeanne"], "")]


def gedcom(personnes: list, unions: list, decalage: int = 0, encodage: str = "UTF-8", version: str = "5.5.1") -> str:
    """Texte GEDCOM ; `decalage` change tous les identifiants, comme un logiciel qui renumérote son export."""
    numero = {p[0]: f"@I{k + 1 + decalage}@" for k, p in enumerate(personnes)}
    lignes = ["0 HEAD", "1 SOUR Essai", "2 VERS 1", "1 GEDC", f"2 VERS {version}", f"1 CHAR {encodage}", "1 PLAC",
              "2 FORM Town, Area code, County, Region, Country, Subdivision"]
    for cle, prenoms, nom, sexe, naissance, lieu, deces, plus in personnes:
        lignes += [f"0 {numero[cle]} INDI", f"1 NAME {prenoms}/{nom}/", f"1 SEX {sexe}"]
        if naissance or lieu:
            lignes += ["1 BIRT", *([f"2 DATE {naissance}"] if naissance else []),
                       *([f"2 PLAC {lieu}", *POSITIONS.get(lieu, ())] if lieu else []), "2 _FNA NO"]
        if deces:
            lignes += ["1 DEAT", f"2 DATE {deces}", "2 SOUR @S1@", "3 PAGE vue 12"]
        lignes += plus.split("\n") if plus else []
    for k, (pere, mere, enfants, date) in enumerate(unions):
        lignes += [f"0 @F{k + 1 + decalage}@ FAM", *([f"1 HUSB {numero[pere]}"] if pere else []), *([f"1 WIFE {numero[mere]}"] if mere else []),
                   *(f"1 CHIL {numero[e]}" for e in enfants), *(["1 MARR", f"2 DATE {date}"] if date else [])]
    return "\n".join([*lignes, "0 @S1@ SOUR", "1 TITL État civil fictif", "0 TRLR", ""])


def ecrire(source, morel: str | None = None, vasseur: str | None = None) -> None:
    _remplacer(source / "MOREL_export.ged", morel or gedcom(MOREL, UNIONS_MOREL), newline="\r\n")
    _remplacer(source / "VASSEUR_export.ged", vasseur or gedcom(VASSEUR, UNIONS_VASSEUR))


def _remplacer(chemin: Path, contenu: str, newline: str | None = None) -> None:
    """Donne toujours une date plus récente. Sur un PC rapide, deux écritures peuvent porter la même (le système la compte par pas de quelques
    millisecondes) ; à taille égale, le serveur croirait alors le fichier inchangé."""
    avant = chemin.stat().st_mtime_ns if chemin.exists() else 0
    chemin.write_text(contenu, encoding="utf-8", newline=newline)
    if chemin.stat().st_mtime_ns <= avant:
        os.utime(chemin, ns=(avant + 10_000_000, avant + 10_000_000))


EXEMPLES = Path(__file__).resolve().parent.parent / "exemples"


def exemples() -> dict[str, str]:
    """Nom → contenu des fichiers livrés pour essayer l'application : lieux à vérifier et écritures à regrouper compris."""
    return {"MOREL_exemple.ged": gedcom(MOREL + DISPERSES + ECRITURES, UNIONS_MOREL), "VASSEUR_exemple.ged": gedcom(VASSEUR, UNIONS_VASSEUR)}


if __name__ == "__main__":
    EXEMPLES.mkdir(exist_ok=True)
    for nom, texte in exemples().items():
        (EXEMPLES / nom).write_text(texte, encoding="utf-8", newline="\n")
