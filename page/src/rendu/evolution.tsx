// Graphes d'évolution, par périodes glissantes. Courbe : valeur centrale en trait net, étendue habituelle en fond clair. Aires : parts empilées jusqu'à 100 %.
// Toucher une période ouvre la liste de ce qu'elle compte ; dans les aires, celle de la valeur touchée.
import type { MouseEvent, ReactNode } from 'react';
import { useRef } from 'react';
import type { Mots, Point, PointParts } from '../donnees/evolution.ts';
import { ANS_PAR_TRANCHE, ASSEZ, colonne, decouper, dire, direParts, disposer, empiler, periode, reperes, toucher } from '../donnees/evolution.ts';
import { annoncer } from './bulle.ts';
import { cssDe } from './couleurs.ts';
import { Bouton } from './elements.tsx';

const [L, H] = [340, 190], MARGES = { gauche: 32, droite: 10, haut: 10, bas: 24 }, SEULE = 6;  // SEULE : demi-largeur de ce qui n'a pas de voisine
const HAUTEUR = H - MARGES.haut - MARGES.bas;

interface Axes { de: number; a: number; pas: number; sommet: number }
type Mesure = (v: number) => number;
interface Places { x: Mesure; y: Mesure; occuper: (tranche: number) => { gauche: number; largeur: number } }

const suivre = (coins: number[][]) => coins.map(([u, v]) => `${u.toFixed(1)},${v.toFixed(1)}`).join(' L');

// Place d'une année, d'une valeur, et de la colonne d'une période.
function placer({ de, a, sommet }: Axes): Places {
  const x = (annee: number) => MARGES.gauche + (annee - de) / (a - de) * (L - MARGES.gauche - MARGES.droite);
  return { x, y: (v) => H - MARGES.bas - v / sommet * HAUTEUR, occuper: (tranche) => { const [gauche, droite] = colonne(tranche).map(x); return { gauche, largeur: droite - gauche }; } };
}

// Coins de la ligne qui passe par ces périodes, en leur milieu ; une période seule a une largeur à elle. valeurDe(p)
const ligne = <P extends { tranche: number }>(suite: P[], x: Mesure, y: Mesure, valeurDe: (p: P) => number) => suite.flatMap((p) => {
  const milieu = x(p.tranche + ANS_PAR_TRANCHE / 2);
  return (suite.length > 1 ? [milieu] : [milieu - SEULE, milieu + SEULE]).map((u) => [u, y(valeurDe(p))]);
});

// Contour fermé entre les valeurs basse et haute de périodes voisines. bornesDe(p) : [basse, haute]
function contour<P extends { tranche: number }>(suite: P[], x: Mesure, y: Mesure, bornesDe: (p: P) => [number, number]) {
  const bord = (cote: 0 | 1) => ligne(suite, x, y, (p) => bornesDe(p)[cote]);
  return `M${suivre([...bord(1), ...bord(0).reverse()])}Z`;
}

// Années en bas, valeurs à gauche, le dessin, puis un bouton par période, sur toute la hauteur. textesDe(p) ; surClic(p, e, graphe)
function Graphe<P extends { tranche: number }>({ nom, axes, points, textesDe, surClic, children }: {
  nom: string; axes: Axes; points: P[]; textesDe: (p: P) => string[]; surClic: (p: P, e: MouseEvent<HTMLElement>, graphe: DOMRect) => void; children: ReactNode;
}) {
  const { x, y, occuper } = placer(axes), graphe = useRef<SVGSVGElement>(null);
  const valeurs = Array.from({ length: Math.floor(axes.sommet / axes.pas) + 1 }, (_, k) => k * axes.pas);
  return (
    <div className="evolution" role="group" aria-label={nom}>
      <svg viewBox={`0 0 ${L} ${H}`} aria-hidden="true" ref={graphe}>
        {valeurs.map((v) => <line key={v} x1={MARGES.gauche} x2={L - MARGES.droite} y1={y(v)} y2={y(v)} />)}
        {valeurs.map((v) => <text key={v} x={MARGES.gauche - 7} y={y(v) + 4} textAnchor="end">{v}</text>)}
        {reperes(axes.de, axes.a).map((t) => <text key={t} x={Math.min(x(t), L - 16)} y={H - 6} textAnchor="middle">{t}</text>)}
        {children}
      </svg>
      {points.map((p) => {
        const textes = textesDe(p), { tranche } = p, { gauche, largeur } = occuper(tranche);
        return (
          <Bouton key={tranche} data-tranche={tranche} aria-label={`${periode(tranche)} : ${textes.join(', ')}`} style={{ left: `${100 * gauche / L}%`, width: `${100 * largeur / L}%` }}
            onClick={(e) => surClic(p, e, graphe.current!.getBoundingClientRect())} {...annoncer(periode(tranche), textes)} />
        );
      })}
    </div>
  );
}

// mots : voir donnees/evolution.ts ; surPeriode(tranche)
export function Courbe({ points, mots, surPeriode }: { points: Point[]; mots: Mots; surPeriode: (tranche: number) => void }) {
  const { bandes, ...axes } = disposer(points), { x, y } = placer(axes);
  return (
    <Graphe nom={`Évolution, sur ${ANS_PAR_TRANCHE} ans glissants`} axes={axes} points={points} textesDe={(p) => dire(p, mots)} surClic={(p) => surPeriode(p.tranche)}>
      {bandes.map((bande) => <path key={bande[0].tranche} className="bande" d={contour(bande, x, y, (p) => [p.bas!, p.haut!])} />)}
      {decouper(points).map(({ sur, suite }) => <path key={suite[0].tranche} className={sur ? 'mediane' : 'mediane incertaine'} d={`M${suivre(ligne(suite, x, y, (p) => p.valeur))}`} />)}
    </Graphe>
  );
}

// ordre : valeurs, de bas en haut ; couleurDe(valeur) : nom de donnees/coloration.ts ; surPart(tranche, valeur, ou undefined pour toute la période)
export function Aires({ points, ordre, qui, couleurDe, surPart }: { points: PointParts[]; ordre: string[]; qui: string; couleurDe: (valeur: string) => string | null; surPart: (tranche: number, valeur?: string) => void }) {
  const { de, a, valeurs, suites } = empiler(points, ordre), axes = { de, a, pas: 25, sommet: 100 }, { x, y, occuper } = placer(axes);
  const surClic = (p: PointParts, e: MouseEvent<HTMLElement>, graphe: DOMRect) => {
    const suite = suites.find((s) => s.some((q) => q.tranche === p.tranche))!, k = suite.findIndex((q) => q.tranche === p.tranche);
    const bouton = e.currentTarget.getBoundingClientRect(), hauteur = (e.clientY - graphe.top) / graphe.height * H;
    surPart(p.tranche, e.detail ? toucher(suite, k, (e.clientX - bouton.left) / bouton.width, 100 * (H - MARGES.bas - hauteur) / HAUTEUR) : undefined);  // detail nul : au clavier
  };
  return (
    <Graphe nom={`Parts, sur ${ANS_PAR_TRANCHE} ans glissants`} axes={axes} points={points} textesDe={(p) => direParts(p, qui)} surClic={surClic}>
      {suites.map((suite) => [
        ...valeurs.filter((v) => suite.some((p) => p.parts[v])).map((v) => <path key={`${suite[0].tranche} ${v}`} className="aire" fill={cssDe(couleurDe(v))} d={contour(suite, x, y, (p) => p.etages.get(v)!)} />),
        ...suite.filter((p) => p.n < ASSEZ).map((p) => { const { gauche, largeur } = occuper(p.tranche); return <rect key={p.tranche} className="voile" x={gauche} y={MARGES.haut} width={largeur} height={HAUTEUR} />; })])}
    </Graphe>
  );
}
