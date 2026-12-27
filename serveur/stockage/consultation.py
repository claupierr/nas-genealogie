"""Lectures de l'arbre pour l'affichage : cartes, recherche, fiche complète."""

import json
from datetime import date

from gedcom import dates
from rapprochement.texte import neutraliser
from stockage.graphe import enfants_une_fois

RECHERCHE_MAX = 50
_CARTE = "id, ref, nom, prenoms, sexe, branche, naissance, signe_naissance, lieu_naissance, deces, signe_deces, deces_connu"


def trouver(connexion, ref: str) -> int:
    """Personne d'une adresse « fichier-identifiant » ; celle de n'importe laquelle de ses fiches réunies convient."""
    fichier, _, xref = ref.partition("-")
    ligne = connexion.execute("SELECT personne FROM individus WHERE fichier = ? AND xref = ?",
                              (int(fichier), f"@{xref}@")).fetchone() if fichier.isdecimal() and len(fichier) < 10 else None
    if not ligne:
        raise LookupError("Personne inconnue dans la base actuelle")
    return ligne[0]


def centrale(connexion, designation: tuple[int, str] | None) -> str | None:
    """Personne centrale par défaut : celle désignée, sinon un descendant récent du couple de jonction, sinon la première du fichier."""
    trouvee = designation and connexion.execute(
        "SELECT ref FROM personnes WHERE id = (SELECT personne FROM individus WHERE fichier = ? AND xref = ?)", designation).fetchone()
    trouvee = trouvee or connexion.execute("SELECT ref FROM personnes ORDER BY branche <> 0, id LIMIT 1").fetchone()
    return trouvee[0] if trouvee else None


def est_vivant(ligne, seuil_vivant: int) -> bool:
    """Vivant présumé : sans décès ni inhumation, et né (ou estimé né) il y a moins de `seuil_vivant` ans."""
    return not ligne["deces_connu"] and ligne["naissance"] is not None and date.today().year - ligne["naissance"] < seuil_vivant


def _carte(ligne, seuil_vivant: int) -> dict:
    d = {c: ligne[c] for c in ("ref", "nom", "prenoms", "sexe", "branche", "naissance", "signe_naissance", "lieu_naissance", "deces",
                               "signe_deces")}
    d["vivant"] = est_vivant(ligne, seuil_vivant)
    d["deces_connu"] = bool(ligne["deces_connu"])
    return d


def _lire(connexion, sql: str, numeros) -> list:
    """Requête « … IN (?) » sur une liste de numéros, par paquets."""
    numeros, lignes = list(numeros), []
    for k in range(0, len(numeros), 500):
        paquet = numeros[k:k + 500]
        lignes += connexion.execute(sql.replace("(?)", f"({','.join('?' * len(paquet))})"), paquet).fetchall()
    return lignes


def toutes(connexion, seuil_vivant: int) -> dict[int, dict]:
    return {li["id"]: _carte(li, seuil_vivant) for li in connexion.execute(f"SELECT {_CARTE} FROM personnes")}


def annees(connexion) -> dict[str, int] | None:
    """Pour la frise : première naissance, et début de l'échelle. Celle-ci laisse de côté les quelques personnes les plus anciennes (1 sur 200),
    qui prendraient à elles seules le quart de la piste."""
    naissances = "FROM personnes WHERE naissance IS NOT NULL"
    premiere, nombre = connexion.execute(f"SELECT min(naissance), count(*) {naissances}").fetchone()
    if not nombre:
        return None
    debut = connexion.execute(f"SELECT naissance {naissances} ORDER BY naissance LIMIT 1 OFFSET ?", (nombre // 200,)).fetchone()[0]
    return {"premiere": premiere, "debut": max(premiere, debut // 10 * 10)}


def cartes(connexion, personnes, seuil_vivant: int) -> dict[int, dict]:
    return {li["id"]: _carte(li, seuil_vivant) for li in _lire(connexion, f"SELECT {_CARTE} FROM personnes WHERE id IN (?)", personnes)}


# --- Carte ------------------------------------------------------------------------------------------

def lieux(connexion) -> list:
    return connexion.execute("SELECT id, commune, code, departement, pays, latitude, longitude FROM lieux ORDER BY id").fetchall()


def evenements(connexion):
    """Tous les événements, ceux d'une personne puis ceux d'un couple."""
    champs = "e.type, e.debut, e.fin, e.precision, e.lieu"
    yield from connexion.execute(f"SELECT i.personne, NULL AS couple, {champs} FROM evenements e JOIN individus i ON i.id = e.individu")
    yield from connexion.execute(f"SELECT NULL AS personne, u.couple, {champs} FROM evenements e JOIN unions u ON u.id = e.union_id")


def metiers(connexion) -> list[tuple[int, str]]:
    return connexion.execute("SELECT i.personne, e.valeur FROM evenements e JOIN individus i ON i.id = e.individu WHERE e.type = 'OCCU' ORDER BY e.id").fetchall()


# --- Recherche --------------------------------------------------------------------------------------

def rechercher(connexion, texte: str, seuil_vivant: int) -> list[dict]:
    """Chaque mot est le début d'un prénom, d'un nom ou d'une commune de naissance. D'abord ceux dont les mots sont des noms ou prénoms
    entiers, puis les plus récents."""
    mots = neutraliser(texte).split()[:8]
    if not mots:
        return []
    demande = " AND ".join(f'"{m}"*' for m in mots)
    entiers = " + ".join("((' ' || r.nom || ' ' || r.prenoms || ' ') LIKE ?)" for _ in mots)
    lignes = connexion.execute(
        f"SELECT {', '.join('p.' + c for c in _CARTE.split(', '))} FROM recherche r JOIN personnes p ON p.id = r.rowid WHERE recherche MATCH ? "
        f"ORDER BY {entiers} DESC, p.naissance DESC, p.id LIMIT {RECHERCHE_MAX}", (demande, *(f"% {m} %" for m in mots)))
    return [_carte(li, seuil_vivant) for li in lignes]


# --- Fiche ------------------------------------------------------------------------------------------

def fiche(connexion, personne: int, retenues: dict[int, set[str]], seuil_vivant: int) -> dict:
    """Tout ce que les fichiers disent d'une personne. `retenues` : individu → champs dont sa valeur est retenue."""
    membres = connexion.execute("SELECT * FROM individus WHERE personne = ? ORDER BY id", (personne,)).fetchall()
    parents = connexion.execute("SELECT c.id, pere, mere, filiation FROM filiations JOIN couples c ON c.id = couple WHERE enfant = ? ORDER BY c.id",
                                (personne,)).fetchall()
    couples = connexion.execute("SELECT id, pere, mere FROM couples WHERE pere = ?1 OR mere = ?1 ORDER BY annee IS NULL, annee, id",
                                (personne,)).fetchall()
    fratrie, filiations, unions = [], {}, []
    for c in couples:
        siens = connexion.execute("SELECT enfant, filiation FROM filiations WHERE couple = ? ORDER BY rang", (c["id"],)).fetchall()
        filiations |= {e: f or filiations.get(e, "") for e, f in siens}
        unions.append((c["mere"] if c["pere"] == personne else c["pere"], [e for e, _ in siens]))
    unions = [(c["id"], conjoint, enfants) for c, (conjoint, _), enfants in zip(couples, unions, enfants_une_fois(unions)) if conjoint or enfants]
    for c in parents:
        fratrie += [li[0] for li in connexion.execute("SELECT enfant FROM filiations WHERE couple = ? AND enfant <> ? ORDER BY rang",
                                                      (c["id"], personne))]
    evenements = [(li, None) for li in connexion.execute(
        "SELECT e.*, i.fichier FROM evenements e JOIN individus i ON i.id = e.individu WHERE i.personne = ? ORDER BY e.id", (personne,))]
    evenements += [(li, li["couple"]) for li in connexion.execute(
        "SELECT e.*, u.fichier, u.couple FROM evenements e JOIN unions u ON u.id = e.union_id "
        "WHERE u.couple IN (SELECT id FROM couples WHERE pere = ?1 OR mere = ?1) ORDER BY e.id", (personne,))]
    temoins = _temoins(connexion, [li for li, _ in evenements])
    proches = cartes(connexion, {personne, *temoins.values(), *fratrie, *(p for c in (*parents, *couples) for p in (c["pere"], c["mere"]) if p),
                                 *filiations}, seuil_vivant)
    lieux = {li["id"]: li for li in _lire(connexion, "SELECT * FROM lieux WHERE id IN (?)", {li["lieu"] for li, _ in evenements if li["lieu"]})}
    textes = _Textes(connexion)

    def lien(p: int | None, **plus) -> dict | None:
        return {**proches[p], **plus} if p else None

    dits = []
    for li, couple in evenements:
        details = json.loads(li["details"] or "{}")
        lieu = lieux.get(li["lieu"])
        dits.append({
            "type": li["type"], "valeur": li["valeur"], "fichier": li["fichier"], "couple": couple,
            "date": dates.en_francais(li["date"]) if li["date"] else "", "date_origine": li["date"], "ordre": li["debut"] or li["fin"] or "",
            "lieu": {c: lieu[c] for c in ("commune", "code", "departement", "pays", "subdivision")} if lieu else None,
            "heure": details.get("heure", ""), "nature": details.get("nature", ""), "cause": details.get("cause", ""),
            "ages": details.get("ages", {}),
            "temoins": [{"role": t["role"], "note": t["note"], "personne": lien(temoins.get((li["fichier"], t["xref"])))}
                        for t in details.get("temoins", ())],
            "notes": textes.notes(li["fichier"], details), "sources": textes.sources(li["fichier"], details)})
    fiches = []
    for m in membres:
        details = json.loads(m["details"] or "{}")
        fiches.append({"fichier": m["fichier"], "xref": m["xref"].strip("@"), "individu": m["id"], "nom": m["nom"], "prenoms": m["prenoms"],
                       "sexe": m["sexe"], "filiation": m["filiation"], "surnom": details.get("surnom", ""),
                       "autres_noms": details.get("autres_noms", []), "retenus": sorted(retenues.get(m["id"], ())),
                       "notes": textes.notes(m["fichier"], details), "sources": textes.sources(m["fichier"], details),
                       "divers": _aplatir(details.get("divers", []))})
    return {**proches[personne], "fiches": fiches, "evenements": dits,
            "parents": [{"pere": lien(c["pere"]), "mere": lien(c["mere"]), "filiation": c["filiation"]} for c in _sans_repetition(parents)],
            "unions": [{"id": c, "conjoint": lien(conjoint), "enfants": [lien(e, filiation=filiations[e]) for e in enfants]} for c, conjoint, enfants in unions],
            "fratrie": [lien(p) for p in dict.fromkeys(fratrie)]}


def _sans_repetition(couples: list) -> list:
    """Couples de parents, sans ceux qu'un autre répète : mêmes parents connus ou davantage, même filiation ou plus précise. Deux fichiers
    peuvent donner chacun leur couple au même enfant."""
    connus, retenus = [({c["pere"], c["mere"]} - {None}, c["filiation"]) for c in couples], []
    for k, (parents, filiation) in enumerate(connus):
        if not any(filiation in ('', f) and (parents < autres or parents == autres and (filiation != f or j < k)) for j, (autres, f) in enumerate(connus) if j != k):
            retenus.append(couples[k])
    return retenus


def _temoins(connexion, evenements: list) -> dict[tuple[int, str], int]:
    """(fichier, identifiant) → personne, pour les témoins cités dans ces événements."""
    cites = {(li["fichier"], t["xref"]) for li in evenements if '"temoins"' in li["details"] for t in json.loads(li["details"])["temoins"]}
    trouves = {}
    for fichier, xref in cites:
        ligne = connexion.execute("SELECT personne FROM individus WHERE fichier = ? AND xref = ?", (fichier, xref)).fetchone()
        if ligne:
            trouves[fichier, xref] = ligne[0]
    return trouves


def _aplatir(noeuds: list) -> list[dict]:
    """Étiquettes propres au logiciel d'origine, telles quelles."""
    return [{"etiquette": n[0], "valeur": " ".join(filter(None, (n[1], *(f"{e} {v}".strip() for e, v, _ in n[2]))))} for n in noeuds]


class _Textes:
    """Notes et sources, directes ou par référence (« @S12@ ») à un enregistrement du même fichier."""

    def __init__(self, connexion):
        self.connexion = connexion
        self.lus: dict[tuple[int, str], dict] = {}

    def _enregistrement(self, fichier: int, xref: str) -> dict:
        if (fichier, xref) not in self.lus:
            ligne = self.connexion.execute("SELECT contenu FROM textes WHERE fichier = ? AND xref = ?", (fichier, xref)).fetchone()
            self.lus[fichier, xref] = json.loads(ligne[0] or "{}") if ligne else {}
        return self.lus[fichier, xref]

    def notes(self, fichier: int, details: dict) -> list[str]:
        return [self._enregistrement(fichier, n).get("texte", n) if n[:1] == "@" and n[-1:] == "@" else n for n in details.get("notes", ())]

    def sources(self, fichier: int, details: dict) -> list[str]:
        dites = []
        for s in details.get("sources", ()):
            cite = s.get("source", "")
            if cite[:1] == "@":
                source = self._enregistrement(fichier, cite)
                cite = source.get("titre") or source.get("abrege") or ""
            dites.append(", ".join(filter(None, (cite, s.get("page", ""), *s.get("notes", ())))))
        return [d for d in dites if d]
