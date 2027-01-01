// Mode « lien » de l'arbre et de la constellation : deux places à remplir, A puis B, l'adresse portant les deux une fois remplies.
import { useEffect, useRef, useState } from 'react';
import { useParametre, useRetour } from '../noyau/crochets.ts';
import { prenom } from '../noyau/format.ts';
import { signaler, tenter } from '../noyau/message.ts';
import { chercherPlace } from '../donnees/itineraire.ts';
import { connue, nommer } from '../donnees/recents.ts';

export type Places = [string | null, string | null];  // A et B ; null : à choisir

interface Propres {
  ref: string;                                          // personne de l'adresse : A, ou la seule remplie
  centrale: string;
  etapes: string[];                                     // personnes du lien montré
  surPersonnes: (a: string, b: string | null) => void;  // à écrire dans l'adresse
  surEtape: (ref: string) => void;
}

export function useLien({ ref, centrale, etapes, surPersonnes, surEtape }: Propres) {
  const autre = useParametre('lien'), complet = !!autre && autre !== ref;
  const [attente, setAttente] = useState<Places | null>(null), [active, setActive] = useState<number | null>(null);  // ouvert, une place encore vide ; celle que remplit la prochaine personne
  const places: Places | null = complet ? [ref, autre] : attente;
  const demande = useRef(0);  // une réponse du serveur ne change le lien que si rien ne l'a changé entre-temps
  const oublier = () => { demande.current++; setAttente(null); setActive(null); };
  useRetour(oublier);
  useEffect(() => () => { demande.current++; }, []);

  function poser([a, b]: Places, reste = ref) {
    demande.current++;
    setAttente(a && b ? null : [a, b]);
    setActive(a && b ? null : a ? 1 : 0);
    if (a && b) surPersonnes(a, b); else surPersonnes(a ?? b ?? reste, null);
  }

  // La personne choisie prend la place demandée, sinon celle qui attend, sinon celle de la plus proche des deux.
  async function choisir(choisie: string, demandee: number | null = null) {
    const mienne = ++demande.current, place = demandee ?? active ?? (attente ? attente.indexOf(null) : null), deja = places!.indexOf(choisie);
    if (deja >= 0) {
      if (place !== null && place !== deja) signaler(`C’est déjà la personne ${'AB'[deja]}.`);
      else { setActive(attente ? active : null); if (complet) surEtape(choisie); }
      return;
    }
    if (place === null && etapes.includes(choisie)) { surEtape(choisie); return; }  // une étape se lit, elle ne change pas le lien
    const { place: k, proche } = place === null ? await chercherPlace(choisie, ...places as [string, string]) : { place, proche: false };
    const ancienne = connue(places![k]);
    if (proche && ancienne) await nommer(choisie);
    if (mienne !== demande.current) return;
    if (proche && ancienne) signaler(`${prenom(connue(choisie)!)} remplace ${prenom(ancienne)}, plus proche`);
    poser(k ? [places![0], choisie] : [choisie, places![1]]);
  }

  return {
    places, active, complet, setActive,
    choisir: (choisie: string, place: number | null = null) => void tenter(() => choisir(choisie, place)),
    // De la personne par défaut à celle que l'on regarde ; si c'est la même, l'autre est à choisir.
    ouvrir: () => poser([centrale, ref === centrale ? null : ref]),
    quitter: () => { oublier(); surPersonnes(complet && ref === centrale ? autre : ref, null); },
    vider: (k: number) => { const [a, b] = places!; poser(k ? [a, null] : [null, b]); setActive(k); },
    inverser: () => { const [a, b] = places!; poser([b, a]); if (active !== null && !(a && b)) setActive(1 - active); },
    oublier,
  };
}
export type ModeLien = ReturnType<typeof useLien>;

export const consigne = (places: Places) => (places.some(Boolean) ? `Cherchez la personne ${places[0] ? 'B' : 'A'}, ou touchez-la dans le dessin.` : 'Cherchez deux personnes, ou touchez-les dans le dessin.');
