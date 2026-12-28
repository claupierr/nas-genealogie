"""Statistiques : chaque mesure donne à un élément (une personne, ou un couple) ses valeurs. Compter et lister partent des mêmes éléments,
si bien qu'un nombre affiché est toujours la longueur de la liste qu'il ouvre.
"""

from collections import Counter, defaultdict
from functools import lru_cache
from typing import NamedTuple

from . import evolutions, libelles, variantes
from .deplacements import DECES, NAISSANCE, UNION
from .localisation import distance

ANS_PAR_TRANCHE = 25
SITUEES = ("", "v", "b", "i")   # signes d'une année assez sûre pour une évolution : ni estimée, ni simple borne
LIGNES = 50                     # par mesure ; la suite se demande
CHIFFRES_GARDES = 500           # mesures filtrées gardées en mémoire
AUTRES_METIERS = "Autres métiers"
ACTIVITE = "activites"          # domaine du premier métier connu : un par personne, si bien que les parts font un tout
COUPLES = "enfants"             # seule mesure dont les éléments sont des couples
MORTALITE = "mortalite"         # en remontant, celle des frères et sœurs : un ancêtre, par construction, n'est jamais mort enfant
ASCENDANTS, DESCENDANTS = "ascendants", "descendants"
# Domaines de referentiels/domaines.json réunis en sept, plus un pour le reste : au-delà, les couleurs d'un graphe ne se distinguent plus. Mêmes noms, même ordre
# dans web/js/donnees/coloration.js.
ACTIVITES = {"Terre et élevage": ("Terre et élevage",), "Artisanat, industrie": ("Artisanat", "Industrie et technique"),
             "Commerce, transport": ("Commerce et auberge", "Transport"), "Mer et pêche": ("Mer, sel et pêche",), "Service": ("Domestiques et service",),
             "Administration, école, santé": ("Justice et administration", "Église, école et santé"), "Armée": ("Armée",)}
AUTRE_ACTIVITE = "Autre"
_AGE_MAX, _MARIAGES = 115, (12, 90)  # au-delà, une date est fausse
_MOIS = ("Janvier", "Février", "Mars", "Avril", "Mai", "Juin", "Juillet", "Août", "Septembre", "Octobre", "Novembre", "Décembre")
_DE_QUI = {"pere": "Du père", "mere": "De la mère", "grand_pere": "D’un grand-père", "grand_mere": "D’une grand-mère"}
_DISTANCES = {"commune": "Dans leur commune de naissance", "10": "À moins de 10 km", "50": "De 10 à 50 km", "200": "De 50 à 200 km", "loin": "À plus de 200 km"}
_AGES = {"5": "5 à 9 ans"} | {f"{a}": f"{a} à {a + 9} ans" for a in range(10, 100, 10)} | {"100": "100 ans et plus"}
_VIES = {"0": "Avant 5 ans"} | _AGES
_SORTS = {evolutions.MORT: "Morts avant 5 ans", evolutions.SURVIE: "Ont dépassé 5 ans"}
_NOCES = {"0": "Avant 15 ans"} | {f"{a}": f"{a} à {a + 4} ans" for a in range(15, 50, 5)} | {"50": "50 ans et plus"}
_ENFANTS = {"1": "1 enfant"} | {f"{n}": f"{n} enfants" for n in range(2, 12)} | {"12": "12 enfants et plus"}


class Mesure(NamedTuple):
    valeurs: dict[int, tuple]               # élément → ses valeurs, au moins une
    libelles: dict[str, str]                # valeur → texte affiché
    base: frozenset | None = None           # éléments pour lesquels la question se pose ; None : tous
    precisions: dict[str, str] = {}         # valeur → complément (département d'une commune)
    fixe: bool = False                      # valeurs dans l'ordre de `libelles`, et non de la plus à la moins fréquente
    au_deces: bool = False                  # les périodes suivent l'année du décès, et non de la naissance
    par_periode: bool = False               # valeur la plus fréquente de chaque période
    par_sexe: bool = False
    nombres: dict[int, int] | None = None   # élément → nombre exact, pour dire où se situe la moitié
    en_parts: bool = False                  # `evolution` : la part de chaque valeur dans chaque période
    annees: dict[int, int] | None = None    # élément → année de ce qu'on mesure : la période choisie porte sur elle, et `evolution` la suit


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


# --- Mesures ----------------------------------------------------------------------------------------

class Textes(NamedTuple):
    """Prénoms, noms et métiers tels qu'écrits, avant tout regroupement."""
    cles: dict[str, dict[int, tuple[str, ...]]]  # domaine → personne → clés
    formes: dict[str, dict[str, str]]            # domaine → clé → forme écrite la plus courante


def lire_textes(personnes: dict[int, dict], metiers, pays) -> Textes:
    lus = {d: defaultdict(list) for d in variantes.DOMAINES}
    for p, d in personnes.items():
        lus[variantes.PRENOMS][p] = libelles.prenoms(d["prenoms"])
        lus[variantes.NOMS][p] = libelles.nom(d["nom"])
    for p, texte in metiers:
        lus[variantes.METIERS][p] += libelles.metiers(texte, pays)
    cles, formes = {}, {}
    for domaine, valeurs in lus.items():
        cles[domaine] = {p: tuple(c for c, _ in siennes) for p, siennes in valeurs.items() if siennes}
        ecrites = Counter(v for siennes in valeurs.values() for v in siennes)
        formes[domaine] = {cle: forme for (cle, forme), _ in sorted(ecrites.items(), key=lambda e: (e[1], e[0]))}
    return Textes(cles, formes)


def effectifs(cles: dict[int, tuple[str, ...]]) -> Counter:
    """Valeur telle qu'écrite → nombre de personnes."""
    return Counter(c for siennes in cles.values() for c in set(siennes))


def _aines(graphe) -> dict[int, list[tuple[int, str]]]:
    """Personne → ses parents et grands-parents connus, chacun avec son rang (clés de `_DE_QUI`)."""
    parents = {e: [(x, role) for x, role in ((graphe.couples[c].pere, "pere"), (graphe.couples[c].mere, "mere")) if x] for e, c in graphe.origine.items()}
    return {p: siens + [(x, f"grand_{role}") for q, _ in siens for x, role in parents.get(q, ())] for p, siens in parents.items()}


def _transmises(aines: dict[int, list[tuple[int, str]]], valeurs: dict[int, tuple]) -> tuple[dict, dict, frozenset]:
    """Valeurs qu'une personne partage avec un parent ou un grand-parent, celui dont elle les tient, et les personnes qu'on peut comparer."""
    partagees, de_qui, comparables = {}, {}, set()
    for p, siennes in valeurs.items():
        reprises, sources = set(), set()
        for x, role in aines.get(p, ()):
            if x in valeurs:
                comparables.add(p)
                communes = [v for v in siennes if v in valeurs[x]]
                if communes:
                    reprises.update(communes)
                    sources.add(role)
        if reprises:
            partagees[p] = tuple(v for v in siennes if v in reprises)
            de_qui[p] = tuple(s for s in _DE_QUI if s in sources)
    return partagees, de_qui, frozenset(comparables)


def _tranche(nombre: int, bornes: dict[str, str]) -> tuple[str]:
    return (max((b for b in bornes if int(b) <= nombre), key=int),)


def _age(naissance, fait) -> int | None:
    """Années révolues entre deux dates exactes ; à un an près si l'une d'elles n'est connue qu'à l'année."""
    if naissance is None or fait is None or not naissance.ordre or not fait.ordre or naissance.signe or fait.signe:
        return None
    return fait.annee - naissance.annee - (fait.ordre[4:] < naissance.ordre[4:])


def mesurer(personnes: dict[int, dict], graphe, textes: Textes, regroupements: dict[str, variantes.Regroupements], domaines: libelles.Domaines,
            faits: dict, sites: list, points: list, annee: int) -> dict[str, Mesure]:
    """faits : voir calculs/deplacements ; points : position retenue de chaque site, ou None ; annee : celle en cours."""
    lues = {d: {p: regroupements[d].reunir(siennes) for p, siennes in textes.cles[d].items()} for d in variantes.DOMAINES}
    formes = textes.formes
    tous_prenoms, noms, metiers = lues[variantes.PRENOMS], lues[variantes.NOMS], lues[variantes.METIERS]
    mesures = {"noms": Mesure(noms, formes[variantes.NOMS], par_periode=True),
               "metiers": Mesure(metiers, formes[variantes.METIERS], par_periode=True)}
    aines = _aines(graphe)
    for suffixe, prenoms in ("", {p: s[:1] for p, s in tous_prenoms.items()}), ("_tous", tous_prenoms):
        transmis, de_qui, comparables = _transmises(aines, prenoms)
        mesures[f"prenoms{suffixe}"] = Mesure(prenoms, formes[variantes.PRENOMS], par_periode=True, par_sexe=True)
        mesures[f"transmis{suffixe}"] = Mesure(transmis, formes[variantes.PRENOMS], comparables)
        mesures[f"transmis_de{suffixe}"] = Mesure(de_qui, _DE_QUI, comparables, fixe=True)
    repris, _, comparables = _transmises(aines, metiers)
    mesures["metiers_repris"] = Mesure(repris, formes[variantes.METIERS], comparables)
    domaine_de = {m: domaines.classer(m) or AUTRES_METIERS for siens in metiers.values() for m in siens}
    mesures["domaines"] = Mesure({p: tuple(dict.fromkeys(domaine_de[m] for m in siens)) for p, siens in metiers.items()},
                                 {d: d for d in (*domaines.noms, AUTRES_METIERS)})
    activite_de = {domaine: nom for nom, reunis in ACTIVITES.items() for domaine in reunis}
    mesures[ACTIVITE] = Mesure({p: (activite_de.get(domaine_de[siens[0]], AUTRE_ACTIVITE),) for p, siens in metiers.items()},
                               {a: a for a in (*ACTIVITES, AUTRE_ACTIVITE)}, fixe=True, en_parts=True)
    return mesures | _mesurer_faits(personnes, graphe, faits, sites, points, annee)


def _mesurer_faits(personnes: dict[int, dict], graphe, faits: dict, sites: list, points: list, annee: int) -> dict[str, Mesure]:
    communes, departements = {s.cle: s.commune for s in sites}, {}
    precisions = {s.cle: ", ".join(filter(None, (s.departement, s.pays if s.pays.upper() != "FRANCE" else ""))) for s in sites}
    departement_de = []
    for s in sites:
        cle = f"{s.departement}|{s.pays}".lower()
        departement_de.append(cle if s.departement or s.pays else None)
        departements.setdefault(cle, s.departement or s.pays)
    naissances, deces, noces = {}, {}, {}
    for p, siens in faits.items():
        for f in siens:
            if f.type == NAISSANCE:
                naissances[p] = f
            elif f.type == DECES:
                deces[p] = f
            elif f.type == UNION and f.annee is not None:
                noces.setdefault(p, f)
    morts, survivants = frozenset(p for p, d in personnes.items() if not d["vivant"]), {p for p, siennes in graphe.unions.items() if siennes}
    mesures = {}
    for nom, siens, base, au_deces in (("naissance", naissances, None, False), ("deces", deces, morts, True)):
        mesures[f"communes_{nom}"] = Mesure({p: (sites[f.site].cle,) for p, f in siens.items() if f.site is not None}, communes, base, precisions,
                                            au_deces=au_deces, par_periode=True)
        mesures[f"departements_{nom}"] = Mesure({p: (departement_de[f.site],) for p, f in siens.items() if f.site is not None and departement_de[f.site]},
                                                departements, base, au_deces=au_deces)
    mesures["distances"] = Mesure(_distances(naissances, deces, points), _DISTANCES, morts, fixe=True, au_deces=True)
    durees = {p: a for p, f in deces.items() if (a := _age(naissances.get(p), f)) is not None and 0 <= a <= _AGE_MAX}
    mesures["vies"] = Mesure({p: _tranche(a, _VIES) for p, a in durees.items()}, _VIES, morts, fixe=True, nombres=durees)  # pour calculs/profil.py
    adultes = {p: a for p, a in durees.items() if a >= evolutions.ADULTE}
    mesures["durees"] = Mesure({p: _tranche(a, _AGES) for p, a in adultes.items()}, _AGES, morts - {p for p in durees if p not in adultes}, fixe=True, nombres=adultes,
                               annees={p: f.annee for p, f in deces.items() if f.annee is not None})
    nes = {p: d["naissance"] for p, d in personnes.items() if d["naissance"] is not None and d["signe_naissance"] in SITUEES}
    finis = {p: d["deces"] for p, d in personnes.items() if d["deces"] is not None and d["signe_deces"] in (*SITUEES, "ap")}  # « avant 1860 » ne prouve rien
    survivants |= {p for p, d in personnes.items() if d["vivant"] and p in nes and annee - nes[p] > evolutions.ADULTE}
    sorts = {p: s for p in personnes if (s := evolutions.sort(durees.get(p), nes.get(p), finis.get(p), p in survivants))}
    mesures[MORTALITE] = Mesure({p: (s,) for p, s in sorts.items()}, _SORTS, fixe=True, annees=nes)
    ages = {p: a for p, f in noces.items() if (a := _age(naissances.get(p), f)) is not None and _MARIAGES[0] <= a <= _MARIAGES[1]}
    mesures["mariages"] = Mesure({p: _tranche(a, _NOCES) for p, a in ages.items()}, _NOCES, frozenset(p for p in personnes if graphe.unions.get(p)),
                                 fixe=True, nombres=ages, annees={p: f.annee for p, f in noces.items()})
    mesures["mois"] = Mesure({p: (f"{f.mois}",) for p, f in naissances.items() if f.mois}, {f"{k + 1}": m for k, m in enumerate(_MOIS)}, fixe=True)
    enfants = {c: len(couple.enfants) for c, couple in graphe.couples.items() if couple.enfants and (couple.pere or couple.mere)}
    mesures[COUPLES] = Mesure({c: _tranche(n, _ENFANTS) for c, n in enfants.items()}, _ENFANTS, frozenset(graphe.couples), fixe=True, nombres=enfants,
                               annees={c: a for c, couple in graphe.couples.items() if (a := couple.annee or min((nes[e] for e in couple.enfants if e in nes), default=None))})
    return mesures


@lru_cache(maxsize=50_000)
def _distance(a, b) -> str:
    km = distance(a, b)
    return "10" if km < 10 else "50" if km < 50 else "200" if km < 200 else "loin"


def _distances(naissances: dict, deces: dict, points: list) -> dict[int, tuple[str]]:
    trouvees = {}
    for p, f in deces.items():
        n = naissances.get(p)
        if n is None or n.site is None or f.site is None:
            continue
        if n.site == f.site:
            trouvees[p] = ("commune",)
        elif points[n.site] and points[f.site]:
            trouvees[p] = (_distance(points[n.site], points[f.site]),)
    return trouvees


# --- Compter et lister --------------------------------------------------------------------------------

class Critere(NamedTuple):
    """Ce qu'ouvre un nombre : une valeur, une période, et pour un nom une commune de naissance. Sans rien : tous les éléments renseignés."""
    cle: str | None = None
    tranche: int | None = None
    commune: str | None = None
    base: bool = False  # tous les éléments concernés, renseignés ou non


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


def _periode(annee: int) -> int:
    return annee // ANS_PAR_TRANCHE * ANS_PAR_TRANCHE
