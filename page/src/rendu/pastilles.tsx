// Pastilles sous la recherche : ce que le dessin ajoute ou montre.
import { useRef, useState } from 'react';
import { TELEPHONE, changerAdresse } from '../noyau/adresse.ts';
import { limiter } from '../noyau/calcul.ts';
import { nombre } from '../noyau/format.ts';
import type { NomPicto } from '../noyau/pictos.tsx';
import { Picto } from '../noyau/pictos.tsx';
import { Bouton } from './elements.tsx';

export const Pastille = ({ nom, picto, active, surAppui, ...reste }: { nom: string; picto: NomPicto; active: boolean; surAppui: () => void } & Record<string, unknown>) => (
  <Bouton className="pastille-plan" aria-pressed={active} onClick={surAppui} {...reste}><Picto nom={picto} taille={18} />{nom}</Bouton>
);

const DEGRES = ['1er degré', '2e degré', '3e degré', '4e degré', '5e degré'];  // comme calculs/cousins.rs
const ECART = 6, LARGEUR = 190;  // pixels : du menu à sa pastille ; du menu déroulant (css/app.css)
export const lireCousins = (texte: string | null) => (/^[1-5]$/.test(texte ?? '') ? texte : null);

// nombres : combien de cousins à chaque degré. Le menu se déplie à droite de la pastille, ou se déroule dessous au téléphone ; un choix le referme.
export function PastilleCousins({ choisis, nombres }: { choisis: string | null; nombres: number[] | null }) {
  const menu = useRef<HTMLDivElement>(null), touche = useRef<HTMLButtonElement>(null), [ouvert, setOuvert] = useState(false), degre = Number(choisis ?? 0);
  const placer = () => {
    const { left, right, top, bottom } = touche.current!.getBoundingClientRect(), { style } = menu.current!;
    if (TELEPHONE.matches) Object.assign(style, { left: `${limiter(left, 8, innerWidth - LARGEUR - 8)}px`, top: `${bottom + ECART}px` });
    else Object.assign(style, { left: `${right + ECART}px`, top: `${top}px` });
  };
  return (
    <>
      <button type="button" className="pastille-plan" id="montrer-cousins" ref={touche} aria-pressed={!!degre} aria-expanded={ouvert} popoverTarget="cousins">
        <Picto nom="cousins" taille={18} />{degre ? `Cousins · ${degre}` : 'Cousins'}<Picto nom={TELEPHONE.matches ? 'descendre' : 'droite'} taille={14} /></button>
      <div id="cousins" popover="auto" role="group" aria-label="Cousins de la même génération" ref={menu} onBeforeToggle={(e) => { placer(); setOuvert(e.newState === 'open'); }}>
        {['Aucun', ...DEGRES].map((nom, k) => {
          const n = k ? nombres?.[k - 1] ?? 0 : null;
          return <Bouton key={nom} data-degre={k} aria-pressed={k === degre} disabled={n === 0 && k !== degre} onClick={() => { menu.current!.hidePopover(); changerAdresse({ cousins: k || null }); }}><span>{nom}</span>{n !== null && <small>{nombre(n)}</small>}</Bouton>;
        })}
      </div>
    </>
  );
}
