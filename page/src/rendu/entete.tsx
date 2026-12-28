// Bannière commune : onglets, état des données, recherche d'une personne, thème.
import type { MouseEvent, ReactNode, RefObject } from 'react';
import { useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Link } from 'react-router';
import { adresseEcran } from '../noyau/adresse.ts';
import { lire } from '../noyau/api.ts';
import { useIci, useSombre } from '../noyau/crochets.ts';
import { nomComplet, vie } from '../noyau/format.ts';
import type { Etat, Personne } from '../noyau/modeles.ts';
import { Picto } from '../noyau/pictos.tsx';
import type { NomPicto } from '../noyau/pictos.tsx';
import { basculerTheme } from '../noyau/theme.ts';
import { annoncerPassage } from '../gestes/balayage.ts';
import { useFrappe } from '../gestes/frappe.ts';
import { Bouton, Rond, TitreEtDetail } from './elements.tsx';

export const ONGLETS = [['/', 'Arbre'], ['/constellation', 'Constellation'], ['/carte', 'Carte'], ['/statistiques', 'Statistiques']];

function direEtat(etat: Etat): [classe: string, texte: string] {
  if (etat.tache.phase === 'construction') return ['occupe', 'Lecture…'];
  if (etat.tache.phase === 'confirmation') return ['avis', 'À confirmer'];
  if (etat.source_erreur) return ['erreur', 'Dossier illisible'];
  if (!etat.base) return ['avis', 'Aucune donnée'];
  if (etat.source_modifiee) return ['avis', 'Fichiers modifiés'];
  return etat.a_appliquer ? ['avis', 'Choix à appliquer'] : ['pret', 'À jour'];
}

// Le dernier connu reste affiché d'un écran au suivant, jusqu'à la réponse du serveur.
let dernier: [classe: string, texte: string] = ['', 'Connexion…'];
export function PastilleEtat({ etat }: { etat: Etat | null }) {
  if (etat) dernier = direEtat(etat);
  return <p id="etat" role="status" className={dernier[0]}>{dernier[1]}</p>;
}

function BoutonTheme() {
  const titre = useSombre() ? 'Passer en mode clair' : 'Passer en mode sombre', icone = { className: 'icone', width: 22, height: 22, viewBox: '0 0 24 24', 'aria-hidden': true };
  return (
    <Bouton className="rond" id="theme" title={titre} aria-label={titre} onClick={basculerTheme}>
      <svg {...icone}><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z" /></svg>
      <svg {...icone}><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></svg>
    </Bouton>
  );
}

const LienRond = ({ vers, titre, picto }: { vers: string; titre: string; picto: NomPicto }) => (
  <Link className="rond" to={vers} title={titre} aria-label={titre}><Picto nom={picto} /></Link>
);

// Bannière d'un écran à onglets.
export function BarreOnglets({ etat, recherche }: { etat: Etat | null; recherche: ReactNode }) {
  const { chemin } = useIci(), courant = ONGLETS.findIndex(([c]) => c === chemin);
  const annoncer = (k: number) => (e: MouseEvent) => { if (!(e.ctrlKey || e.metaKey || e.shiftKey)) annoncerPassage(Math.sign(k - courant)); };
  return (
    <header className="barre">
      <h1>Généalogie</h1>
      <nav aria-label="Écrans">
        {ONGLETS.map(([c, nom], k) => <Link key={c} to={adresseEcran(c)} aria-current={k === courant ? 'page' : undefined} onClick={annoncer(k)}>{nom}</Link>)}
      </nav>
      <PastilleEtat etat={etat} />
      {recherche}
      <LienRond vers="/donnees" titre="Gestion des données" picto="donnees" />
      <BoutonTheme />
    </header>
  );
}

// Bannière d'un écran de gestion : retour à celui d'où il s'ouvre, titre, état.
export const BarreRetour = ({ vers, retour, titre, etat }: { vers: string; retour: string; titre: string; etat: ReactNode }) => (
  <header className="barre">
    <LienRond vers={vers} titre={retour} picto="retour" />
    <h1>{titre}</h1>
    {etat}
    <BoutonTheme />
  </header>
);

// --- Recherche d'une personne ---

export interface CommandeRecherche { chercher: (surChoix: (ref: string) => void) => void }

// ouverte, surOuverture : le panneau est montré ou non ; surChoix(ref) reçoit la personne choisie ; pourQui() : début de l'intitulé, à chaque ouverture ;
// commande : ouvrir pour un autre usage que la navigation, la prochaine personne trouvée allant alors à qui l'a demandé.
interface PropresRecherche { surChoix: (ref: string) => void; pourQui: () => string; commande: RefObject<CommandeRecherche | null> }

export function useRecherche({ surChoix, pourQui, commande }: PropresRecherche) {
  const [ouverte, setOuverte] = useState<{ pour: string } | null>(null), loupe = useRef<HTMLButtonElement>(null), attendu = useRef<((ref: string) => void) | null>(null);
  const ouvrir = (pour: typeof attendu.current) => { attendu.current = pour; setOuverte((avant) => avant ?? { pour: pourQui() }); };
  const fermer = () => { attendu.current = null; setOuverte(null); };
  useImperativeHandle(commande, () => ({ chercher: ouvrir }));
  const bouton = <Rond picto="recherche" titre="Rechercher une personne" id="chercher" ref={loupe} aria-expanded={!!ouverte} onClick={() => (ouverte ? fermer() : ouvrir(null))} />;
  const panneau = ouverte ? (
    <Recherche pour={ouverte.pour} loupe={loupe} surFermer={fermer} surChoix={(ref) => { const suite = attendu.current ?? surChoix; fermer(); suite(ref); }} />
  ) : <section id="recherche" className="flottant" hidden />;
  return { bouton, panneau };
}

function Recherche({ pour, loupe, surFermer, surChoix }: { pour: string; loupe: RefObject<HTMLButtonElement | null>; surFermer: () => void; surChoix: (ref: string) => void }) {
  const [trouvees, setTrouvees] = useState<Personne[]>([]), [vide, setVide] = useState(''), panneau = useRef<HTMLElement>(null), demande = useRef<AbortController>(null);
  const chercher = async (saisie: string) => {
    demande.current?.abort();
    const { signal } = demande.current = new AbortController(), texte = saisie.trim();
    try {
      const recues = texte ? await lire<Personne[]>(`/api/recherche?q=${encodeURIComponent(texte)}`, signal) : [];
      setTrouvees(recues);
      setVide(texte && !recues.length ? 'Personne ne correspond.' : '');
    } catch (erreur) {
      if ((erreur as Error).name === 'AbortError') return;  // une frappe plus récente a remplacé cette demande
      setVide((erreur as Error).message);
    }
  };
  const surFrappe = useFrappe(chercher);
  useEffect(() => {
    const ecoute = new AbortController(), { signal } = ecoute;
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { surFermer(); loupe.current?.focus(); } }, { signal });
    document.addEventListener('pointerdown', (e) => { if (![panneau, loupe].some((r) => r.current?.contains(e.target as Node))) surFermer(); }, { signal });
    return () => { ecoute.abort(); demande.current?.abort(); };
  }, []);
  return (
    <section id="recherche" className="flottant" aria-label="Recherche" ref={panneau}>
      <label><span className="discret">{pour}Prénom, nom ou commune de naissance</span>
        <input type="search" placeholder="Rechercher une personne" autoComplete="off" maxLength={100} autoFocus onInput={(e) => surFrappe(e.currentTarget.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && trouvees[0]) surChoix(trouvees[0].ref); }} /></label>
      <ul>{trouvees.map((p) => <li key={p.ref}><Bouton onClick={() => surChoix(p.ref)}><TitreEtDetail titre={nomComplet(p)} detail={vie(p)} /></Bouton></li>)}</ul>
      <p className="discret" role="status" hidden={!vide}>{vide}</p>
    </section>
  );
}
