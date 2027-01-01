// Volet de gauche de l'arbre et de la constellation (feuille du bas au téléphone) : il se déplie et se replie, et ce navigateur s'en souvient.
import type { ReactNode, RefObject } from 'react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { TELEPHONE, changerAdresse } from '../noyau/adresse.ts';
import { useParametre } from '../noyau/crochets.ts';
import { Picto } from '../noyau/pictos.tsx';
import { animerHauteur } from './animation.ts';
import { Bouton } from './elements.tsx';

const CLE = 'genealogie-fiche';

// Dépliée d'emblée sur ordinateur, repliée au téléphone, où elle couvrirait le dessin.
export function usePliage() {
  const [ouverte, setOuverte] = useState(() => (localStorage.getItem(CLE) ?? (TELEPHONE.matches ? 'repliee' : 'ouverte')) === 'ouverte'), volet = useRef<HTMLElement>(null);
  const plier = (voulue: boolean) => {
    if (voulue === ouverte) return;
    localStorage.setItem(CLE, voulue ? 'ouverte' : 'repliee');
    if (volet.current) animerHauteur(volet.current, () => setOuverte(voulue)); else setOuverte(voulue);
  };
  return { ouverte, plier, volet };
}
export type Pliage = ReturnType<typeof usePliage>;

// Une adresse venue d'un autre écran peut demander la fiche (`fiche=1`) : elle s'ouvre, et l'adresse l'oublie.
export function useFicheDemandee({ plier }: Pliage) {
  const demandee = useParametre('fiche') !== null;
  useEffect(() => {
    if (!demandee) return;
    plier(true);
    changerAdresse({ fiche: null }, true);
  }, [demandee]);
}

// tete : ce qui reste replié ; la toucher, ou le chevron, déplie. cle : change avec ce qui est montré, qui revient alors en haut.
export function Volet({ nom, pliage: { ouverte, plier, volet }, tete, boutons, cle, contenu, children }: {
  nom: string; pliage: Pliage; tete: ReactNode; boutons?: ReactNode; cle: string; contenu?: RefObject<HTMLDivElement | null>; children: ReactNode;
}) {
  const telephone = TELEPHONE.matches, intitule = ouverte ? 'Replier la fiche' : 'Ouvrir la fiche', interne = useRef<HTMLDivElement>(null), corps = contenu ?? interne;
  useLayoutEffect(() => { corps.current?.scrollTo(0, 0); }, [cle]);
  return (
    <section id="panneau" className={ouverte ? 'volet ouvert' : 'volet'} aria-label={nom} ref={volet}>
      <div className="entete-volet">
        <button type="button" id="identite" aria-expanded={ouverte} aria-controls="contenu" title={intitule} onClick={() => plier(!ouverte)}>{tete}</button>
        {boutons}
        <Bouton className="chevron" id="plier" aria-label={intitule} aria-expanded={ouverte} title={intitule} onClick={() => plier(!ouverte)}><Picto nom={ouverte === telephone ? 'descendre' : 'monter'} /></Bouton>
      </div>
      {ouverte && <div id="contenu" ref={corps}>{children}</div>}
    </section>
  );
}
