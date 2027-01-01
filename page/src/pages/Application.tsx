// Adresses de l'application, un écran chacune. Un écran repart de zéro à chaque arrivée : ce qu'il montre ne dépend que de l'adresse et de la session.
import { Suspense, lazy } from 'react';
import type { ReactNode } from 'react';
import { Navigate, Route, Router, Routes } from 'react-router';
import { allerA } from '../noyau/adresse.ts';
import { useIci } from '../noyau/crochets.ts';
import Arbre from './Arbre.tsx';
import Constellation from './Constellation.tsx';
import Donnees from './Donnees.tsx';
import { Ecran } from './Ecran.tsx';
import { Secours } from '../rendu/secours.tsx';
import Regroupements from './Regroupements.tsx';
import Statistiques from './Statistiques.tsx';

const Carte = lazy(() => import('./Carte.tsx')), Lieux = lazy(() => import('./Lieux.tsx'));  // avec le fond de carte, lourd : à la première visite

// L'adresse appartient à noyau/adresse.ts, que lisent aussi les dessins : react-router ne fait que la suivre.
type Cible = string | { pathname?: string; search?: string };
const ecrire = (vers: Cible) => (typeof vers === 'string' ? vers : `${vers.pathname ?? '/'}${vers.search ?? ''}`);
const navigateur = {
  createHref: ecrire, push: (vers: Cible) => allerA(ecrire(vers)), replace: (vers: Cible) => allerA(ecrire(vers), true), go: (ecart: number) => history.go(ecart),
};

const ONGLETS: [chemin: string, classes: string, contenu: ReactNode, pose?: boolean][] = [
  ['/', 'plein-ecran page-plan', <Arbre />, true], ['/constellation', 'plein-ecran page-plan', <Constellation />, true],
  ['/carte', 'plein-ecran page-carte', <Carte />], ['/statistiques', 'plein-ecran page-statistiques', <Statistiques />]];

export function Application() {
  const { chemin, recherche, arrivee } = useIci();
  return (
    <Router location={{ pathname: chemin, search: recherche }} navigator={navigateur}>
      <Secours key={`secours ${arrivee}`}><Suspense>
        <Routes key={arrivee}>
          {ONGLETS.map(([c, classes, contenu, pose]) => <Route key={c} path={c} element={<Ecran chemin={c} classes={classes} pose={pose}>{contenu}</Ecran>} />)}
          <Route path="/donnees" element={<Donnees />} />
          <Route path="/lieux" element={<Lieux />} />
          <Route path="/regroupements" element={<Regroupements />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense></Secours>
    </Router>
  );
}
