// Légende d'une coloration, où se choisit la palette ; sur l'arbre et la constellation, un volet où se choisit aussi la variable qui colore.
import type { ReactNode } from 'react';
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { TELEPHONE } from '../noyau/adresse.ts';
import { useCurseurRendu, useMedia, useSession, useSombre } from '../noyau/crochets.ts';
import { Picto } from '../noyau/pictos.tsx';
import { retenir } from '../noyau/session.ts';
import type { Legende as Contenu, Lignee } from '../donnees/coloration.ts';
import { VARIABLES, colorer } from '../donnees/coloration.ts';
import type { Filtres } from '../donnees/filtres.ts';
import { retenue } from '../donnees/filtres.ts';
import { CATEGORIES, DEGRADES } from '../donnees/palettes.ts';
import { ancrer } from './ancrage.ts';
import { animerHauteur } from './animation.ts';
import type { Palettes as Choix } from './couleurs.ts';
import { INCONNUE, cssDe, paletteChoisie } from './couleurs.ts';
import { Bouton } from './elements.tsx';

const LARGEUR = 260;  // de la boîte des palettes (css/app.css), en pixels

// Redessine quand le thème ou une palette change : cssDe donne alors d'autres couleurs. Rend un texte qui dit lesquelles.
export function useTeintes() {
  return [useSombre(), useSession('palette'), useSession('degrade')].join();
}

const useVariable = () => String(useSession('coloration') ?? VARIABLES[0][0]);

// Couleurs d'une lignée selon la variable choisie. Les filtres n'y comptent que pour les générations : ailleurs, une personne garde sa couleur.
export function useColoration(lignee: Lignee | undefined, sens: string | null, retenus: Filtres) {
  const variable = useVariable(), filtres = variable === 'generation' ? retenus : null;
  return useMemo(() => lignee && colorer(variable, lignee, sens, filtres ? (p) => retenue(p, filtres) : undefined), [lignee, sens, variable, filtres]);
}

const Bande = ({ gradient, palettes }: { gradient: string[]; palettes?: Choix }) => (
  <span className="nuancier" style={{ background: `linear-gradient(90deg, ${gradient.map((nom) => cssDe(nom, palettes)).join()})` }} />
);
const Puce = ({ nom, palettes }: { nom: string | null; palettes?: Choix }) => <span className={nom ? 'puce' : 'puce creuse'} style={nom ? { background: cssDe(nom, palettes) } : undefined} />;

// Boîte des palettes, telle qu'à son ouverture : dégradés pour un nombre, couleurs distinctes pour des catégories.
interface Ouverture { legende: Contenu; actuelle: string; place: { left: string; top: string; bottom: string } }

// legende : celle de donnees/coloration.ts ; nom : de la variable. La toucher ouvre les palettes.
export function Legende({ legende, nom }: { legende: Contenu; nom: string }) {
  useTeintes();
  const { classes, gradient, graduations = [] } = legende;
  const id = useId(), boite = useRef<HTMLDivElement>(null), touche = useRef<HTMLElement>(null), [ouverture, setOuverture] = useState<Ouverture | null>(null);
  const ouvrir = { title: 'Changer les couleurs', popoverTarget: id, onClick: (e: React.MouseEvent<HTMLElement>) => { touche.current = e.currentTarget; } };
  const bouts = graduations.length ? ` : de ${graduations[0][1]} à ${graduations.at(-1)![1]}` : '';
  return (
    <>
      <ul className="legende">
        {classes?.map(([c, texte], k) => <li key={c}><Bouton {...ouvrir} tabIndex={k ? -1 : 0}><Puce nom={c} />{texte}</Bouton></li>)}
        {gradient && (
          <li><Bouton {...ouvrir} className="degrade" aria-label={`${nom}${bouts}. Changer les couleurs`}><Bande gradient={gradient} />
            {graduations.map(([part, texte]) => <i key={part} style={{ left: `${100 * part}%` }}>{texte}</i>)}</Bouton></li>
        )}
      </ul>
      <div className="boite palettes" popover="auto" role="group" aria-label="Palettes de couleurs" id={id} ref={boite} style={ouverture?.place}
        onBeforeToggle={(e) => { if (e.newState === 'open') setOuverture({ legende, actuelle: paletteChoisie(cleDe(classes)), place: ancrer(touche.current!, LARGEUR) }); }}>
        {ouverture && <Palettes {...ouverture} surChoix={(choix) => { boite.current!.hidePopover(); retenir(choix); }} />}
      </div>
    </>
  );
}

// Un bouton par palette proposée, et ce qu'en retient la session : rien pour la première, celle d'origine.
const palettesDe = ({ classes }: Contenu, actuelle: string, surChoix: (choix: Record<string, string | null>) => void) => (classes ? CATEGORIES : DEGRADES).map(([valeur, nom], k) => (
  { valeur, nom, attributs: { 'data-palette': valeur, 'aria-pressed': valeur === actuelle, onClick: () => surChoix({ [cleDe(classes)]: k ? valeur : null }) } }));
const cleDe = (classes: Contenu['classes']) => (classes ? 'palette' : 'degrade');

function Palettes({ legende, actuelle, surChoix }: Ouverture & { surChoix: (choix: Record<string, string | null>) => void }): ReactNode {
  const { classes, gradient } = legende;
  return palettesDe(legende, actuelle, surChoix).map(({ valeur, nom, attributs }) => (
    <Bouton key={valeur} {...attributs}>
      <span>{nom}</span>
      {classes ? <span className="puces">{classes.filter(([c]) => c && c !== INCONNUE).map(([c]) => <Puce key={c} nom={c} palettes={{ palette: valeur }} />)}</span>
        : <Bande gradient={gradient!} palettes={{ degrade: valeur }} />}
    </Bouton>
  ));
}

// --- Volet de l'arbre et de la constellation ---

type Panneau = 'variables' | 'palette' | null;  // ce qui est déplié au-dessus des couleurs

/* Ordinateur : les couleurs toujours visibles ; toucher le bloc, où que ce soit, déplie au-dessus le choix de la variable, ou le replie. Téléphone : une
   pastille au nom de la variable, qui ouvre la légende entière à la place de la fiche (`ouverte`). surOuvrir(oui) y est demandé. palettes : celles du dessin. */
export function VoletLegende({ legende, palettes, ouverte, surOuvrir }: { legende: Contenu | null; palettes?: Choix; ouverte: boolean; surOuvrir: (oui: boolean) => void }) {
  useTeintes();
  const telephone = useMedia(TELEPHONE), variable = useVariable(), [, nom, court] = VARIABLES.find(([cle]) => cle === variable)!, [panneau, setPanneau] = useState<Panneau>(null);
  const volet = useRef<HTMLElement>(null), ligne = useRef<HTMLDivElement>(null), entiere = !telephone || ouverte, aPalettes = !!legende && variable !== 'domaine' && !!(legende.gradient || legende.classes?.length);
  const montre: Panneau = !entiere ? null : panneau === 'palette' && aPalettes ? 'palette' : telephone ? 'variables' : panneau === 'palette' ? null : panneau;
  const deplier = (p: Panneau) => animerHauteur(volet.current!, () => setPanneau(p));
  // Au téléphone, la ligne qui glisse s'ouvre sur la variable choisie.
  useLayoutEffect(() => {
    const choisie = telephone && montre === 'variables' ? ligne.current!.querySelector<HTMLElement>('[aria-pressed="true"]') : null;
    if (choisie) ligne.current!.scrollLeft = choisie.offsetLeft - (ligne.current!.clientWidth - choisie.offsetWidth) / 2;
  }, [telephone, montre]);
  // Toucher le dessin replie le choix.
  useEffect(() => {
    if (!panneau) return;
    const ailleurs = (e: PointerEvent) => { if (!telephone && !volet.current!.contains(e.target as Node)) deplier(null); };
    document.addEventListener('pointerdown', ailleurs);
    return () => document.removeEventListener('pointerdown', ailleurs);
  }, [panneau, telephone]);
  useCurseurRendu(ouverte, () => (ouverte ? '#variable' : '#ouvrir-legende'));
  if (!entiere) return <Bouton className="pastille-plan" id="ouvrir-legende" title={`Couleurs : ${nom}`} aria-label={`Couleurs : ${nom}`} onClick={() => surOuvrir(true)}>{court}</Bouton>;

  const replier = () => { if (telephone) { setPanneau(null); surOuvrir(false); } else deplier(panneau === 'variables' ? null : 'variables'); };
  const { classes, gradient, graduations = [] } = legende ?? {};
  return (
    <section id="legende" className="volet" aria-label="Couleurs" ref={volet} onClick={(e) => { if (!telephone && !(e.target as Element).closest('button')) replier(); }}>
      {montre === 'variables' && (
        <div id="variables" role="group" aria-label="Colorer selon" ref={ligne}>
          {VARIABLES.map(([v, entier, abrege]) => <Bouton key={v} className="choix-plan" data-variable={v} aria-pressed={v === variable} aria-label={entier} title={entier} onClick={() => retenir({ coloration: v })}>{abrege}</Bouton>)}
        </div>
      )}
      {montre === 'palette' && (
        <div id="palettes" role="group" aria-label="Palettes de couleurs">
          <span className="discret">Palette</span>
          {palettesDe(legende!, paletteChoisie(cleDe(classes)), retenir).map(({ valeur, nom: nomPalette, attributs }) => (
            <Bouton key={valeur} {...attributs} aria-label={nomPalette} title={nomPalette}
              style={{ background: classes ? enBandes(classes.filter(([c]) => c !== INCONNUE).map(([c]) => cssDe(c, { ...palettes, palette: valeur }))) : enDegrade(gradient!.map((c) => cssDe(c, { ...palettes, degrade: valeur }))) }} />
          ))}
        </div>
      )}
      <div className="entete-volet">
        <button type="button" id="variable" aria-expanded={montre === 'variables'} title={telephone ? 'Fermer la légende' : 'Changer la variable'} onClick={replier}><Picto nom="palette" /><b>{nom}</b></button>
        {aPalettes && <Bouton className="chevron" id="regler-palette" aria-label="Régler la palette" title="Régler la palette" aria-pressed={montre === 'palette'} onClick={() => deplier(montre === 'palette' ? null : 'palette')}><Picto nom="pignon" taille={18} /></Bouton>}
        <Bouton className="chevron replier" tabIndex={-1} aria-hidden="true" onClick={replier}><Picto nom={telephone || montre ? 'descendre' : 'monter'} taille={18} /></Bouton>
      </div>
      <div id="couleurs">
        {classes?.length === 0 && <p className="discret">Aucune valeur connue</p>}
        {classes && classes.length > 0 && <ul className="legende">{classes.map(([c, texte]) => <li key={c}><Puce nom={c} palettes={palettes} />{texte}</li>)}</ul>}
        {gradient && <div className="echelle"><Bande gradient={gradient} palettes={palettes} />{graduations.map(([part, texte]) => <i key={part} style={{ '--part': part } as React.CSSProperties}>{texte}</i>)}</div>}
      </div>
    </section>
  );
}

const enDegrade = (couleurs: string[]) => `linear-gradient(90deg, ${couleurs.join()})`;
const enBandes = (couleurs: string[]) => enDegrade(couleurs.map((c, k) => `${c} ${100 * k / couleurs.length}% ${100 * (k + 1) / couleurs.length}%`));
