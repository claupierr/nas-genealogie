// Écran où le dessin prend toute la place : la recherche, le volet, la légende, les boutons et la frise sont posés dessus. Au téléphone, le volet est une
// feuille en bas, et la légende en prend la place quand on l'ouvre.
import type { ReactNode, RefObject } from 'react';
import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { TELEPHONE } from '../noyau/adresse.ts';
import { useDernier, useMedia } from '../noyau/crochets.ts';
import type { Etat, Personne } from '../noyau/modeles.ts';
import { nomComplet, prenom } from '../noyau/format.ts';
import { Picto } from '../noyau/pictos.tsx';
import type { Legende } from '../donnees/coloration.ts';
import type { Marges } from '../gestes/vue.ts';
import { animerHauteur } from './animation.ts';
import type { Palettes } from './couleurs.ts';
import { Bouton, Rond } from './elements.tsx';
import { Frise } from './frise.tsx';
import { VoletLegende } from './legende.tsx';

// Pixels du dessin que recouvrent les volets (css/app.css) ; au téléphone s'y ajoute la feuille, mesurée.
const ORDINATEUR: Marges = { g: 424, d: 20, h: 84, b: 16 }, HAUT = { simple: 128, lien: 148 }, BORD = 10, SOUS = 12;

// marges : pour la scène ; feuille : à donner au cadre.
export function useZone(lie: boolean) {
  const feuille = useRef<HTMLDivElement>(null), enLien = useDernier(lie);
  const marges = useCallback((): Marges => (TELEPHONE.matches
    ? { g: BORD, d: BORD, h: enLien.current ? HAUT.lien : HAUT.simple, b: (feuille.current?.offsetHeight ?? 0) + SOUS } : ORDINATEUR), [enLien]);
  return { feuille, marges };
}

export interface Cible { centree: boolean; nom: string; recentrer: () => void; toutVoir: () => void }  // ce que la vue montre : la personne `nom`, ou autre chose

interface Propres {
  etat: Etat;
  feuille: RefObject<HTMLDivElement | null>;
  surFeuille: () => void;             // elle a changé de hauteur
  champ: ReactNode;
  pastilles: ReactNode;               // null : aucune à cet instant
  volet: ReactNode;
  legende: Legende | null;
  palettes?: Palettes;                // du dessin, si ce ne sont pas celles du mode en cours
  cible: Cible;
  zoomer: (facteur: number) => void;
  aCentrer: Personne | null;          // celle que l'on a choisie dans le dessin, si elle n'en est pas le centre
  surCentrer: () => void;
  defaut: Personne | null;            // personne par défaut, où ramène la maison ; null : pas de bouton
  surDefaut: () => void;
  avant?: ReactNode;                  // bouton propre à l'écran, au-dessus des autres
  children: ReactNode;                // le dessin, et ce qui s'écrit dessus
}

export function Cadre({ etat, feuille, surFeuille, champ, pastilles, volet, legende, palettes, cible, zoomer, aCentrer, surCentrer, defaut, surDefaut, avant, children }: Propres) {
  const telephone = useMedia(TELEPHONE), [legendeOuverte, setLegendeOuverte] = useState(false), rappel = useDernier(surFeuille);
  useLayoutEffect(() => {
    const element = feuille.current!, mesurer = () => {
      document.documentElement.style.setProperty('--feuille', `${element.offsetHeight}px`);  // place des boutons et du message (css/app.css)
      rappel.current();
    };
    mesurer();
    const guet = new ResizeObserver(mesurer);
    guet.observe(element);
    return () => guet.disconnect();
  }, [feuille, rappel]);
  return (
    <main id="ecran">
      <div className="colonne-plan">
        <div className="haut-plan">{champ}{pastilles && <div className="pastilles-plan">{pastilles}</div>}</div>
        <div id="feuille" ref={feuille}>
          {!(telephone && legendeOuverte) && volet}
          <VoletLegende legende={legende} palettes={palettes} ouverte={legendeOuverte} surOuvrir={(oui) => animerHauteur(feuille.current!, () => setLegendeOuverte(oui))} />
        </div>
      </div>
      {children}  {/* après la recherche et la fiche : au clavier, des centaines de cartes ne les précèdent pas */}
      {aCentrer && <Bouton className="plein" id="autour" onClick={surCentrer}><Picto nom="recadrer" /><span>{`Centrer sur ${prenom(aCentrer)}`}</span></Bouton>}
      <div className="commandes">
        {avant}
        {defaut && <Rond picto="accueil" titre={`Revenir à ${nomComplet(defaut)}`} id="accueil" onClick={surDefaut} />}
        {cible.centree ? <Rond picto="recadrer" titre="Tout voir" id="tout-voir" onClick={cible.toutVoir} /> : <Rond picto="cible" titre={cible.nom} id="recadrer" onClick={cible.recentrer} />}
        {!telephone && <div className="zoom"><Rond picto="plus" titre="Agrandir" id="zoom-plus" onClick={() => zoomer(1.3)} /><Rond picto="moins" titre="Réduire" id="zoom-moins" onClick={() => zoomer(1 / 1.3)} /></div>}
      </div>
      <Frise annees={etat.annees} en="section" aria-label="Période vécue" />
    </main>
  );
}
