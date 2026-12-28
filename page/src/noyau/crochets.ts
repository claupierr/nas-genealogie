// Crochets React : ce qui change hors des composants (adresse, session, thème, taille de l'écran) les fait redessiner.
import { useCallback, useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { lireAdresse, lireIci, lireRetenue, suivreAdresse } from './adresse.ts';
import { session, suivreSession } from './session.ts';
import { estSombre, suivreTheme } from './theme.ts';

export const useIci = () => useSyncExternalStore(suivreAdresse, lireIci);

// Un paramètre de l'adresse, ou null. Avec `apercu` : celui que montre déjà un geste en cours.
export const useParametre = (cle: string, apercu = false) => useSyncExternalStore(suivreAdresse, () => (apercu ? lireAdresse() : lireRetenue()).get(cle));

export const useSession = (cle: string) => useSyncExternalStore(suivreSession, () => session[cle] ?? null);

export const useSombre = () => useSyncExternalStore(suivreTheme, estSombre);

export function useMedia(media: MediaQueryList) {
  const suivre = useCallback((surChange: () => void) => {
    media.addEventListener('change', surChange);
    return () => media.removeEventListener('change', surChange);
  }, [media]);
  return useSyncExternalStore(suivre, () => media.matches);
}

// Toujours la dernière version d'une fonction, pour un écouteur posé une seule fois.
export function useDernier<T>(valeur: T) {
  const derniere = useRef(valeur);
  useLayoutEffect(() => { derniere.current = valeur; });
  return derniere;
}

export function useTitre(titre: string | null) {
  useEffect(() => { if (titre) document.title = titre; }, [titre]);
}

// surRetour() : boutons Précédent et Suivant du navigateur, sur le même écran.
export function useRetour(surRetour: () => void) {
  const dernier = useDernier(surRetour);
  useEffect(() => {
    const suivre = () => dernier.current();
    addEventListener('popstate', suivre);
    return () => removeEventListener('popstate', suivre);
  }, [dernier]);
}
