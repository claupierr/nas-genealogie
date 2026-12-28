"""Fiche complète d'une personne : tout ce que les fichiers en disent, notes, sources et témoins compris."""

import json

from gedcom import dates

from .consultation import cartes, par_paquets
from .graphe import enfants_une_fois


def lire(connexion, personne: int, retenues: dict[int, set[str]], seuil_vivant: int) -> dict:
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
    lieux = {li["id"]: li for li in par_paquets(connexion, "SELECT * FROM lieux WHERE id IN (?)", {li["lieu"] for li, _ in evenements if li["lieu"]})}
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
