"""Un fichier .ged → ses individus, unions, événements et lieux dans la base en construction."""

import hashlib
import json
import re

from gedcom import dates, encodage
from gedcom.interpretation import Interprete
from gedcom.lecture import ErreurGedcom, enregistrements

from stockage import arbre


class _Ecrivain:
    """Numérote et insère par paquets ; les liens entre fiches sont résolus une fois le fichier lu en entier."""

    def __init__(self, connexion, fichier: int):
        self.connexion, self.fichier = connexion, fichier
        self.prochain = {t: connexion.execute(f"SELECT COALESCE(MAX(id), 0) + 1 FROM {t}").fetchone()[0] for t in ("individus", "unions")}
        self.lieux = dict(connexion.execute("SELECT libelle, id FROM lieux"))
        self.individus: dict[str, int] = {}
        self.liens: dict[tuple[str, str], str] = {}
        self.unions: list = []

    def evenements(self, individu: int | None, union: int | None, liste: list) -> None:
        lignes = []
        for e in liste:
            bornes = dates.interpreter(e.date) if e.date else dates.Bornes(None, None, "")
            lignes.append((individu, union, e.type, e.valeur, e.date, *bornes, self._lieu(e.lieu), _json(e.details)))
        self.connexion.executemany("INSERT INTO evenements (individu, union_id, type, valeur, date, debut, fin, precision, lieu, details) "
                                   "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", lignes)

    def _lieu(self, lieu: tuple | None) -> int | None:
        if not lieu:
            return None
        if lieu[0] not in self.lieux:
            self.lieux[lieu[0]] = self.connexion.execute(
                "INSERT INTO lieux (libelle, commune, code, departement, region, pays, subdivision, latitude, longitude) "
                "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)", lieu).lastrowid
        return self.lieux[lieu[0]]

    def individu(self, i) -> None:
        numero = self.prochain["individus"]
        self.prochain["individus"] += 1
        self.individus[i.xref] = numero
        for famille, filiation in i.liens.items():
            self.liens[famille, i.xref] = filiation or i.filiation
        self.connexion.execute("INSERT INTO individus VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)",
                               (numero, self.fichier, i.xref, i.nom, i.prenoms, i.sexe, i.filiation, _json(i.details), _empreinte(i)))
        self.evenements(numero, None, i.evenements)

    def terminer(self) -> int:
        """Écrit les unions ; renvoie le nombre de références vers une fiche absente du fichier."""
        absentes = 0
        for u in self.unions:
            numero = self.prochain["unions"]
            self.prochain["unions"] += 1
            absentes += sum(1 for x in (*u.conjoints, *u.enfants) if x and x not in self.individus)
            self.connexion.execute("INSERT INTO unions VALUES (?, ?, ?, ?, ?, ?, NULL)",
                                   (numero, self.fichier, u.xref, *map(self.individus.get, u.conjoints), _json(u.details)))
            self.connexion.executemany("INSERT OR IGNORE INTO enfants VALUES (?, ?, ?, ?)", (
                (numero, self.individus[x], rang, self.liens.get((u.xref, x), "")) for rang, x in enumerate(u.enfants) if x in self.individus))
            self.evenements(None, numero, u.evenements)
        return absentes


def _json(objet) -> str:
    return json.dumps(objet, ensure_ascii=False, separators=(",", ":")) if objet else ""


def _empreinte(i) -> str:
    """Contenu propre de la fiche (sans identifiants ni dates de saisie), pour compter les fiches modifiées d'un export à l'autre."""
    contenu = (i.nom, i.prenoms, i.sexe, i.filiation, [(e.type, e.valeur, e.date, e.lieu and e.lieu[0], e.details.get("notes")) for e in i.evenements],
               i.details.get("notes"), i.details.get("surnom"))
    return hashlib.blake2b(repr(contenu).encode(), digest_size=8).hexdigest()


def importer(connexion, fichier: int, nom: str, octets: bytes, avancer) -> dict:
    """Écrit le fichier dans la base et renvoie son compte rendu. ErreurGedcom si le fichier est inutilisable."""
    texte, encodage_lu, avertissements = encodage.decoder(octets)
    attendus = {"INDI": len(re.findall(r"^\s*0 @[^@\n]+@ INDI", texte, re.M)), "FAM": len(re.findall(r"^\s*0 @[^@\n]+@ FAM\b", texte, re.M))}
    interprete, ecrivain = Interprete(), _Ecrivain(connexion, fichier)
    for e in enregistrements(texte, avertissements.append):
        if e.etiquette == "INDI":
            if e.xref in ecrivain.individus:
                raise ErreurGedcom(f"identifiant {e.xref} donné à deux personnes")
            ecrivain.individu(interprete.individu(e.xref, e.enfants))
            if len(ecrivain.individus) % 2000 == 0:
                avancer(f"{nom} : {len(ecrivain.individus)} personnes sur {attendus['INDI']}", len(ecrivain.individus) / attendus["INDI"])
        elif e.etiquette == "FAM":
            ecrivain.unions.append(interprete.union(e.xref, e.enfants))
        elif e.etiquette == "HEAD":
            interprete.lire_entete(e.enfants)
        elif e.etiquette in ("NOTE", "SNOTE", "SOUR", "REPO", "OBJE", "SUBM"):
            contenu = {"texte": e.valeur} if e.etiquette in ("NOTE", "SNOTE") else interprete.source(e.enfants) if e.etiquette == "SOUR" else \
                {"divers": e.enfants}
            connexion.execute("INSERT OR REPLACE INTO textes VALUES (?, ?, ?, ?)", (fichier, e.xref, e.etiquette, _json(contenu)))
        elif e.etiquette != "TRLR":
            interprete.inconnues[e.etiquette] += 1
    if not ecrivain.individus:
        raise ErreurGedcom("aucune personne dans ce fichier")
    absentes = ecrivain.terminer()
    if absentes:
        avertissements.append(f"{absentes} liens vers une fiche absente du fichier")
    lus = {"INDI": len(ecrivain.individus), "FAM": len(ecrivain.unions)}
    if lus != attendus:
        raise ErreurGedcom(f"contrôle des effectifs : {attendus} dans le fichier, {lus} dans la base")
    illisibles = connexion.execute(
        "SELECT COUNT(*) FROM evenements WHERE precision = 'texte' AND (individu IN (SELECT id FROM individus WHERE fichier = ?1) "
        "OR union_id IN (SELECT id FROM unions WHERE fichier = ?1))", (fichier,)).fetchone()[0]
    if illisibles:
        avertissements.append(f"{illisibles} dates illisibles, gardées en texte")
    compte_rendu = {**interprete.entete, "encodage": encodage_lu, "personnes": lus["INDI"], "unions": lus["FAM"],
                    "avertissements": avertissements, "etiquettes": interprete.inconnues.most_common()}
    connexion.execute("INSERT INTO fichiers VALUES (?, ?, ?, ?)", (fichier, nom, empreinte_fichier(octets), _json(compte_rendu)))
    return compte_rendu


def empreinte_fichier(octets: bytes) -> str:
    return hashlib.sha256(octets).hexdigest()


def indexer(connexion) -> None:
    connexion.executescript(arbre.INDEX_FICHIERS)
