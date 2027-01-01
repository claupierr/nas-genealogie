// Nombres de l'écran Statistiques : ce que chaque carte demande au serveur, et sa réponse.
import { useEffect, useState } from 'react';
import { lire } from '../../noyau/api.ts';
import { useDernier } from '../../noyau/crochets.ts';
import { signaler } from '../../noyau/message.ts';
import type { Personne } from '../../noyau/modeles.ts';
import type { CarteStat, MesureRecue, Options } from '../../donnees/statistiques.ts';
import { CARTES, mesuresDe } from '../../donnees/statistiques.ts';
import type { ReponseCarte } from '../../rendu/cartes.tsx';
import type { Filtrage } from '../../rendu/decompte.tsx';

export const SANS_OPTION: Options = { tous: false, sexe: null };

export interface Effectif { total: number; retenus: number }
interface Compte { focus: Personne; personnes: number; ascendants?: Effectif; descendants?: Effectif }
interface Recue extends Compte { mesures: Record<string, MesureRecue> }
interface Comptee extends Compte { sens: string }

// Ce qu'une carte demande au serveur. Le filtre de l'écran l'emporte sur le sexe qu'elle a choisi.
function demande(carte: CarteStat, filtres: Filtrage, choisies: Options) {
  const options = carte.option ? { ...choisies, sexe: filtres.sexe ? null : choisies.sexe } : SANS_OPTION, { tous, sexe } = options;
  return { options, parametres: String(new URLSearchParams([...Object.entries({ ...filtres, ...(sexe && { sexe }) }), ...mesuresDe(carte, tous).map((m) => ['mesure', m])])) };
}

// Une carte après l'autre, de haut en bas : les premières n'attendent pas les dernières. Seules sont demandées celles qui ont changé.
export function useCartes(filtres: Filtrage, options: Options, version: number) {
  const [reponses, setReponses] = useState<(ReponseCarte | null)[]>(() => CARTES.map(() => null)), [comptee, setComptee] = useState<Comptee | null>(null), dernieres = useDernier(reponses);
  const demandes = CARTES.map((carte) => demande(carte, filtres, options)), cles = demandes.map((d) => `${version} ${d.parametres}`), attentes = cles.map((cle, k) => reponses[k]?.cle !== cle);
  useEffect(() => {
    const demandee = new AbortController(), { signal } = demandee;
    const remplir = async () => {
      try {
        for (const [k, { options, parametres }] of demandes.entries()) {
          const cle = cles[k];
          if (dernieres.current[k]?.cle === cle) continue;
          const { mesures, ...compte } = await lire<Recue>(`/api/statistiques?${parametres}`, signal);
          if (signal.aborted) return;
          if (!options.sexe) setComptee({ ...compte, sens: filtres.sens });  // sinon, ce compte est celui d'une seule carte
          setReponses((avant) => avant.with(k, { cle, mesures, sens: filtres.sens, options }));
        }
      } catch (erreur) {
        if ((erreur as Error).name !== 'AbortError') signaler((erreur as Error).message, true);  // sinon, un filtre plus récent a remplacé cette demande
      }
    };
    void remplir();
    return () => demandee.abort();
  }, [cles.join()]);
  return { reponses, comptee, attentes, pret: attentes.includes(true) ? undefined : 'oui' };
}
