// Recherche d'une personne : le champ posé sur l'arbre et la constellation, qui en reçoit une, ou deux pour un lien ; et le panneau des autres écrans.
import type { FocusEvent, KeyboardEvent, RefObject } from 'react';
import { useEffect, useImperativeHandle, useRef, useState } from 'react';
import { TELEPHONE } from '../noyau/adresse.ts';
import { lire } from '../noyau/api.ts';
import { useCurseurRendu, useMedia } from '../noyau/crochets.ts';
import { nomComplet, vie } from '../noyau/format.ts';
import type { Personne } from '../noyau/modeles.ts';
import { Picto } from '../noyau/pictos.tsx';
import type { NomPicto } from '../noyau/pictos.tsx';
import { connaitre, connue, recentes } from '../donnees/recents.ts';
import { useFrappe } from '../gestes/frappe.ts';
import { Bouton, Rond, TitreEtDetail } from './elements.tsx';
import type { ModeLien } from './lien.ts';

const MONTREES = 5;
const INVITE = 'Prénom, nom ou commune';

// Personnes que le serveur trouve, `pour` quel texte (vide : aucun encore), et ce qu'il faut dire s'il n'y en a pas.
function useTrouvees() {
  const [trouvees, setTrouvees] = useState<Personne[]>([]), [vide, setVide] = useState(''), [pour, setPour] = useState(''), demande = useRef<AbortController>(null);
  useEffect(() => () => demande.current?.abort(), []);
  const chercher = async (saisie: string) => {
    demande.current?.abort();
    const { signal } = demande.current = new AbortController(), texte = saisie.trim();
    try {
      const recues = texte ? await lire<Personne[]>(`/api/recherche?q=${encodeURIComponent(texte)}`, signal) : [];
      recues.forEach(connaitre);
      setTrouvees(recues);
      setPour(texte);
      setVide(texte && !recues.length ? 'Personne ne correspond.' : '');
    } catch (erreur) {
      if ((erreur as Error).name === 'AbortError') return;  // une frappe plus récente a remplacé cette demande
      setTrouvees([]);
      setPour(texte);
      setVide((erreur as Error).message);
    }
  };
  return { trouvees, pour, vide, surFrappe: useFrappe(chercher), oublier: () => { demande.current?.abort(); setTrouvees([]); setPour(''); setVide(''); } };
}

// --- Champ posé sur le dessin ---

interface Propres {
  lien: ModeLien;                           // ses deux cases, s'il est ouvert
  personne: Personne | null;                // celle que l'on regarde
  defaut: Personne | null;
  surChoix: (ref: string) => void;          // hors d'un lien
}
interface Edition { place: number; texte: string; modifiee: boolean; validee?: boolean }  // validee : Entrée, qui attend les personnes trouvées pour ce texte

export function ChampPersonnes({ lien, personne, defaut, surChoix }: Propres) {
  const { places, active } = lien, lie = !!places, personnes = places ? places.map(connue) : [personne, null], telephone = useMedia(TELEPHONE);
  const [edition, setEdition] = useState<Edition | null>(null), boite = useRef<HTMLDivElement>(null), cases = useRef<(HTMLInputElement | null)[]>([]);
  const { trouvees, pour, vide, surFrappe, oublier } = useTrouvees(), cherche = !!edition?.modifiee && !!edition.texte.trim() && !!pour;

  const abandonner = () => { oublier(); setEdition(null); };
  const fermer = () => { abandonner(); for (const c of cases.current) c?.blur(); };
  useEffect(() => {
    if (!edition) return;
    const ailleurs = (e: PointerEvent) => { if (!boite.current!.contains(e.target as Node)) fermer(); };
    document.addEventListener('pointerdown', ailleurs);
    return () => document.removeEventListener('pointerdown', ailleurs);
  }, [!edition]);
  const refs = personnes.map((p) => p?.ref).join();
  // La case vient d'être remplie autrement ; sans curseur, y revenir la rouvre. Ce que l'on est en train d'écrire reste.
  useEffect(() => { if (edition && !edition.modifiee && personnes[edition.place]) fermer(); }, [refs, lie]);
  // Une case à remplir attend la frappe ; pas au téléphone, où le clavier couvrirait l'arbre.
  useEffect(() => { if (lie && active !== null && !personnes[active] && !telephone) cases.current[active]?.focus(); }, [lie, active, refs]);
  useCurseurRendu(lie, () => (lie ? '#quitter-lien' : '#lier'));

  const choisir = (ref: string) => { const { place } = edition!; fermer(); if (lie) lien.choisir(ref, place); else surChoix(ref); };
  useEffect(() => { if (edition?.validee && trouvees[0] && pour === edition.texte.trim()) choisir(trouvees[0].ref); }, [edition, trouvees, pour]);
  const autre = lie && edition ? personnes[1 - edition.place] : null, ici = lie ? null : personnes[0];
  const proposees: [Personne, NomPicto, string][] = cherche ? trouvees.slice(0, MONTREES).map((p) => [p, 'prenom', vie(p)]) : [
    ...(defaut && defaut.ref !== autre?.ref ? [[defaut, 'accueil', 'Personne par défaut']] as [Personne, NomPicto, string][] : []),
    ...recentes().filter((p) => ![defaut, autre, ici].some((q) => q?.ref === p.ref)).map((p): [Personne, NomPicto, string] => [p, 'prenom', vie(p)])];
  const reste = cherche ? trouvees.length - MONTREES : 0;
  // En lien, au téléphone, rien ne recouvre l'arbre tant que l'on n'écrit pas : on peut y toucher la personne.
  const ouverte = !!edition && (cherche || (proposees.length > 0 && (!lie || (!telephone && !personnes[edition.place]))));

  const surTouche = (e: KeyboardEvent) => {
    if (e.key === 'Enter' && edition?.modifiee && e.target instanceof HTMLInputElement) setEdition({ ...edition, validee: true });
    else if (e.key === 'Escape' && edition) { e.stopPropagation(); fermer(); }
  };
  const champ = (place: number, intitule: string, id: string) => (
    <input ref={(el) => { cases.current[place] = el; }} id={id} type="text" role="searchbox" aria-label={intitule} placeholder={lie ? 'Chercher ou toucher' : INVITE} autoComplete="off" maxLength={100} enterKeyHint="search"
      value={edition?.place === place ? edition.texte : personnes[place] ? nomComplet(personnes[place]!) : ''}
      onFocus={(e) => {
        if (edition?.place !== place) setEdition({ place, texte: e.currentTarget.value, modifiee: false });
        if (lie) lien.setActive(place); else e.currentTarget.select();  // un lien se corrige sur place ; ailleurs, écrire remplace
      }}
      onChange={(e) => { setEdition({ place, texte: e.currentTarget.value, modifiee: true }); surFrappe(e.currentTarget.value); }} />
  );
  const vider = (place: number) => { abandonner(); lien.vider(place); };
  const sortir = (e: FocusEvent) => { if (edition && e.relatedTarget && !boite.current!.contains(e.relatedTarget as Node)) abandonner(); };  // au clavier
  return (
    <div id="recherche" className={[lie && 'double', ouverte && 'ouverte'].filter(Boolean).join(' ')} role="search" ref={boite} onKeyDown={surTouche} onBlur={sortir}>
      {lie ? (
        <div className="cases">
          <Rond picto="retour" titre="Quitter le lien" id="quitter-lien" onClick={lien.quitter} />
          <div className="paire-lien">{['A', 'B'].map((lettre, k) => (
            <div key={lettre} className={active === k ? 'case active' : 'case'}>
              <i aria-hidden="true">{lettre}</i>{champ(k, `Personne ${lettre}`, `place-${lettre}`)}
              {(personnes[k] || (edition?.place === k && edition.texte)) && <Bouton className="vider" aria-label={`Effacer la personne ${lettre}`} title={`Effacer la personne ${lettre}`} onClick={() => vider(k)}><Picto nom="fermer" taille={18} /></Bouton>}
            </div>
          ))}</div>
          <Rond picto="inverser" titre="Inverser les deux personnes" id="inverser" onClick={lien.inverser} />
        </div>
      ) : (
        <div className="ligne-champ"><Picto nom="recherche" />{champ(0, 'Rechercher une personne', 'chercher')}
          {edition && <Rond picto="fermer" titre={edition.texte ? 'Effacer' : 'Fermer la recherche'} onClick={() => { if (!edition.texte) { fermer(); return; } setEdition({ place: 0, texte: '', modifiee: true }); cases.current[0]!.focus(); }} />}
          <Rond picto="lien" titre="Lien entre deux personnes" id="lier" onClick={() => { abandonner(); lien.ouvrir(); }} />
        </div>
      )}
      <p className="pour-lecteur" role="status">{ouverte && cherche && trouvees.length > 0 && `${trouvees.length} personne${trouvees.length > 1 ? 's trouvées' : ' trouvée'}`}</p>
      {ouverte && (
        <div id="trouvees">
          <ul>{proposees.map(([p, picto, detail]) => <li key={p.ref}><Bouton className="proche" onClick={() => choisir(p.ref)}><Picto nom={picto} /><TitreEtDetail titre={nomComplet(p)} detail={detail} /></Bouton></li>)}</ul>
          {reste > 0 && <p className="discret">{`et ${reste} autre${reste > 1 ? 's' : ''} : précisez le prénom ou la commune`}</p>}
          <p className="discret" role="status" hidden={!cherche || !vide}>{vide}</p>
        </div>
      )}
    </div>
  );
}

// --- Panneau des écrans à bannière ---

export interface CommandeRecherche { chercher: (surChoix: (ref: string) => void) => void }

// surChoix(ref) reçoit la personne choisie ; commande : ouvrir pour un autre usage que la navigation, la prochaine personne trouvée allant alors à qui l'a demandé.
export function useRecherche({ surChoix, commande }: { surChoix: (ref: string) => void; commande: RefObject<CommandeRecherche | null> }) {
  const [ouverte, setOuverte] = useState(false), loupe = useRef<HTMLButtonElement>(null), attendu = useRef<((ref: string) => void) | null>(null);
  const ouvrir = (pour: typeof attendu.current) => { attendu.current = pour; setOuverte(true); };
  const fermer = () => { attendu.current = null; setOuverte(false); };
  useImperativeHandle(commande, () => ({ chercher: ouvrir }));
  const bouton = <Rond picto="recherche" titre="Rechercher une personne" id="chercher" ref={loupe} aria-expanded={ouverte} onClick={() => (ouverte ? fermer() : ouvrir(null))} />;
  const panneau = ouverte ? <Recherche loupe={loupe} surFermer={fermer} surChoix={(ref) => { const suite = attendu.current ?? surChoix; fermer(); suite(ref); }} /> : <section id="recherche" className="flottant" hidden />;
  return { bouton, panneau };
}

function Recherche({ loupe, surFermer, surChoix }: { loupe: RefObject<HTMLButtonElement | null>; surFermer: () => void; surChoix: (ref: string) => void }) {
  const { trouvees, vide, surFrappe } = useTrouvees(), panneau = useRef<HTMLElement>(null);
  useEffect(() => {
    const ecoute = new AbortController(), { signal } = ecoute;
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { surFermer(); loupe.current?.focus(); } }, { signal });
    document.addEventListener('pointerdown', (e) => { if (![panneau, loupe].some((r) => r.current?.contains(e.target as Node))) surFermer(); }, { signal });
    return () => ecoute.abort();
  }, []);
  return (
    <section id="recherche" className="flottant" aria-label="Recherche" ref={panneau}>
      <label><span className="discret">{`${INVITE} de naissance`}</span>
        <input type="search" placeholder="Rechercher une personne" autoComplete="off" maxLength={100} autoFocus onInput={(e) => surFrappe(e.currentTarget.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && trouvees[0]) surChoix(trouvees[0].ref); }} /></label>
      <ul>{trouvees.map((p) => <li key={p.ref}><Bouton onClick={() => surChoix(p.ref)}><TitreEtDetail titre={nomComplet(p)} detail={vie(p)} /></Bouton></li>)}</ul>
      <p className="discret" role="status" hidden={!vide}>{vide}</p>
    </section>
  );
}
