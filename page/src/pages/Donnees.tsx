// Écran Gestion des données : enchaîne ses blocs et suit le calcul en cours.
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { envoyer, lire } from '../noyau/api.ts';
import { useTitre } from '../noyau/crochets.ts';
import { signaler, tenter } from '../noyau/message.ts';
import type { Etat, Reglages } from '../noyau/modeles.ts';
import { definirBranches } from '../rendu/branches.ts';
import { Champ } from '../rendu/champs.tsx';
import { Discret, Tete } from '../rendu/elements.tsx';
import { BarreRetour, PastilleEtat } from '../rendu/entete.tsx';
import type { Rapprochements } from './donnees/Communs.tsx';
import { Communs, Orphelins } from './donnees/Communs.tsx';
import type { Releve } from './donnees/Fichiers.tsx';
import { Fichiers } from './donnees/Fichiers.tsx';
import type { DonneesLues } from './donnees/Rapport.tsx';
import { Rapport } from './donnees/Rapport.tsx';
import { useClasses } from './Ecran.tsx';

const INTERVALLE = 1000;  // ms entre deux relevés pendant un calcul

interface Contenu { releve: Releve; rapprochements: Rapprochements | null; donnees: DonneesLues | null }

export default function Donnees() {
  const [etat, setEtat] = useState<Etat | null>(null), [contenu, setContenu] = useState<Contenu | null>(null), suivi = useRef<ReturnType<typeof setTimeout>>(undefined), present = useRef(true);
  useClasses('');
  useTitre('Gestion des données — Généalogie');

  // Relit tout ce que la page montre. Pendant un calcul, seul l'état est relu.
  async function actualiser() {
    clearTimeout(suivi.current);
    const reprendre = (delai: number) => { if (present.current) suivi.current = setTimeout(actualiser, delai); };
    try {
      const recu = await lire<Etat>('/api/etat');
      if (!present.current) return;
      definirBranches(recu.branches);
      setEtat(recu);
      if (recu.tache.phase === 'construction') { reprendre(INTERVALLE); return; }
      const [releve, rapprochements, donnees] = await Promise.all([lire<Releve>('/api/donnees/fichiers'), recu.base ? lire<Rapprochements>('/api/rapprochements') : null, recu.base ? lire<DonneesLues>('/api/donnees') : null]);
      setContenu({ releve, rapprochements, donnees });
    } catch (erreur) {
      signaler((erreur as Error).message, true);
      reprendre(5 * INTERVALLE);
    }
  }
  useEffect(() => {
    present.current = true;
    void actualiser();
    return () => { present.current = false; clearTimeout(suivi.current); };
  }, []);

  // Action demandée au serveur, puis relecture de la page, qu'elle ait abouti ou non.
  const agir = async (action: () => Promise<unknown>) => { await tenter(action); await actualiser(); };
  const regler = (seuil: string) => tenter(async () => {
    const reglages = await envoyer<Reglages>('PATCH', '/api/reglages', { seuil_vivant: Number(seuil) });
    setEtat((e) => e && { ...e, reglages });
    signaler('Seuil enregistré');
  });
  return (
    <>
      <BarreRetour vers="/" retour="Retour à l’arbre" titre="Gestion des données" etat={<PastilleEtat etat={etat} />} />
      <main className="grille">
        <Fichiers etat={etat} releve={contenu?.releve ?? null} precedente={!!contenu?.donnees?.precedente} agir={agir} actualiser={actualiser} />
        <Orphelins orphelins={contenu?.rapprochements?.orphelins ?? []} agir={agir} />
        <Communs etat={etat} paires={contenu?.rapprochements?.paires ?? null} agir={agir} />
        <section className="carte" aria-label="Lieux">
          <Tete picto="carte" teinte="orange" titre="Lieux"><Discret>Communes sans position, ou placées loin de leur département : elles manquent sur la carte tant qu’elles ne sont pas vérifiées.</Discret></Tete>
          <div className="actions"><Link className="contour" to="/lieux">Vérifier les lieux</Link></div>
        </section>
        <Rapport donnees={contenu?.donnees ?? null} />
        <section className="carte" aria-label="Réglages">
          <Tete picto="reglages" teinte="gris" titre="Réglages" />
          <label className="champ">Vivant présumé : sans décès connu et né il y a moins de <Champ type="number" id="seuil" min={80} max={130} valeur={String(etat?.reglages.seuil_vivant ?? '')} surValeur={regler} /> ans</label>
        </section>
      </main>
    </>
  );
}
