// Onglets, état des données et thème : en bannière, posés sur le dessin, ou en bas du téléphone.
import type { MouseEvent, ReactNode } from 'react';
import { Link } from 'react-router';
import { adresseEcran } from '../noyau/adresse.ts';
import { useIci, useSombre } from '../noyau/crochets.ts';
import type { Etat } from '../noyau/modeles.ts';
import { Picto } from '../noyau/pictos.tsx';
import type { NomPicto } from '../noyau/pictos.tsx';
import { basculerTheme } from '../noyau/theme.ts';
import { annoncerPassage } from '../gestes/balayage.ts';
import { Bouton } from './elements.tsx';

export const ONGLETS: [chemin: string, nom: string, picto: NomPicto][] = [['/', 'Arbre', 'arbre'], ['/constellation', 'Constellation', 'ciel'], ['/carte', 'Carte', 'carte'], ['/statistiques', 'Statistiques', 'statistiques']];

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

function BoutonTheme({ enLigne = false }: { enLigne?: boolean }) {
  const titre = useSombre() ? 'Passer en mode clair' : 'Passer en mode sombre', icone = { className: 'icone', width: 22, height: 22, viewBox: '0 0 24 24', 'aria-hidden': true };
  return (
    <Bouton className={enLigne ? 'proche' : 'rond'} id="theme" title={titre} aria-label={titre} onClick={basculerTheme}>
      <svg {...icone}><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z" /></svg>
      <svg {...icone}><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></svg>
      {enLigne && titre}
    </Bouton>
  );
}

const LienRond = ({ vers, titre, picto }: { vers: string; titre: string; picto: NomPicto }) => (
  <Link className="rond" to={vers} title={titre} aria-label={titre}><Picto nom={picto} /></Link>
);

function Onglets({ pictos = false, children }: { pictos?: boolean; children?: ReactNode }) {
  const { chemin } = useIci(), courant = ONGLETS.findIndex(([c]) => c === chemin);
  const annoncer = (k: number) => (e: MouseEvent) => { if (!(e.ctrlKey || e.metaKey || e.shiftKey)) annoncerPassage(Math.sign(k - courant)); };
  return (
    <nav aria-label="Écrans">
      {ONGLETS.map(([c, nom, picto], k) => <Link key={c} to={adresseEcran(c)} aria-current={k === courant ? 'page' : undefined} onClick={annoncer(k)}>{pictos && <Picto nom={picto} taille={22} />}{nom}</Link>)}
      {children}
    </nav>
  );
}

// Bannière de la carte et des statistiques ; au téléphone, les onglets et ce qui les suit sont en bas.
export const BarreOnglets = ({ etat, recherche, telephone }: { etat: Etat | null; recherche: ReactNode; telephone: boolean }) => (
  <header className="barre">
    <h1>Généalogie</h1>
    {!telephone && <Onglets />}
    <PastilleEtat etat={etat} />
    {recherche}
    {!telephone && <><LienRond vers="/donnees" titre="Gestion des données" picto="donnees" /><BoutonTheme /></>}
  </header>
);

// Une seule barre, en haut à droite du dessin : onglets, données, thème. L'état des données est le point du pignon.
export function OngletsPoses({ etat }: { etat: Etat | null }) {
  const titre = direDonnees(etat);
  return (
    <header className="barre posee">
      <h1 className="pour-lecteur">Généalogie</h1>
      <Onglets />
      <Link className="rond" to="/donnees" title={titre} aria-label={titre}><Picto nom="pignon" /><PastilleEtat etat={etat} /></Link>
      <BoutonTheme />
    </header>
  );
}

// Téléphone : en bas des quatre écrans, avec « Plus ». Un balayage y change d'écran. pose : pas de bannière, l'état des données est un point sur « Plus ».
export function BarreBasse({ etat, pose }: { etat: Etat | null; pose: boolean }) {
  const titre = direDonnees(etat);
  return (
    <div id="barre-basse">
      <Onglets pictos><button type="button" id="plus" popoverTarget="menu-plus"><Picto nom="suite" taille={22} />Plus{pose && <PastilleEtat etat={etat} />}</button></Onglets>
      <div id="menu-plus" popover="auto" role="group" aria-label="Plus">
        <Link className="proche" to="/donnees"><Picto nom="pignon" taille={22} />{titre}</Link>
        <BoutonTheme enLigne />
      </div>
    </div>
  );
}

const direDonnees = (etat: Etat | null) => `Paramètres et données : ${(etat ? direEtat(etat) : dernier)[1].toLowerCase()}`;

// Bannière d'un écran de gestion : retour à celui d'où il s'ouvre, titre, état.
export const BarreRetour = ({ vers, retour, titre, etat }: { vers: string; retour: string; titre: string; etat: ReactNode }) => (
  <header className="barre">
    <LienRond vers={vers} titre={retour} picto="retour" />
    <h1>{titre}</h1>
    {etat}
    <BoutonTheme />
  </header>
);
