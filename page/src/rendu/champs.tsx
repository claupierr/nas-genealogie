// Champs dont la valeur appartient à l'adresse, à la session ou au serveur : ils la montrent, et demandent à en changer. La demande finie, ils montrent
// de nouveau la vraie valeur, qu'elle ait été acceptée, corrigée ou refusée. Un nombre n'est pris en compte qu'une fois écrit (`change`), pas à chaque
// chiffre comme le ferait onChange de React.
import type { ComponentProps, ReactNode } from 'react';
import { useLayoutEffect, useRef } from 'react';
import { useDernier } from '../noyau/crochets.ts';

type SurValeur = (valeur: string) => unknown;

function useValeur<E extends HTMLInputElement | HTMLSelectElement>(evenement: 'onchange' | 'oninput', valeur: string, surValeur: SurValeur) {
  const champ = useRef<E>(null), derniers = useDernier({ valeur, surValeur });
  useLayoutEffect(() => { champ.current!.value = valeur; }, [valeur]);
  useLayoutEffect(() => {
    const c = champ.current!;
    c[evenement] = async () => {
      await derniers.current.surValeur(c.value);
      c.value = derniers.current.valeur;
    };
  }, [evenement, derniers]);
  return champ;
}

type Propres = { valeur: string; surValeur: SurValeur };

// continu : pendant que l'on glisse une réglette, pas seulement au relâchement.
export function Champ({ valeur, surValeur, continu = false, ...reste }: Propres & { continu?: boolean } & Omit<ComponentProps<'input'>, 'value' | 'onChange'>) {
  return <input ref={useValeur<HTMLInputElement>(continu ? 'oninput' : 'onchange', valeur, surValeur)} {...reste} />;
}

// choix : [[valeur, texte], …]
export function Choix({ valeur, surValeur, choix, ...reste }: Propres & { choix: (readonly [string, string])[] } & Omit<ComponentProps<'select'>, 'value' | 'onChange'>) {
  const champ = useValeur<HTMLSelectElement>('onchange', valeur, surValeur);
  return <select ref={champ} {...reste}>{choix.map(([v, texte]) => <option key={v} value={v}>{texte}</option>)}</select>;
}

// Case enregistrée par le serveur : cochée aussitôt, inerte jusqu'à la réponse, décochée si elle est refusée.
export function Case({ cochee, surChange, children, ...reste }: { cochee: boolean; surChange: (cochee: boolean) => Promise<unknown>; children: ReactNode } & Omit<ComponentProps<'input'>, 'checked' | 'onChange'>) {
  const champ = useRef<HTMLInputElement>(null), derniers = useDernier({ cochee, surChange });
  useLayoutEffect(() => { champ.current!.checked = cochee; }, [cochee]);
  useLayoutEffect(() => {
    const c = champ.current!;
    c.onchange = async () => {
      c.disabled = true;
      await derniers.current.surChange(c.checked);
      c.checked = derniers.current.cochee;
      c.disabled = false;
    };
  }, [derniers]);
  return <label><input type="checkbox" ref={champ} {...reste} />{children}</label>;
}
