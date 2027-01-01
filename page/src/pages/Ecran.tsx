// Cadre d'un écran à onglets : onglets, recherche, session, balayage. L'écran lui-même s'affiche une fois l'état du serveur connu, s'il y a des données.
import type { ReactNode, RefObject } from 'react';
import { Suspense, createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { TELEPHONE, adresseEcran, allerA, changerAdresse, lireRetenue, reprendreSession } from '../noyau/adresse.ts';
import { Refus, lire } from '../noyau/api.ts';
import { useMedia } from '../noyau/crochets.ts';
import { tenter } from '../noyau/message.ts';
import type { Etat } from '../noyau/modeles.ts';
import { sessionTransmise } from '../noyau/session.ts';
import { activerBalayage, entrer } from '../gestes/balayage.ts';
import { definirBranches } from '../rendu/branches.ts';
import { cacherBulle } from '../rendu/bulle.ts';
import { BarreBasse, BarreOnglets, ONGLETS, OngletsPoses } from '../rendu/entete.tsx';
import { ramenerPeriode } from '../rendu/frise.tsx';
import type { CommandeRecherche } from '../rendu/recherche.tsx';
import { useRecherche } from '../rendu/recherche.tsx';
import { Echec } from '../rendu/secours.tsx';

interface Commun {
  etat: Etat;
  modifierEtat: (changements: Partial<Etat>) => void;
  chercherPersonne: (surChoix: (ref: string) => void) => void;  // pour un autre usage que la navigation
  surTrouvee: RefObject<(ref: string) => void>;
}
const Contexte = createContext<Commun | null>(null);

// Ce que l'écran partage avec son cadre. surTrouvee(ref) : ce qu'il fait de la personne que trouve la recherche de la bannière.
export function useEcran(surTrouvee: (ref: string) => void = () => {}) {
  const commun = useContext(Contexte)!;
  useLayoutEffect(() => { commun.surTrouvee.current = surTrouvee; });
  return commun;
}

// Une personne de l'adresse n'est plus dans les fichiers : le lien s'efface d'abord ; si cela ne suffit pas, l'écran revient à la personne par défaut.
export function quitterInconnue(erreur: Error) {
  if (erreur instanceof Refus && erreur.statut === 404) changerAdresse(lireRetenue().has('lien') ? { lien: null } : { personne: null, autour: null }, true);
}

export function useClasses(classes: string) {
  useLayoutEffect(() => { document.body.className = classes; }, [classes]);
}

// pose : le dessin prend tout l'écran, onglets et recherche posés dessus ; sinon, une bannière.
export function Ecran({ chemin, classes, pose = false, children }: { chemin: string; classes: string; pose?: boolean; children: ReactNode }) {
  const [etat, setEtat] = useState<Etat | null>(null), [echec, setEchec] = useState(false), surTrouvee = useRef<(ref: string) => void>(() => {}), commande = useRef<CommandeRecherche>(null);
  useClasses(classes);
  const recherche = useRecherche({ surChoix: (ref) => surTrouvee.current(ref), commande }), telephone = useMedia(TELEPHONE);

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
      {pose && telephone && <h1 className="pour-lecteur">Généalogie</h1>}
      {!pose ? <><BarreOnglets etat={etat} recherche={recherche.bouton} telephone={telephone} />{recherche.panneau}</> : !telephone && <OngletsPoses etat={etat} />}
      {echec && <Echec />}
      <SansDonnees cache={!etat || etat.base} />
      {etat?.base && (
        <Contexte value={{ etat, surTrouvee, modifierEtat: (c) => setEtat((e) => e && { ...e, ...c }), chercherPersonne: (surChoix) => commande.current!.chercher(surChoix) }}>
          <Suspense>{children}</Suspense>
        </Contexte>
      )}
      {telephone && <BarreBasse etat={etat} pose={pose} />}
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
