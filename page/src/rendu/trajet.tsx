// Lien entre deux personnes, dans le volet : ce que B est pour A, puis les étapes. En toucher une la montre dans le dessin, sans changer A ni B.
import type { RefObject } from 'react';
import { useEffect, useRef } from 'react';
import { annees, nombre, nomComplet, nomCourt, prenom } from '../noyau/format.ts';
import type { PersonneLiee } from '../noyau/modeles.ts';
import type { Chemin, Liaison } from '../donnees/itineraire.ts';
import { DESCEND, MONTE, UNION, autreCommun, enLigneDirecte, sommetDe } from '../donnees/itineraire.ts';
import { direLien } from '../donnees/parente.ts';
import { Discret, Rond } from './elements.tsx';
import type { Places } from './lien.ts';
import { consigne } from './lien.ts';
import type { Pliage } from './volet.tsx';
import { Volet } from './volet.tsx';

interface Propres {
  places: Places;
  liaison: Liaison | null;              // null : une place est vide, ou la réponse n'est pas là
  chemins: Chemin[];                    // le plus court, puis les autres branches
  rang: number;                         // celui que l'on suit
  etape: string | null;
  couleurDe: (p: PersonneLiee) => string;
  pliage: Pliage;
  surRang: (k: number) => void;
  surEtape: (ref: string) => void;
}

export function VoletLien({ places, liaison, chemins, rang, etape, couleurDe, pliage, surRang, surEtape }: Propres) {
  const contenu = useRef<HTMLDivElement>(null), complet = places.every(Boolean), suivi = chemins[rang];
  if (!complet || !liaison || !suivi?.pas.length) {
    const vide = !complet ? consigne(places) : liaison ? 'Rien ne relie ces deux personnes dans cette généalogie.' : '…';
    return <section id="panneau" className="volet" aria-label="Lien entre deux personnes"><div className="consigne-lien" role="status"><h2>{complet && liaison ? 'Aucun lien connu' : 'Lien entre deux personnes'}</h2><Discret>{vide}</Discret></div></section>;
  }
  const b = liaison.chemin.personnes.at(-1)!, branches = chemins.length > 1;
  return (
    <Volet nom="Lien entre deux personnes" pliage={pliage} cle={`${places} ${rang}`} contenu={contenu}
      tete={<><h2 id="phrase">{direLien(b, liaison)}</h2><span className="sous-titre detail-lien">{detailler(liaison, suivi)}</span></>}>
      {branches && (
        <div className="branches-lien" role="group" aria-label="Branches du lien">
          <Rond picto="retour" titre="Branche précédente" disabled={!rang} onClick={() => surRang(rang - 1)} />
          <span role="status">{`Branche ${rang + 1} sur ${chemins.length}`}</span>
          <Rond picto="droite" titre="Branche suivante" disabled={rang === chemins.length - 1} onClick={() => surRang(rang + 1)} />
        </div>
      )}
      <Etapes chemin={suivi} maries={rang ? null : liaison.maries} etape={etape} couleurDe={couleurDe} surEtape={surEtape} contenu={contenu} />
    </Volet>
  );
}

function detailler(liaison: Liaison, suivi: Chemin) {
  if (suivi.pas.includes(UNION)) return liaison.branches.length ? 'Lien le plus court, par mariage.' : 'Lien par mariage, sans ancêtre commun connu.';
  if (enLigneDirecte(suivi)) {
    const directes = liaison.branches.filter((lignes) => lignes.some((l) => l.length === 1)).length, autres = liaison.total - directes;
    return `En ligne directe${directes > 1 ? `, par ${directes} branches` : ''}${autres ? `, et ${autres > 1 ? `${nombre(autres)} autres liens` : '1 autre lien'} de sang` : ''}`;
  }
  const s = sommetDe(suivi), sommet = suivi.personnes[s], autre = autreCommun(suivi);
  if (!s) return 'Parents d’un même enfant, sans ancêtre commun connu.';
  return `Ancêtre${autre ? 's' : ''} commun${autre ? 's' : ''} : ${[sommet, autre].filter((p) => !!p).map(nomCourt).join(' et ')}`;
}

// Ce qu'une étape est pour la précédente.
function dire({ sexe }: PersonneLiee, pas: number, marie: boolean) {
  const f = sexe === 'F';
  if (pas === MONTE) return f ? 'sa mère' : 'son père';
  if (pas === DESCEND) return f ? 'sa fille' : 'son fils';
  return marie ? (f ? 'sa femme' : 'son mari') : f ? 'sa conjointe' : 'son conjoint';
}

function Etapes({ chemin: { personnes, pas }, maries, etape, couleurDe, surEtape, contenu }: { chemin: Chemin; maries: boolean[] | null; contenu: RefObject<HTMLDivElement | null> } & Pick<Propres, 'etape' | 'couleurDe' | 'surEtape'>) {
  const choisie = useRef<HTMLLIElement>(null);
  useEffect(() => {  // touchée dans le dessin : elle se voit aussi dans la liste, sans faire défiler la page
    const [l, c] = [choisie.current, contenu.current];
    if (l && c && (l.offsetTop < c.scrollTop || l.offsetTop + l.offsetHeight > c.scrollTop + c.clientHeight)) c.scrollTo({ top: l.offsetTop - c.clientHeight / 2 });
  }, [etape]);
  return (
    <ol id="etapes">{personnes.map((p, k) => (
      <li key={p.ref} ref={p.ref === etape ? choisie : undefined} style={{ '--teinte': couleurDe(p) } as React.CSSProperties}>
        <button type="button" aria-current={p.ref === etape ? 'step' : undefined} onClick={() => surEtape(p.ref)} title={`Montrer ${prenom(p)} dans le dessin`}>
          <i aria-hidden="true" /><span><b>{nomComplet(p)}</b><small>{[k ? dire(p, pas[k - 1], !!maries?.[k - 1]) : '', annees(p)].filter(Boolean).join(' · ')}</small></span>
        </button>
      </li>
    ))}</ol>
  );
}
