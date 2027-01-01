// Pastille d'une carte de statistiques : la toucher explique son graphe et ce qu'elle compte.
import { useId, useRef, useState } from 'react';
import type { NomPicto } from '../noyau/pictos.tsx';
import { Picto } from '../noyau/pictos.tsx';
import type { Explication } from '../donnees/statistiques.ts';
import { ancrer } from './ancrage.ts';
import { Bouton } from './elements.tsx';

const LARGEUR = 300;  // de la boîte (css/app.css), en pixels

// Sans rien à expliquer, une pastille grise, qui ne se touche pas.
export function Pastille({ picto, titre, explication: { reperes, lignes } }: { picto: NomPicto; titre: string; explication: Explication }) {
  const id = useId(), bouton = useRef<HTMLButtonElement>(null), [place, setPlace] = useState<ReturnType<typeof ancrer>>();
  if (!reperes.length && !lignes.length) return <span className="pastille" data-teinte="gris"><Picto nom={picto} /></span>;
  return (
    <>
      <Bouton className="pastille" data-teinte="bleu" title="Explication" aria-label={`${titre} : explication`} popoverTarget={id} ref={bouton}><Picto nom={picto} /></Bouton>
      <div className="boite explication" popover="auto" role="group" aria-label={`${titre} : explication`} id={id} style={place}
        onBeforeToggle={(e) => { if (e.newState === 'open') setPlace(ancrer(bouton.current!, LARGEUR)); }}>
        <b>{titre}</b>
        {reperes.length > 0 && <ul>{reperes.map(([signe, texte]) => <li key={signe}><i className={signe} />{texte}</li>)}</ul>}
        {lignes.map((texte) => <p key={texte}>{texte}</p>)}
      </div>
    </>
  );
}
