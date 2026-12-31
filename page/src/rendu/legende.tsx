// Légende d'une coloration, où se choisit la palette, et choix de la variable qui colore.
import type { ReactNode } from 'react';
import { useId, useMemo, useRef, useState } from 'react';
import { limiter } from '../noyau/calcul.ts';
import { useSession, useSombre } from '../noyau/crochets.ts';
import { retenir } from '../noyau/session.ts';
import type { Legende as Contenu, Lignee } from '../donnees/coloration.ts';
import { VARIABLES, colorer } from '../donnees/coloration.ts';
import type { Filtres } from '../donnees/filtres.ts';
import { retenue } from '../donnees/filtres.ts';
import { CATEGORIES, DEGRADES } from '../donnees/palettes.ts';
import { Choix } from './champs.tsx';
import { INCONNUE, cssDe, paletteChoisie } from './couleurs.ts';
import { Bouton } from './elements.tsx';

const LARGEUR = 260;  // de la boîte des palettes (css/app.css), en pixels

type Palettes = Parameters<typeof cssDe>[1];

// Redessine quand le thème ou une palette change : cssDe donne alors d'autres couleurs. Rend un texte qui dit lesquelles.
export function useTeintes() {
  return [useSombre(), useSession('palette'), useSession('degrade')].join();
}

export const useVariable = () => String(useSession('coloration') ?? VARIABLES[0][0]);

// Couleurs d'une lignée selon la variable choisie. Les filtres n'y comptent que pour les générations : ailleurs, une personne garde sa couleur.
export function useColoration(lignee: Lignee | undefined, sens: string | null, retenus: Filtres) {
  const variable = useVariable(), filtres = variable === 'generation' ? retenus : null;
  return useMemo(() => lignee && colorer(variable, lignee, sens, filtres ? (p) => retenue(p, filtres) : undefined), [lignee, sens, variable, filtres]);
}

const Bande = ({ gradient, palettes }: { gradient: string[]; palettes?: Palettes }) => (
  <span className="nuancier" style={{ background: `linear-gradient(90deg, ${gradient.map((nom) => cssDe(nom, palettes)).join()})` }} />
);
const Puce = ({ nom, palettes }: { nom: string | null; palettes?: Palettes }) => (
  <span className={nom ? 'puce' : 'puce creuse'} style={nom ? { background: cssDe(nom, palettes) } : undefined} />
);

// Boîte des palettes, telle qu'à son ouverture : dégradés pour un nombre, couleurs distinctes pour des catégories.
interface Ouverture { legende: Contenu; actuelle: string; place: { left: string; top: string; bottom: string } }

// Sous la légende, ou au-dessus si elle est en bas de l'écran.
function placer(touche: HTMLElement) {
  const { left, top, bottom } = touche.getBoundingClientRect(), dessous = bottom < innerHeight / 2;
  return { left: `${limiter(left, 8, innerWidth - LARGEUR - 8)}px`, top: dessous ? `${bottom + 8}px` : 'auto', bottom: dessous ? 'auto' : `${innerHeight - top + 8}px` };
}

// legende : celle de donnees/coloration.ts ; nom : de la variable. La toucher ouvre les palettes.
export function Legende({ legende, nom }: { legende: Contenu; nom: string }) {
  useTeintes();
  const { classes, gradient, graduations = [], inconnu } = legende, cle = classes ? 'palette' : 'degrade';
  const id = useId(), boite = useRef<HTMLDivElement>(null), touche = useRef<HTMLElement>(null), [ouverture, setOuverture] = useState<Ouverture | null>(null);
  const ouvrir = { title: 'Changer les couleurs', popoverTarget: id, onClick: (e: React.MouseEvent<HTMLElement>) => { touche.current = e.currentTarget; } };
  const bouts = graduations.length ? ` : de ${graduations[0][1]} à ${graduations.at(-1)![1]}` : '';
  return (
    <>
      <ul className="legende">
        {classes?.map(([c, texte], k) => <li key={texte}><Bouton {...ouvrir} tabIndex={k ? -1 : 0}><Puce nom={c} />{texte}</Bouton></li>)}
        {gradient && (
          <li><Bouton {...ouvrir} className="degrade" aria-label={`${nom}${bouts}. Changer les couleurs`}><Bande gradient={gradient} />
            {graduations.map(([part, texte]) => <i key={part} style={{ left: `${100 * part}%` }}>{texte}</i>)}</Bouton></li>
        )}
        {gradient && inconnu && <li><Puce nom={null} />{inconnu}</li>}
      </ul>
      <div className="boite palettes" popover="auto" role="group" aria-label="Palettes de couleurs" id={id} ref={boite} style={ouverture?.place}
        onBeforeToggle={(e) => { if (e.newState === 'open') setOuverture({ legende, actuelle: paletteChoisie(cle), place: placer(touche.current!) }); }}>
        {ouverture && <Palettes {...ouverture} surChoix={(choix) => { boite.current!.hidePopover(); retenir(choix); }} />}
      </div>
    </>
  );
}

function Palettes({ legende: { classes, gradient }, actuelle, surChoix }: Ouverture & { surChoix: (choix: Record<string, string | null>) => void }): ReactNode {
  return (classes ? CATEGORIES : DEGRADES).map(([valeur, nom], k) => (
    <Bouton key={valeur} data-palette={valeur} aria-pressed={valeur === actuelle} onClick={() => surChoix({ [classes ? 'palette' : 'degrade']: k ? valeur : null })}>
      <span>{nom}</span>
      {classes ? <span className="puces">{classes.filter(([c]) => c && c !== INCONNUE).map(([c]) => <Puce key={c} nom={c} palettes={{ palette: valeur }} />)}</span>
        : <Bande gradient={gradient!} palettes={{ degrade: valeur }} />}
    </Bouton>
  ));
}

// Liste des variables et légende. Le choix est retenu dans la session, que suivent les dessins.
export function ChoixCouleur({ legende }: { legende: Contenu | null }) {
  const variable = useVariable(), choix = VARIABLES as [string, string][];
  return (
    <>
      <Choix aria-label="Colorer selon" valeur={variable} surValeur={(coloration) => retenir({ coloration })} choix={choix} />
      {legende && <Legende legende={legende} nom={choix.find(([v]) => v === variable)?.[1] ?? ''} />}
    </>
  );
}
