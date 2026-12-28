// Recherche pendant la frappe : l'action part quand on s'arrête d'écrire, une seule fois.
import { useEffect, useRef } from 'react';

const DELAI = 150;  // ms

export function useFrappe(action: (texte: string) => void) {
  const attente = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(attente.current), []);
  return (texte: string) => {
    clearTimeout(attente.current);
    attente.current = setTimeout(() => action(texte), DELAI);
  };
}
