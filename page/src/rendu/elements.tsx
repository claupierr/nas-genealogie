// Petits éléments que partagent les écrans.
import type { ComponentProps, ReactNode } from 'react';
import { Link } from 'react-router';
import type { NomPicto } from '../noyau/pictos.tsx';
import { Picto } from '../noyau/pictos.tsx';

export const Bouton = (proprietes: ComponentProps<'button'>) => <button type="button" {...proprietes} />;

// Bouton rond à icône : son intitulé se lit au survol, et par les lecteurs d'écran.
export const Rond = ({ picto, titre, ...reste }: { picto: NomPicto; titre: string } & ComponentProps<'button'>) => (
  <button type="button" className="rond" title={titre} aria-label={titre} {...reste}><Picto nom={picto} /></button>
);

export const Discret = ({ children }: { children: ReactNode }) => <p className="discret">{children}</p>;

export const TitreEtDetail = ({ titre, detail }: { titre: string; detail: string }) => <span><b>{titre}</b><small>{detail}</small></span>;

// Ligne d'une liste, à toucher : un titre, et un détail dessous.
export const BoutonLigne = ({ titre, detail, surAppui }: { titre: string; detail: string; surAppui: () => void }) => (
  <Bouton className="proche" onClick={surAppui}><TitreEtDetail titre={titre} detail={detail} /></Bouton>
);
export const Ligne = (proprietes: ComponentProps<typeof BoutonLigne>) => <li><BoutonLigne {...proprietes} /></li>;

export const VersFiche = ({ reference, texte }: { reference: string; texte: string }) => <Link to={`/?personne=${encodeURIComponent(reference)}&fiche=1`}>{texte}</Link>;

// Boutons d'un même choix, marqués `data-<cle>="valeur"`.
export function Segments({ nom, cle, choix, actif, surChoix }: { nom: string; cle: string; choix: [valeur: string, texte: string, titre?: string][]; actif: string; surChoix: (valeur: string) => void }) {
  return (
    <div className="segments" role="group" aria-label={nom}>
      {choix.map(([valeur, texte, titre]) => (
        <Bouton key={valeur} {...{ [`data-${cle}`]: valeur }} title={titre} aria-label={titre} aria-pressed={valeur === actif} onClick={() => surChoix(valeur)}>{texte}</Bouton>
      ))}
    </div>
  );
}

// Entête d'une carte de réglages : pastille, titre, explication.
export const Tete = ({ picto, teinte, titre, children }: { picto: NomPicto; teinte: string; titre: string; children?: ReactNode }) => (
  <div className="tete"><span className="pastille" data-teinte={teinte}><Picto nom={picto} /></span><div><h2>{titre}</h2>{children}</div></div>
);
