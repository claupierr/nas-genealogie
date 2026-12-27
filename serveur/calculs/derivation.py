"""Refait tout ce qui dépend des fusions : personnes, couples, branches, estimations, anomalies, recherche, personnes communes."""

import json
from collections import defaultdict
from uuid import uuid4

from rapprochement import communs, retrouver
from rapprochement.identite import Identites
from rapprochement.texte import neutraliser
from stockage import arbre, choix

from . import anomalies, branches, estimation, reunion

COLONNES = ("id", "ref", "nom", "prenoms", "sexe", "branche", "naissance", "signe_naissance", "lieu_naissance", "deces", "signe_deces",
            "deces_connu")


def deriver(connexion, choisis, avancer) -> None:
    """connexion : base de l'arbre en construction ; choisis : base des choix, lue seulement."""
    avancer("Personnes communes")
    connexion.executescript(arbre.SCHEMA_DERIVE)
    identites = Identites(connexion)
    connexion.executemany("INSERT INTO communs VALUES (?, ?, ?, ?)",
                          ((a, b, s, json.dumps(m, ensure_ascii=False)) for a, b, s, m in communs.chercher(identites)))
    resolutions = resoudre(connexion, choisis, identites)
    individu_de = {r: x.individu for r, x in resolutions.items() if x.individu}
    del identites

    avancer("Réunion des branches")
    membres = reunion.lire_membres(connexion)
    paires = [(individu_de[a], individu_de[b]) for a, b, meme in choix.rapprochements(choisis) if meme and a in individu_de and b in individu_de]
    personne_de = reunion.regrouper(membres, paires)
    groupes = defaultdict(list)
    for i, p in personne_de.items():
        groupes[p].append(membres[i])
    retenues = defaultdict(dict)
    for r, champ in choix.valeurs(choisis):
        if r in individu_de:
            retenues[personne_de[individu_de[r]]][champ] = individu_de[r]
    personnes = {p: reunion.composer(groupe, retenues.get(p, {})) for p, groupe in groupes.items()}
    connexion.executemany("UPDATE individus SET personne = ? WHERE id = ?", ((p, i) for i, p in personne_de.items()))
    couples, enfants = _couples(connexion, personne_de, personnes)

    avancer("Dates estimées et branches")
    parents = defaultdict(set)
    for couple, pere, mere, _ in couples:
        for e in enfants.get(couple, ()):
            parents[e].update(filter(None, (pere, mere)))
    branche_de, jonction = branches.repartir({p: {m.fichier for m in g} for p, g in groupes.items()}, couples, enfants, parents)
    for type_, p, detail in anomalies.relever(personnes, parents):
        connexion.execute("INSERT INTO anomalies (type, personne, detail) VALUES (?, ?, ?)", (type_, p, detail))
    for p, annee in estimation.estimer(personnes, couples, enfants).items():
        if personnes[p]["naissance"] is None:  # une borne de l'acte (« avant 1648 ») reste affichée plutôt que l'estimation
            personnes[p].update(naissance=annee, signe_naissance="est")

    avancer("Recherche")
    for p, d in personnes.items():
        d.update(id=p, branche=branche_de[p])
    connexion.executemany(f"INSERT INTO personnes ({', '.join(COLONNES)}) VALUES ({', '.join(':' + c for c in COLONNES)})", personnes.values())
    connexion.executemany("INSERT INTO recherche (rowid, nom, prenoms, commune) VALUES (?, ?, ?, ?)",
                          ((p, *_cherchable(d)) for p, d in personnes.items()))
    connexion.executescript(arbre.INDEX_DERIVE)
    arbre.ecrire_meta(connexion, "jonction", json.dumps(jonction))
    arbre.ecrire_meta(connexion, "construction", uuid4().hex)  # distingue cette base de toute autre (api/memoire.py)
    arbre.ecrire_meta(connexion, "version_choix", choix.version(choisis))
    connexion.execute("ANALYZE")
    connexion.commit()


def resoudre(connexion, choisis, identites: Identites) -> dict[int, retrouver.Resolution]:
    """Note dans la base de l'arbre quelle fiche porte chaque choix. Dans la transaction de l'appelant."""
    resolutions = retrouver.retrouver(identites, choix.designees(choisis))
    connexion.execute("DELETE FROM resolutions")
    connexion.executemany("INSERT INTO resolutions VALUES (?, ?, ?, ?)",
                          ((r, x.individu, x.etat, json.dumps(x.candidats)) for r, x in resolutions.items()))
    return resolutions


def _cherchable(d: dict) -> tuple[str, str, str]:
    return neutraliser(d["nom"]), neutraliser(d["prenoms"]), neutraliser(d["lieu_naissance"])


def _couples(connexion, personne_de: dict[int, int], personnes: dict[int, dict]) -> tuple[list[tuple], dict[int, list[int]]]:
    """Unions des fichiers réunies par couple de personnes. Une union à un seul conjoint reste distincte : l'autre parent est inconnu."""
    annees = {}
    for union, debut, fin in connexion.execute(
            "SELECT union_id, debut, fin FROM evenements WHERE type = 'MARR' AND union_id IS NOT NULL AND debut IS NOT NULL AND fin IS NOT NULL"):
        annees.setdefault(union, (int(debut[:4]) + int(fin[:4])) // 2)
    par_conjoints, couples, couple_de = {}, {}, {}
    for union, mari, femme in connexion.execute("SELECT id, mari, femme FROM unions ORDER BY id").fetchall():
        pere, mere = personne_de.get(mari), personne_de.get(femme)
        couple = par_conjoints.setdefault((pere, mere), union) if pere and mere else union
        couple_de[union] = couple
        connue = couples.get(couple)
        couples[couple] = (couple, pere, mere, (connue[3] if connue else None) or annees.get(union))
    filiations: dict[tuple, tuple] = {}
    for union, individu, rang, filiation in connexion.execute("SELECT union_id, individu, rang, filiation FROM enfants"):
        filiations.setdefault((couple_de[union], personne_de[individu]), (rang, filiation))
    enfants = defaultdict(list)
    for (couple, enfant), (rang, _) in filiations.items():
        enfants[couple].append((personnes[enfant]["naissance"] or 9999, rang, enfant))
    ordre = {c: [e for *_, e in sorted(liste)] for c, liste in enfants.items()}
    connexion.executemany("INSERT INTO couples VALUES (?, ?, ?, ?)", couples.values())
    connexion.executemany("INSERT INTO filiations VALUES (?, ?, ?, ?)",
                          ((c, e, rang, filiations[c, e][1]) for c, liste in ordre.items() for rang, e in enumerate(liste)))
    connexion.executemany("UPDATE unions SET couple = ? WHERE id = ?", ((c, u) for u, c in couple_de.items()))
    return list(couples.values()), ordre


def recomposer(connexion, personne: int, retenues: dict[str, int]) -> None:
    """Applique un changement de valeur retenue à une seule personne, sans refaire les calculs des autres."""
    d = reunion.composer(list(reunion.lire_membres(connexion, personne).values()), retenues)
    if d["naissance"] is None:  # l'estimation dépend de la famille, pas de la valeur retenue
        d["naissance"], d["signe_naissance"] = connexion.execute(
            "SELECT naissance, signe_naissance FROM personnes WHERE id = ?", (personne,)).fetchone()
    champs = [c for c in COLONNES if c not in ("id", "ref", "branche")]
    with connexion:
        connexion.execute(f"UPDATE personnes SET {', '.join(f'{c} = :{c}' for c in champs)} WHERE id = :id", {**d, "id": personne})
        arbre.ecrire_meta(connexion, "retouche", uuid4().hex)  # les personnes gardées en mémoire sont à relire (api/memoire.py)
        connexion.execute("UPDATE recherche SET nom = ?, prenoms = ?, commune = ? WHERE rowid = ?", (*_cherchable(d), personne))
