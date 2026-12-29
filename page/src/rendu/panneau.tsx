// Panneau de la personne choisie, le même sur chaque écran : résumé ou fiche complète, lien de parenté, actions.
import type { ReactNode } from 'react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { changerAdresse, adresseEcran } from '../noyau/adresse.ts';
import { envoyer } from '../noyau/api.ts';
import { useIci, useParametre } from '../noyau/crochets.ts';
import { nomComplet, nomCourt } from '../noyau/format.ts';
import { signaler, tenter } from '../noyau/message.ts';
import type { Fiche, Parente } from '../noyau/modeles.ts';
import type { NomPicto } from '../noyau/pictos.tsx';
import { Picto } from '../noyau/pictos.tsx';
import { chargerParente, phraseDuLien } from '../donnees/parente.ts';
import { refermer } from './animation.ts';
import { Apparentes } from './consanguinite.tsx';
import { Bouton, Discret, Rond } from './elements.tsx';
import { FicheComplete, Identite, Resume } from './fiche.tsx';

export interface LienDeParente { fiche: Fiche; parente: Parente; demande: boolean }

// Lien de cette personne avec celle demandée (paramètre `lien`), sinon avec la personne centrale par défaut. Le précédent reste jusqu'à l'arrivée du
// suivant. Null : c'est la même personne.
export function useParente(fiche: Fiche | null, centrale: string): LienDeParente | null {
  const demandee = useParametre('lien'), autre = demandee ?? centrale, [lien, setLien] = useState<LienDeParente | null>(null), soi = fiche?.ref === autre;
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
  surLien?: () => void;               // l'autre personne du lien vient de changer dans l'adresse
  surBranches?: (ancetre: string) => void;  // montrer ici les branches qui mènent à cet ancêtre commun
  vers: [chemin: string, picto: NomPicto, texte: string];
  classes?: string;
  legende?: ReactNode;
  children?: ReactNode;               // boutons propres à l'écran, avant et après ceux-ci
  apres?: ReactNode;
}

export function Panneau({ fiche, arrivee, lien, centrale, chercherPersonne, surChoix, surValeur, surCentrale, surLien, surBranches, vers: [chemin, picto, texte], classes = '', legende, children, apres }: Propres) {
  const demandee = useParametre('fiche') !== null, volet = useRef<HTMLElement>(null), contenu = useRef<HTMLDivElement>(null), etait = useRef(false);
  const ouverte = demandee && !!fiche && (arrivee || etait.current);  // elle s'ouvre une fois arrivée ; déjà ouverte, elle garde la précédente en attendant
  const [refus, setRefus] = useState(0), [enCours, setEnCours] = useState(false);
  useIci();  // le lien vers l'autre écran porte la personne et les filtres en cours
  useLayoutEffect(() => { etait.current = ouverte; }, [ouverte]);
  useLayoutEffect(() => { contenu.current!.scrollTop = 0; }, [fiche, ouverte]);

  const retenir = async (champ: string, fichier: number) => {
    const retenue = await tenter(() => envoyer('PUT', `/api/personnes/${encodeURIComponent(fiche!.ref)}/valeurs`, { champ, fichier }));
    if (retenue) surValeur(); else setRefus((n) => n + 1);
  };
  const choisirCentrale = async () => {
    setEnCours(true);
    await tenter(async () => {
      await envoyer('PUT', '/api/centrale', { ref: fiche!.ref });
      signaler(`${nomComplet(fiche!)} est la personne centrale par défaut`);
      surCentrale(fiche!.ref);
    });
    setEnCours(false);
  };
  return (
    <section id="panneau" className={['carte', classes, ouverte && 'ouvert'].filter(Boolean).join(' ')} aria-label="Personne sélectionnée" ref={volet}>
      <div className="tete">
        <div id="identite">{fiche && <Identite personne={fiche} />}</div>
        <Rond picto="fermer" titre="Fermer la fiche" id="fermer-fiche" hidden={!ouverte} onClick={() => refermer(volet.current!, () => changerAdresse({ fiche: null }))} />
      </div>
      <div id="contenu" ref={contenu}>
        {fiche && (ouverte ? <FicheComplete key={`${fiche.ref} ${refus}`} fiche={fiche} surChoix={surChoix} surValeur={retenir} /> : <Resume fiche={fiche} surChoix={surChoix} />)}
        {fiche && <Apparentes fiche={fiche} complete={ouverte} surChoix={surChoix} surBranches={surBranches} />}
      </div>
      <div id="parente">{fiche && <LienParente lien={lien} chercherPersonne={chercherPersonne} surLien={surLien} />}</div>
      {legende && <div id="place-legende" hidden={ouverte}>{legende}</div>}
      <div className="actions">
        <Bouton className="plein" id="voir-fiche" hidden={ouverte} onClick={() => changerAdresse({ fiche: 1 })}><Picto nom="fiche" />Voir la fiche</Bouton>
        {children}
        <Link className="contour autre-ecran" to={adresseEcran(chemin)}><Picto nom={picto} />{texte}</Link>
        <Bouton className="contour" id="centrale" hidden={!ouverte || fiche?.ref === centrale} disabled={enCours} onClick={choisirCentrale}>Personne centrale par défaut</Bouton>
        {apres}
      </div>
    </section>
  );
}

function LienParente({ lien, chercherPersonne, surLien }: Pick<Propres, 'lien' | 'chercherPersonne' | 'surLien'>) {
  const demandee = useParametre('lien'), changer = (ref: string | null) => { changerAdresse({ lien: ref }); surLien?.(); };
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
