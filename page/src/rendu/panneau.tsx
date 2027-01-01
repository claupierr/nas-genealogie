// Panneau de la personne choisie, sur la carte et les statistiques : fiche complète, lien de parenté, actions.
import type { ReactNode } from 'react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { changerAdresse, adresseEcran } from '../noyau/adresse.ts';
import { useIci, useParametre } from '../noyau/crochets.ts';
import { nomCourt } from '../noyau/format.ts';
import { tenter } from '../noyau/message.ts';
import type { Fiche, Parente } from '../noyau/modeles.ts';
import type { NomPicto } from '../noyau/pictos.tsx';
import { Picto } from '../noyau/pictos.tsx';
import { chargerParente, phraseDuLien } from '../donnees/parente.ts';
import { refermer } from './animation.ts';
import { Apparentes } from './consanguinite.tsx';
import { Bouton, Discret, Rond } from './elements.tsx';
import { FicheComplete, Identite } from './fiche.tsx';
import { useCentrale, useValeurs } from './retenir.ts';

export interface LienDeParente { fiche: Fiche; parente: Parente; demande: boolean }

// Lien de cette personne avec celle demandée, sinon avec la personne centrale par défaut. Le précédent reste jusqu'à l'arrivée du suivant. Null : c'est
// la même personne.
export function useParente(fiche: Fiche | null, centrale: string, demandee: string | null): LienDeParente | null {
  const autre = demandee ?? centrale, [lien, setLien] = useState<LienDeParente | null>(null), soi = fiche?.ref === autre;
  useEffect(() => {
    if (!fiche || soi) { setLien(null); return; }
    let voulu = true;
    void tenter(async () => {
      const parente = await chargerParente(fiche.ref, autre);
      if (voulu) setLien({ fiche, parente, demande: demandee !== null });
    });
    return () => { voulu = false; };
  }, [fiche, autre, demandee, soi]);
  return soi ? null : lien;
}

interface Propres {
  fiche: Fiche | null;                // null : personne n'est choisi
  arrivee: boolean;                   // c'est bien celle que demande l'adresse, et non la précédente
  lien: LienDeParente | null;         // useParente
  centrale: string;
  chercherPersonne: (surChoix: (ref: string) => void) => void;
  surChoix: (ref: string) => void;
  surValeur: () => void;              // une valeur retenue a changé : tout relire
  surCentrale: (ref: string) => void; // la personne centrale par défaut a changé
  vers: [chemin: string, picto: NomPicto, texte: string];
  children?: ReactNode;               // boutons propres à l'écran
}

export function Panneau({ fiche, arrivee, lien, centrale, chercherPersonne, surChoix, surValeur, surCentrale, vers: [chemin, picto, texte], children }: Propres) {
  const demandee = useParametre('fiche') !== null, volet = useRef<HTMLElement>(null), contenu = useRef<HTMLDivElement>(null), etait = useRef(false);
  const ouverte = demandee && !!fiche && (arrivee || etait.current);  // elle s'ouvre une fois arrivée ; déjà ouverte, elle garde la précédente en attendant
  const { refus, choisirValeur } = useValeurs(fiche, surValeur), { enCours, choisirCentrale } = useCentrale(fiche, 'personne centrale par défaut', surCentrale);
  useIci();  // le lien vers l'autre écran porte la personne et les filtres en cours
  useLayoutEffect(() => { etait.current = ouverte; }, [ouverte]);
  useLayoutEffect(() => { contenu.current?.scrollTo(0, 0); }, [fiche, ouverte]);
  if (!ouverte) return null;

  return (
    <section id="panneau" className="carte ouvert" aria-label="Personne sélectionnée" ref={volet}>
      <div className="tete">
        <div id="identite"><Identite personne={fiche} /></div>
        <Rond picto="fermer" titre="Fermer la fiche" id="fermer-fiche" onClick={() => refermer(volet.current!, () => changerAdresse({ fiche: null }))} />
      </div>
      <div id="contenu" ref={contenu}>
        <FicheComplete key={`${fiche.ref} ${refus}`} fiche={fiche} surChoix={surChoix} surValeur={choisirValeur} />
        <Apparentes fiche={fiche} complete surChoix={surChoix} />
      </div>
      <div id="parente"><LienParente lien={lien} chercherPersonne={chercherPersonne} /></div>
      <div className="actions">
        {children}
        <Link className="contour autre-ecran" to={adresseEcran(chemin)}><Picto nom={picto} />{texte}</Link>
        <Bouton className="contour" id="centrale" hidden={fiche.ref === centrale} disabled={enCours} onClick={choisirCentrale}>Personne centrale par défaut</Bouton>
      </div>
    </section>
  );
}

function LienParente({ lien, chercherPersonne }: Pick<Propres, 'lien' | 'chercherPersonne'>) {
  const demandee = useParametre('lien'), changer = (ref: string | null) => changerAdresse({ lien: ref });
  const cible = lien?.parente.chemin.at(-1);
  return (
    <>
      {lien && <><Discret>{cible ? `Lien avec ${nomCourt(cible)}` : 'Lien de parenté'}</Discret><p id="phrase">{phraseDuLien(lien.fiche, lien.parente)}</p></>}
      <p className="choix-lien">
        <Bouton className="lien" onClick={() => chercherPersonne(changer)}>{demandee ? 'Changer' : 'Lien avec une autre personne'}</Bouton>
        {demandee && <Bouton className="lien" onClick={() => changer(null)}>Effacer</Bouton>}
      </p>
    </>
  );
}
