// Cadre d'un écran à onglets : bannière, recherche, session, balayage. L'écran lui-même s'affiche une fois l'état du serveur connu, s'il y a des données.
import type { ReactNode, RefObject } from 'react';
import { Suspense, createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { adresseEcran, allerA, reprendreSession } from '../noyau/adresse.ts';
import { lire } from '../noyau/api.ts';
import { tenter } from '../noyau/message.ts';
import type { Etat } from '../noyau/modeles.ts';
import { sessionTransmise } from '../noyau/session.ts';
import { activerBalayage, entrer } from '../gestes/balayage.ts';
import { definirBranches } from '../rendu/branches.ts';
import { cacherBulle } from '../rendu/bulle.ts';
import type { CommandeRecherche } from '../rendu/entete.tsx';
import { BarreOnglets, ONGLETS, useRecherche } from '../rendu/entete.tsx';
import { ramenerPeriode } from '../rendu/frise.tsx';
import { Echec } from '../rendu/secours.tsx';

interface Rappels { surPersonne: (ref: string) => void; pourQui?: () => string }
interface Commun {
  etat: Etat;
  modifierEtat: (changements: Partial<Etat>) => void;
  chercherPersonne: (surChoix: (ref: string) => void) => void;  // pour un autre usage que la navigation
  rappels: RefObject<Rappels>;
}
const Contexte = createContext<Commun | null>(null);

// Ce que l'écran partage avec son cadre. rappels : ce que la recherche fait de la personne trouvée, et le début de son intitulé.
export function useEcran(rappels: Rappels) {
  const commun = useContext(Contexte)!;
  useLayoutEffect(() => { commun.rappels.current = rappels; });
  return commun;
}

export function useClasses(classes: string) {
  useLayoutEffect(() => { document.body.className = classes; }, [classes]);
}

export function Ecran({ chemin, classes, children }: { chemin: string; classes: string; children: ReactNode }) {
  const [etat, setEtat] = useState<Etat | null>(null), [echec, setEchec] = useState(false), rappels = useRef<Rappels>({ surPersonne: () => {} }), commande = useRef<CommandeRecherche>(null);
  useClasses(classes);
  const recherche = useRecherche({ surChoix: (ref) => rappels.current.surPersonne(ref), pourQui: () => rappels.current.pourQui?.() ?? '', commande });

  useEffect(() => {
    let present = true;
    void tenter(async () => {
      await sessionTransmise();  // les derniers choix de l'écran précédent
      const recu = await lire<Etat>('/api/etat');
      if (!present) return;
      definirBranches(recu.branches);
      reprendreSession(recu.session);
      ramenerPeriode(recu.annees);
      setEtat(recu);
    }).then((reussi) => { if (present) setEchec(!reussi); });
    return () => { present = false; cacherBulle(); };
  }, []);

  useLayoutEffect(() => {
    const k = ONGLETS.findIndex(([c]) => c === chemin);
    entrer();
    return activerBalayage((direction) => !!ONGLETS[k + direction], (direction) => allerA(adresseEcran(ONGLETS[k + direction][0])));  // lue maintenant : elle porte la personne et les filtres en cours
  }, [chemin]);

  return (
    <>
      <BarreOnglets etat={etat} recherche={recherche.bouton} />
      {recherche.panneau}
      {echec && <Echec />}
      <SansDonnees cache={!etat || etat.base} />
      {etat?.base && (
        <Contexte value={{ etat, rappels, modifierEtat: (c) => setEtat((e) => e && { ...e, ...c }), chercherPersonne: (surChoix) => commande.current!.chercher(surChoix) }}>
          <Suspense>{children}</Suspense>
        </Contexte>
      )}
    </>
  );
}

const SansDonnees = ({ cache }: { cache: boolean }) => (
  <main id="sans-donnees" hidden={cache}>
    <section className="carte">
      <h2>Aucune donnée pour l’instant</h2>
      <p>Copiez vos exports GEDCOM (.ged) dans le dossier source (« gedcom », sauf réglage contraire), puis cliquez sur « Rafraîchir » dans la gestion des données.</p>
      <Link className="plein" to="/donnees">Ouvrir la gestion des données</Link>
    </section>
  </main>
);
