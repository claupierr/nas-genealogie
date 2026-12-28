"""Statistiques d'une lignée : compter et lister partent des mêmes éléments, si bien qu'un nombre affiché est toujours la longueur de la liste
qu'il ouvre. Ce qui est compté : `mesures`.
"""

from collections import Counter, defaultdict
from typing import NamedTuple

from . import evolutions, variantes
from .mesures import COUPLES, MORTALITE, SITUEES, Mesure

ANS_PAR_TRANCHE = 25
LIGNES = 50             # par mesure ; la suite se demande
CHIFFRES_GARDES = 500   # mesures filtrées gardées en mémoire
ASCENDANTS, DESCENDANTS = "ascendants", "descendants"


class Filtre(NamedTuple):
    focus: int
    sens: str = ASCENDANTS
    de: int | None = None
    a: int | None = None
    sexe: str | None = None


def retenir(personnes: dict[int, dict], vies: dict, graphe, filtre: Filtre, fratries: bool = False) -> set[int]:
    """Les ascendants ou les descendants de la personne, sans elle ; `fratries` : les frères et sœurs de ces ascendants, à leur place. Mêmes règles que
    web/js/donnees/filtres.js : la période est celle où la personne a vécu."""
    lignee = graphe.seuls(filtre.focus, filtre.sens == ASCENDANTS)
    gardees = set()
    for p in graphe.freres_et_soeurs(lignee) - {filtre.focus} if fratries and filtre.sens == ASCENDANTS else lignee:
        if filtre.sexe and personnes[p]["sexe"] != filtre.sexe:
            continue
        if filtre.de is not None or filtre.a is not None:
            vie = vies.get(p)
            if not vie or filtre.a is not None and vie.debut > filtre.a or filtre.de is not None and vie.fin < filtre.de:
                continue
        gardees.add(p)
    return gardees


class Critere(NamedTuple):
    """Ce qu'ouvre un nombre : une valeur, une période, et pour un nom une commune de naissance. Sans rien : tous les éléments renseignés."""
    cle: str | None = None
    tranche: int | None = None
    commune: str | None = None
    base: bool = False  # tous les éléments concernés, renseignés ou non


def _periode(annee: int) -> int:
    return annee // ANS_PAR_TRANCHE * ANS_PAR_TRANCHE


def par_anciennete(lignes: list[dict]) -> list[dict]:
    """Noms dans l'ordre de leur première apparition ; ceux qui n'ont aucune date à la fin."""
    return sorted(lignes, key=lambda li: li["depuis"] or (9999, ""))


class Statistiques:
    def __init__(self, personnes: dict[int, dict], graphe, vies: dict, mesures: dict[str, Mesure]):
        self.personnes, self.graphe, self.vies, self.mesures = personnes, graphe, vies, mesures
        tranche = {champ: {p: _periode(d[champ]) for p, d in personnes.items() if d[champ] is not None and d[f"signe_{champ}"] in SITUEES} for champ in ("naissance", "deces")}
        self._nes = tranche["naissance"]
        self._tranches = {nom: tranche["deces" if m.au_deces else "naissance"] if m.annees is None else {e: _periode(a) for e, a in m.annees.items()} for nom, m in mesures.items()}
        self._chiffres: dict[tuple[str, Filtre], dict] = {}
        self._retenues: dict[tuple[Filtre, bool], set[int]] = {}

    def retenues(self, filtre: Filtre, fratries: bool = False) -> set[int]:
        """Celles du dernier filtre sont gardées : une page demande ses mesures une à une."""
        cle = filtre, fratries
        if cle not in self._retenues:
            self._retenues = {c: r for c, r in self._retenues.items() if c[0] == filtre} | {cle: retenir(self.personnes, self.vies, self.graphe, filtre, fratries)}
        return self._retenues[cle]

    def chiffres(self, nom: str, filtre: Filtre) -> dict:
        cle = nom, filtre
        if cle not in self._chiffres:
            if len(self._chiffres) >= CHIFFRES_GARDES:
                self._chiffres.clear()
            self._chiffres[cle] = self._compter(nom, filtre)
        return self._chiffres[cle]

    def _elements(self, nom: str, filtre: Filtre, base: bool = False) -> list[tuple[int, int]]:
        """(élément, personne qui le représente). Un couple est représenté par le premier des deux que les filtres retiennent. La période d'un âge ou d'un
        nombre d'enfants est celle du décès, du mariage… : sans cela, les enfants morts juste avant elle manqueraient, mais pas leurs frères survivants."""
        mesure, retenues = self.mesures[nom], self.retenues(filtre, nom == MORTALITE)
        candidats = mesure.valeurs if not base else retenues if mesure.base is None else mesure.base
        if nom == COUPLES:
            couples = self.graphe.couples
            porteurs = ((c, next((p for p in (couples[c].pere, couples[c].mere) if p in retenues), None)) for c in candidats)
            trouves = [(c, p) for c, p in porteurs if p]
        else:
            trouves = [(p, p) for p in candidats if p in retenues]
        if mesure.annees is None or filtre.de is None and filtre.a is None:
            return trouves
        de, a = filtre.de or 0, filtre.a or 9999
        return [(e, p) for e, p in trouves if (de <= mesure.annees[e] <= a if e in mesure.annees else base)]

    def tranches(self, nom: str) -> dict[int, int]:
        """Élément → première année de sa période, si sa date est assez sûre."""
        return self._tranches[nom]

    def libelle(self, nom: str, cle: str) -> dict:
        mesure = self.mesures[nom]
        return {"cle": cle, "libelle": mesure.libelles.get(cle, cle), "precision": mesure.precisions.get(cle, "")}

    def _compter(self, nom: str, filtre: Filtre) -> dict:
        mesure, personnes, elements = self.mesures[nom], self.personnes, self._elements(nom, filtre)
        resultat = {"connus": len(elements), "base": len(self._elements(nom, filtre, base=True)),
                    "differents": len({c for e, _ in elements for c in mesure.valeurs[e]}), "sections": []}
        for sexe in ("F", "M") if mesure.par_sexe else (None,):
            siens = [(e, p) for e, p in elements if personnes[p]["sexe"] == sexe] if sexe else elements
            if siens or not sexe:
                lignes = self._classer(nom, siens)
                section = {"sexe": sexe, "lignes": lignes[:LIGNES]}
                if nom == variantes.NOMS:
                    section["anciennete"] = par_anciennete(lignes)[:LIGNES]
                if mesure.par_periode:
                    section["periodes"] = self._periodes(nom, siens)
                resultat["sections"].append(section)
        if mesure.nombres:
            resultat["moities"] = {s or "tous": evolutions.centile(valeurs, 50) for s in ("F", "M", None)
                                   if (valeurs := sorted(mesure.nombres[e] for e, p in elements if s is None or personnes[p]["sexe"] == s))}
        if mesure.annees is not None or mesure.en_parts:
            resultat["evolution"] = self._evolution(nom, elements)
        return resultat

    def _evolution(self, nom: str, elements: list[tuple[int, int]]) -> list[dict]:
        mesure, tranches, par_tranche = self.mesures[nom], self._tranches[nom], defaultdict(list)
        for e, _ in elements:
            if e in tranches:
                par_tranche[tranches[e]].append(mesure.nombres[e] if mesure.nombres else mesure.valeurs[e][0])
        return (evolutions.decrire if mesure.nombres else evolutions.repartir if mesure.en_parts else evolutions.taux)(par_tranche)

    def valeurs(self, nom: str, filtre: Filtre) -> list[dict]:
        """Toutes les valeurs d'une mesure, avec leurs nombres."""
        return self._classer(nom, self._elements(nom, filtre))

    def _classer(self, nom: str, elements: list[tuple[int, int]]) -> list[dict]:
        """Valeurs et leurs nombres, de la plus à la moins fréquente (ou dans leur ordre propre) ; pour un nom, sa première apparition."""
        mesure = self.mesures[nom]
        comptes = Counter(c for e, _ in elements for c in mesure.valeurs[e])
        ordre = mesure.libelles if mesure.fixe else sorted(comptes, key=lambda c: (-comptes[c], c))
        lignes = [{**self.libelle(nom, c), "n": comptes[c]} for c in ordre]
        if nom == variantes.NOMS:
            premiers = {}
            for e, p in elements:
                d = self.personnes[p]
                if p in self._nes:
                    for c in mesure.valeurs[e]:
                        if c not in premiers or d["naissance"] < premiers[c][0]:
                            premiers[c] = d["naissance"], d["signe_naissance"]
            for ligne in lignes:
                ligne["depuis"] = premiers.get(ligne["cle"])
        return lignes

    def _periodes(self, nom: str, elements: list[tuple[int, int]]) -> list[dict]:
        """Valeur la plus fréquente de chaque période, de la plus récente à la plus ancienne."""
        valeurs, tranches, premieres = self.mesures[nom].valeurs, self._tranches[nom], {}
        for (tranche, c), n in Counter((tranches[e], c) for e, _ in elements if e in tranches for c in valeurs[e]).items():
            premieres[tranche] = min(premieres.get(tranche, (0, "")), (-n, c))
        return [{"tranche": t, **self.libelle(nom, c), "n": -n} for t, (n, c) in sorted(premieres.items(), reverse=True)]

    def lister(self, nom: str, filtre: Filtre, critere: Critere) -> list[tuple[int, int]]:
        """(élément, personne) qu'un nombre a comptés, du plus ancien au plus récent."""
        valeurs, communes, tranches = self.mesures[nom].valeurs, self.mesures["communes_naissance"].valeurs, self._tranches[nom]
        trouves = [(e, p) for e, p in self._elements(nom, filtre, critere.base)
                   if (critere.cle is None or critere.cle in valeurs.get(e, ())) and (critere.commune is None or critere.commune in communes.get(p, ()))
                   and (critere.tranche is None or tranches.get(e) == critere.tranche)]
        d = self.personnes
        return sorted(trouves, key=lambda ep: (d[ep[1]]["naissance"] is None, d[ep[1]]["naissance"] or 0, d[ep[1]]["nom"], d[ep[1]]["prenoms"], ep))
