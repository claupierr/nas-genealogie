// Volet d'une liste, à côté de la carte ou des statistiques : titre, sous-titre, bouton Fermer, contenu qui défile.
import type { ReactNode } from 'react';
import { useLayoutEffect, useRef } from 'react';
import { refermer } from './animation.ts';
import { Rond } from './elements.tsx';

// ouvert : demandé par l'utilisateur, donc montré aussi sur téléphone et refermable ; cle : change avec la liste, qui revient alors en haut
export function Volet({ nom, ouvert, cache = false, titre, sousTitre, cle, surFermer, children }: {
  nom: string; ouvert: boolean; cache?: boolean; titre: string; sousTitre: string; cle: unknown; surFermer: () => void; children?: ReactNode;
}) {
  const volet = useRef<HTMLElement>(null), contenu = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { contenu.current!.scrollTop = 0; }, [cle]);
  return (
    <section id="liste" className={ouvert ? 'carte ouvert' : 'carte'} aria-label={nom} hidden={cache} ref={volet}>
      <div className="tete"><div><h2>{titre}</h2><p className="discret" id="sous-titre">{sousTitre}</p></div>
        <Rond picto="fermer" titre="Fermer" id="fermer-liste" hidden={!ouvert} onClick={() => refermer(volet.current!, surFermer)} /></div>
      <div id="liste-contenu" ref={contenu}>{children}</div>
    </section>
  );
}
