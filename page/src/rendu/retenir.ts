// Ce que l'on retient d'une personne au serveur : la personne centrale par défaut, et la valeur affichée quand les fichiers se contredisent.
import { useState } from 'react';
import { envoyer } from '../noyau/api.ts';
import { nomComplet } from '../noyau/format.ts';
import { signaler, tenter } from '../noyau/message.ts';
import type { Fiche } from '../noyau/modeles.ts';

// surValeur() : une valeur a changé, tout est à relire. refus : compte les refus, pour remontrer la vraie valeur.
export function useValeurs(fiche: Fiche | null, surValeur: () => void) {
  const [refus, setRefus] = useState(0);
  const choisirValeur = async (champ: string, fichier: number) => {
    const retenue = await tenter(() => envoyer('PUT', `/api/personnes/${encodeURIComponent(fiche!.ref)}/valeurs`, { champ, fichier }));
    if (retenue) surValeur(); else setRefus((n) => n + 1);
  };
  return { refus, choisirValeur };
}

// nom : ce que devient cette personne, dans les mots de l'écran.
export function useCentrale(fiche: Fiche | null, nom: string, surCentrale: (ref: string) => void) {
  const [enCours, setEnCours] = useState(false);
  const choisirCentrale = async () => {
    setEnCours(true);
    await tenter(async () => {
      await envoyer('PUT', '/api/centrale', { ref: fiche!.ref });
      signaler(`${nomComplet(fiche!)} est la ${nom}`);
      surCentrale(fiche!.ref);
    });
    setEnCours(false);
  };
  return { enCours, choisirCentrale };
}
