// Bouton « lien » de l'arbre et pastille des deux places. Montre l'état du mode et rapporte les appuis ; les choix se font dans pages/Arbre.tsx.
import { useEffect } from 'react';
import { Picto } from '../noyau/pictos.tsx';
import { Bouton, Rond } from './elements.tsx';

const DUREE_ANNONCE = 5000;

export interface Nomme { prenom: string; complet: string }
export interface Annonce { place: number; texte: string }  // cette place vient de changer ; le texte dit pourquoi, s'il y a lieu

interface Propres {
  noms: (Nomme | null)[] | null;      // null : le mode est fermé
  active: number | null;              // place à remplir par la prochaine personne choisie
  annonce: Annonce | null;
  surBouton: () => void;              // ouvrir ou quitter
  surPlace: (k: number) => void;      // place 1 ou 2 touchée
  surRecherche: () => void;           // choisir par la recherche
  surPoubelle: () => void;            // vider la place à remplir
  surFinAnnonce: () => void;
}

export function PastilleLien({ noms, active, annonce, surBouton, surPlace, surRecherche, surPoubelle, surFinAnnonce }: Propres) {
  useEffect(() => {
    if (!annonce) return;
    const fin = setTimeout(surFinAnnonce, DUREE_ANNONCE);
    return () => clearTimeout(fin);
  }, [annonce]);
  const consigne = annonce ? annonce.texte : active ? 'Touchez quelqu’un, ou' : '', choix = !annonce && !!active;  // une personne est attendue : la recherche et la poubelle sont proposées
  const vider = active && noms?.every(Boolean) ? `Retirer ${noms[active - 1]!.complet}` : 'Quitter le lien', titre = noms ? 'Quitter le lien' : 'Lien entre deux personnes';
  return (
    <div id="lien-deux" className={noms ? 'ouvert' : ''} role="group" aria-label="Lien entre deux personnes">
      <p id="consigne" role="status" hidden={!consigne}><span>{consigne}</span> <Bouton id="chercher-place" hidden={!choix} onClick={surRecherche}>cherchez</Bouton>
        <Bouton id="vider-place" hidden={!choix} title={vider} aria-label={vider} onClick={surPoubelle}><Picto nom="poubelle" /></Bouton></p>
      <div id="places" hidden={!noms}>
        {[1, 2].map((k) => {
          const nom = noms?.[k - 1], intitule = nom ? `Personne ${k} : ${nom.complet}. Toucher pour la changer` : `Personne ${k} : à choisir`;
          return (
            <Bouton key={k} className={annonce?.place === k ? 'place changee' : 'place'} id={`place-${k}`} aria-pressed={active === k} title={intitule} aria-label={intitule} onClick={() => surPlace(k)}>
              <i>{k}</i><b>{nom ? nom.prenom : 'à choisir'}</b></Bouton>
          );
        })}
      </div>
      <Rond picto="lien" titre={titre} id="lier" aria-pressed={!!noms} onClick={surBouton} />
    </div>
  );
}
