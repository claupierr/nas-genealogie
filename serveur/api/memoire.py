"""Calculs longs gardés en mémoire tant que la base ne change pas : liens de famille, faits de la carte, statistiques."""

import threading
from contextlib import closing
from datetime import date

import configuration
from calculs import deplacements, libelles, localisation, statistiques, variantes, vies
from stockage import arbre, choix, consultation, referentiels
from stockage.graphe import Graphe


def points_de(sites, choix_) -> list[localisation.Point | None]:
    """Position retenue de chaque commune, corrections comprises."""
    return [s.point for s in localisation.situer(sites, choix.lieux(choix_))]


class Memoire:
    def __init__(self):
        self._verrou = threading.Lock()  # deux demandes simultanées ne font le calcul qu'une fois
        self._version = self._situation = None
        self._graphe = self._personnes = self._vies = self._faits = None
        self._textes = self._choix_mesures = self._statistiques = None
        self._annees = None, None

    @staticmethod
    def _marque(connexion) -> tuple:
        """Lue par la connexion : pendant une bascule, elle peut encore lire l'ancienne base."""
        return tuple(arbre.lire_meta(connexion, cle) for cle in ("construction", "date", "version_choix"))

    def annees(self, connexion) -> dict[str, int] | None:
        """Sans verrou : chaque page le demande à l'ouverture, et n'a pas à attendre un calcul long."""
        marque, annees = self._annees
        if marque != self._marque(connexion):
            marque, annees = self._annees = self._marque(connexion), consultation.annees(connexion)
        return annees

    def _verifier(self, connexion) -> None:
        """Oublie tout si la base a changé."""
        version = self._marque(connexion)
        if version != self._version:
            self._graphe, self._situation, self._faits = Graphe(connexion), None, None
            self._version = version

    def _situer(self, connexion, seuil: int) -> None:
        """Personnes et durées de vie, communes à tous les calculs ; elles dépendent du seuil des vivants, de l'année en cours et des valeurs
        retenues depuis la dernière construction."""
        situation = (seuil, date.today().year, arbre.lire_meta(connexion, "retouche"))
        if situation != self._situation:
            self._personnes = consultation.toutes(connexion, seuil)
            self._vies = vies.situer(self._personnes, self._graphe, situation[1])
            for p, d in self._personnes.items():
                d["fin"] = self._vies[p].fin if p in self._vies else None
            self._textes = self._choix_mesures = None
            self._situation = situation

    def graphe(self, connexion) -> Graphe:
        with self._verrou:
            self._verifier(connexion)
            return self._graphe

    def personnes(self, connexion, seuil: int) -> dict[int, dict]:
        with self._verrou:
            self._verifier(connexion)
            self._situer(connexion, seuil)
            return self._personnes

    def faits(self, connexion) -> tuple[Graphe, list[localisation.Site], dict[int, list[deplacements.Fait]]]:
        """(liens de famille, communes citées, personne → ses faits). Les positions n'y sont pas : elles suivent les corrections de l'utilisateur."""
        with self._verrou:
            self._verifier(connexion)
            return self._graphe, *self._rassembler(connexion)

    def _rassembler(self, connexion) -> tuple[list[localisation.Site], dict[int, list[deplacements.Fait]]]:
        if self._faits is None:
            sites, site_de = localisation.reunir(consultation.lieux(connexion))
            self._faits = sites, deplacements.rassembler(consultation.evenements(connexion), site_de, self._graphe)
        return self._faits

    def _lire_textes(self, connexion) -> statistiques.Textes:
        if self._textes is None:
            self._textes = statistiques.lire_textes(self._personnes, consultation.metiers(connexion), referentiels.iso_de())
        return self._textes

    def textes(self, connexion, seuil: int) -> tuple[dict[int, dict], statistiques.Textes]:
        """(personnes, leurs prénoms, noms et métiers tels qu'écrits)."""
        with self._verrou:
            self._verifier(connexion)
            self._situer(connexion, seuil)
            return self._personnes, self._lire_textes(connexion)

    def statistiques(self, connexion, choix_) -> statistiques.Statistiques:
        """Mesures de toute la base. Refaites aussi quand l'utilisateur regroupe des écritures ou corrige un lieu."""
        with self._verrou:
            self._verifier(connexion)
            self._situer(connexion, choix.lire_reglage(choix_, "seuil_vivant"))
            decisions, corrections = {d: choix.regroupements(choix_, d) for d in variantes.DOMAINES}, choix.lieux(choix_)
            if self._choix_mesures != (decisions, corrections):
                sites, faits = self._rassembler(connexion)
                mesures = statistiques.mesurer(self._personnes, self._graphe, self._lire_textes(connexion),
                                               {d: variantes.Regroupements(c) for d, c in decisions.items()}, libelles.Domaines(referentiels.domaines()),
                                               faits, sites, points_de(sites, choix_))
                self._statistiques = statistiques.Statistiques(self._personnes, self._graphe, self._vies, mesures)
                self._choix_mesures = decisions, corrections
            return self._statistiques

    def lignees(self, connexion, choix_) -> statistiques.Statistiques:
        """Mesures qui colorent l'arbre et la constellation : celles déjà faites, même d'avant un regroupement d'écritures ; l'arbre n'attend pas leur calcul."""
        with self._verrou:
            self._verifier(connexion)
            self._situer(connexion, choix.lire_reglage(choix_, "seuil_vivant"))
            if self._choix_mesures:
                return self._statistiques
        return self.statistiques(connexion, choix_)

    def preparer(self) -> None:
        """Faits de la carte et statistiques, calculés d'avance : la première ouverture n'attend pas."""
        if not configuration.BASE.exists():
            return
        with closing(arbre.ouvrir(configuration.BASE)) as connexion, closing(choix.ouvrir(configuration.CHOIX)) as choix_:
            mesures = self.statistiques(connexion, choix_)
            for nom in mesures.mesures:
                mesures.chiffres(nom, statistiques.Filtre())


memoire = Memoire()
