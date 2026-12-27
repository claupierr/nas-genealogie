"""Enregistrements GEDCOM → personnes, unions, sources et notes. Rien n'est ignoré en silence : toute étiquette sans rôle ici est
gardée avec son contenu (`divers`) et comptée dans le compte rendu (`Compteur`).
"""

from collections import Counter
from dataclasses import dataclass, field

from .lecture import enfant, valeur

# Champs du lieu (HEAD.PLAC.FORM) : nom annoncé → rôle
_ROLES_LIEU = {"town": "commune", "city": "commune", "commune": "commune", "ville": "commune", "lieu": "commune", "area code": "code",
               "code": "code", "code lieu": "code", "county": "departement", "departement": "departement", "département": "departement",
               "region": "region", "région": "region", "state": "region", "country": "pays", "pays": "pays", "subdivision": "subdivision",
               "lieu-dit": "subdivision"}
_FORME_DEFAUT = ("commune", "code", "departement", "region", "pays", "subdivision")

FILIATIONS = {"ADOPTED_CHILD": "adopté", "ADOPTED": "adopté", "FOSTER": "placé", "NATURAL_CHILD": "naturel", "RECOGNIZED_CHILD": "reconnu",
              "LEGITIMIZED_CHILD": "légitimé", "ADULTEROUS_CHILD": "adultérin", "STILLBORN_CHILD": "mort-né",
              "RELATIONSHIP_UNKNOW": "lien inconnu"}
_FILIATIONS_ORDINAIRES = ("LEGITIMATE_CHILD", "BIRTH", "")
_ADMIN = ("CHAN", "CREA", "_CREA", "RIN", "UID", "REFN", "EXID")  # gestion des fiches : gardées, sans effet sur l'empreinte


@dataclass
class Evenement:
    type: str
    valeur: str = ""
    date: str = ""
    lieu: tuple | None = None  # (libellé, commune, code, departement, region, pays, subdivision, latitude, longitude)
    details: dict = field(default_factory=dict)  # heure, nature, cause, ages, temoins, notes, sources, divers


@dataclass
class Individu:
    xref: str
    nom: str = ""
    prenoms: str = ""
    sexe: str = ""
    filiation: str = ""
    evenements: list = field(default_factory=list)
    details: dict = field(default_factory=dict)  # surnom, autres_noms, notes, sources, divers, admin
    liens: dict = field(default_factory=dict)  # famille d'enfant → filiation propre à ce lien (PEDI)


@dataclass
class Union:
    xref: str
    conjoints: list = field(default_factory=list)  # [xref du mari, xref de la femme], "" si inconnu
    enfants: list = field(default_factory=list)
    evenements: list = field(default_factory=list)
    details: dict = field(default_factory=dict)


class Interprete:
    """Un par fichier : retient la forme des lieux annoncée par l'en-tête et compte les étiquettes sans rôle."""

    def __init__(self):
        self.forme_lieu = _FORME_DEFAUT
        self.inconnues: Counter = Counter()
        self.entete: dict[str, str] = {}

    # --- en-tête et enregistrements annexes ---
    def lire_entete(self, enfants: list) -> None:
        source = enfant(enfants, "SOUR")
        gedc = enfant(enfants, "GEDC")
        self.entete = {
            "logiciel": " ".join(filter(None, (valeur(source[2], "NAME") or source[1], valeur(source[2], "VERS")))) if source else "",
            "version": valeur(gedc[2], "VERS") if gedc else "", "date": valeur(enfants, "DATE")}
        lieu = enfant(enfants, "PLAC")
        if lieu and valeur(lieu[2], "FORM"):
            self.forme_lieu = tuple(_ROLES_LIEU.get(r.strip().lower(), "") for r in valeur(lieu[2], "FORM").split(","))

    def source(self, enfants: list) -> dict:
        connus = {"TITL": "titre", "ABBR": "abrege", "AUTH": "auteur", "PUBL": "publication", "TYPE": "nature"}
        resultat = {nom: valeur(enfants, e) for e, nom in connus.items() if valeur(enfants, e)}
        return self._completer(resultat, "SOUR", enfants, connus)

    # --- personnes et unions ---
    def individu(self, xref: str, enfants: list) -> Individu:
        i = Individu(xref)
        noms = [e for e in enfants if e[0] == "NAME"]
        if noms:
            i.nom, i.prenoms, surnom = self._nom(noms[0])
            if surnom:
                i.details["surnom"] = surnom
            autres = [" ".join(filter(None, self._nom(n)[1::-1])) for n in noms[1:]]
            if autres:
                i.details["autres_noms"] = autres
        i.sexe = valeur(enfants, "SEX")[:1] if valeur(enfants, "SEX")[:1] in ("M", "F") else ""
        i.filiation = self._filiation(valeur(enfants, "_FIL"))
        for e in enfants:
            if e[0] == "FAMC":
                i.liens[e[1]] = self._filiation(valeur(e[2], "PEDI"))
                self._completer({}, "INDI.FAMC", e[2], ("PEDI",))
        self._commun(i, "INDI", enfants, ("NAME", "SEX", "_FIL", "FAMC", "FAMS"))
        return i

    def union(self, xref: str, enfants: list) -> Union:
        u = Union(xref, [valeur(enfants, "HUSB"), valeur(enfants, "WIFE")], [e[1].strip() for e in enfants if e[0] == "CHIL"])
        self._commun(u, "FAM", enfants, ("HUSB", "WIFE", "CHIL"))
        return u

    def _commun(self, cible, chemin: str, enfants: list, traites: tuple) -> None:
        reste = [e for e in enfants if e[0] not in traites]
        simples = []
        for e in reste:
            if e[0] in EVENEMENTS or (not e[0].startswith("_") and e[0] not in ("NOTE", "SNOTE", "SOUR", "OBJE", *_ADMIN)
                                      and (enfant(e[2], "DATE") or enfant(e[2], "PLAC"))):
                cible.evenements.append(self._evenement(chemin, e))
            else:
                simples.append(e)
        admin = [e for e in simples if e[0] in _ADMIN]
        if admin:
            cible.details["admin"] = admin
        self._annexes(cible.details, chemin, [e for e in simples if e[0] not in _ADMIN], ())

    def _nom(self, noeud: list) -> tuple[str, str, str]:
        """(nom, prénoms, surnom) : sous-étiquettes si elles existent, sinon « Prénoms /NOM/ »."""
        avant, _, suite = noeud[1].partition("/")
        prenoms, nom = valeur(noeud[2], "GIVN") or avant, valeur(noeud[2], "SURN") or suite.partition("/")[0]
        particule = valeur(noeud[2], "SPFX")
        if particule and not nom.lower().startswith(particule.lower()):
            nom = f"{particule} {nom}"
        self._completer({}, "INDI.NAME", noeud[2], ("GIVN", "SURN", "SPFX", "NICK", "NPFX", "NSFX", "TYPE"))
        return " ".join(nom.split()), " ".join(prenoms.replace(",", " ").split()), valeur(noeud[2], "NICK")

    def _filiation(self, brut: str) -> str:
        brut = brut.upper()
        return "" if brut in _FILIATIONS_ORDINAIRES else FILIATIONS.get(brut, brut.lower())

    def _evenement(self, chemin: str, noeud: list) -> Evenement:
        etiquette, texte, enfants = noeud
        chemin = f"{chemin}.{etiquette}"
        e = Evenement("BAPM" if etiquette == "CHR" else etiquette, texte.strip() if texte.strip() != "Y" else "")
        date = enfant(enfants, "DATE")
        if date:
            e.date = date[1].strip() or valeur(date[2], "PHRASE")
            if valeur(date[2], "TIME"):
                e.details["heure"] = valeur(date[2], "TIME")
            self._completer({}, chemin + ".DATE", date[2], ("TIME", "PHRASE"))
        lieu = enfant(enfants, "PLAC")
        if lieu and lieu[1].strip(" ,"):
            e.lieu = self._lieu(lieu)
            self._completer({}, chemin + ".PLAC", lieu[2], ("MAP",))
        if valeur(enfants, "TYPE"):
            e.details["nature"] = valeur(enfants, "TYPE")
        if valeur(enfants, "CAUS"):
            e.details["cause"] = valeur(enfants, "CAUS")
        ages = {role: a for role, a in (("", valeur(enfants, "AGE")), ("mari", self._age(enfants, "HUSB")), ("femme", self._age(enfants, "WIFE")))
                if a}
        if ages:
            e.details["ages"] = ages
        temoins = [{"xref": t[1].strip(), "role": valeur(t[2], "ROLE") or valeur(t[2], "RELA"), "note": valeur(t[2], "NOTE")}
                   for t in enfants if t[0] == "ASSO"]
        if temoins:
            e.details["temoins"] = temoins
        self._annexes(e.details, chemin, enfants, ("DATE", "PLAC", "TYPE", "CAUS", "AGE", "HUSB", "WIFE", "ASSO"))
        return e

    @staticmethod
    def _age(enfants: list, conjoint: str) -> str:
        noeud = enfant(enfants, conjoint)
        return valeur(noeud[2], "AGE") if noeud else ""

    def _lieu(self, noeud: list) -> tuple:
        champs = [c.strip() for c in noeud[1].split(",")]
        roles = dict.fromkeys(_FORME_DEFAUT, "")
        for role, champ in zip(self.forme_lieu, champs):
            if role:
                roles[role] = champ
        carte = enfant(noeud[2], "MAP")
        latitude, longitude = (self._coordonnee(valeur(carte[2], c)) for c in ("LATI", "LONG")) if carte else (None, None)
        return (noeud[1].strip(), *roles.values(), latitude, longitude)

    @staticmethod
    def _coordonnee(brut: str) -> float | None:
        try:
            return float(brut[1:]) * (-1 if brut[0] in "SW" else 1) if brut[:1] in ("N", "S", "E", "W") else float(brut)
        except ValueError:
            return None

    # --- notes, sources, étiquettes sans rôle ---
    def _annexes(self, cible: dict, chemin: str, enfants: list, traites: tuple) -> None:
        """Notes et sources ; une référence « @N1@ » est gardée telle quelle et résolue à la lecture de la fiche."""
        notes = [e[1].strip() for e in enfants if e[0] in ("NOTE", "SNOTE") and e[1].strip()]
        if notes:
            cible["notes"] = notes
        sources = []
        for e in enfants:
            if e[0] == "SOUR":
                citation = {"source": e[1].strip(), "page": valeur(e[2], "PAGE"), "notes": [n[1] for n in e[2] if n[0] == "NOTE"]}
                sources.append(self._completer({c: v for c, v in citation.items() if v}, chemin + ".SOUR", e[2], ("PAGE", "NOTE")))
        if sources:
            cible["sources"] = sources
        self._completer(cible, chemin, enfants, (*traites, "NOTE", "SNOTE", "SOUR"))

    def _completer(self, cible: dict, chemin: str, enfants: list, traites) -> dict:
        divers = [e for e in enfants if e[0] not in traites]
        for e in divers:
            self.inconnues[f"{chemin}.{e[0]}"] += 1
        if divers:
            cible["divers"] = cible.get("divers", []) + divers
        return cible


# Événements et attributs normalisés, gardés même sans date ni lieu
EVENEMENTS = frozenset((
    "BIRT", "CHR", "BAPM", "DEAT", "BURI", "CREM", "ADOP", "CONF", "FCOM", "ORDN", "NATU", "EMIG", "IMMI", "CENS", "PROB", "WILL", "GRAD",
    "RETI", "EVEN", "OCCU", "RESI", "TITL", "EDUC", "RELI", "NATI", "FACT", "DSCR", "PROP", "CAST",
    "MARR", "DIV", "DIVF", "ENGA", "MARB", "MARC", "MARL", "MARS", "ANUL"))
