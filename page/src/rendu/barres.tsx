// Barres et colonnes des statistiques. Chaque nombre est un bouton qui ouvre la liste de ce qu'il compte.
import { enTitre, nombre } from '../noyau/format.ts';
import { colonnes } from '../donnees/decompte.ts';
import { periode } from '../donnees/evolution.ts';
import type { LigneStat } from '../donnees/statistiques.ts';
import { annoncer } from './bulle.ts';
import { Bouton } from './elements.tsx';

const HAUTEUR = 72;  // de la plus haute colonne, en pixels

// Une ligne : libellé, barre, nombre. maximum : le plus grand nombre de la carte.
export const LigneBarre = ({ ligne: l, maximum, detail, surAppui }: { ligne: Pick<LigneStat, 'libelle' | 'n'>; maximum: number; detail?: string | null | false; surAppui: () => void }) => (
  <li><Bouton className="ligne-n" onClick={surAppui}>
    <span className="libelle">{enTitre(l.libelle)}{detail && <small>{detail}</small>}</span>
    <span className="barre-n">{l.n > 0 && <span style={{ width: `${100 * l.n / maximum}%` }} />}</span>
    <span className="total">{nombre(l.n)}</span>
  </Bouton></li>
);

// Une colonne par période ; choisie : période de la liste affichée.
export function Histogramme({ evolution, choisie, surPeriode }: { evolution: [number, number][]; choisie: number | null; surPeriode: (tranche: number | null) => void }) {
  const suite = colonnes(evolution), maximum = Math.max(...suite.map((c) => c.n)), haute = suite.findIndex((c) => c.n === maximum);  // seule la plus haute porte son nombre
  return (
    <div className="colonnes" role="group" aria-label="Par période">
      {suite.map((c, k) => (
        <Bouton key={c.tranche} aria-pressed={c.tranche === choisie} aria-label={`${periode(c.tranche)} : ${nombre(c.n)}`} onClick={() => surPeriode(c.tranche === choisie ? null : c.tranche)}
          {...annoncer(periode(c.tranche), [`${nombre(c.n)} au total`])}>
          {k === haute && <span className="sommet">{nombre(c.n)}</span>}
          <span className="colonne-n" style={{ height: `${Math.max(c.n ? 2 : 0, HAUTEUR * c.n / maximum)}px` }} />
          <span className="an">{c.tranche % 100 === 0 || suite.length < 4 ? c.tranche : ''}</span>
        </Bouton>
      ))}
    </div>
  );
}
