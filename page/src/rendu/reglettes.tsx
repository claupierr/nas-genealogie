// Réglettes d'une boîte de réglages, retenues dans la session : le plus petit et le plus grand d'une taille, ou une seule valeur.
import { useSyncExternalStore } from 'react';
import { retenir, session, suivreSession } from '../noyau/session.ts';
import { Champ } from './champs.tsx';

// Un élément par valeur réglée : [min, max], ou une seule.
export interface Reglage { nom: string; cles: string[]; bornes: [number, number][]; pas: number; defaut: number[] }

export const etendue = ({ cles, defaut }: Reglage) => cles.map((cle, k) => Number(session[cle] ?? defaut[k]));

// Valeurs réglées, en un seul texte : il ne change que si l'une d'elles change.
export const useEtendues = (reglages: Reglage[]) => useSyncExternalStore(suivreSession, () => JSON.stringify(reglages.map(etendue)));

// Une taille minimale poussée au-delà de la maximale l'emmène avec elle, et inversement.
function regler(reglage: Reglage, k: number, valeur: number) {
  const valeurs = etendue(reglage);
  valeurs[k] = valeur;
  if (valeurs[0] > valeurs[1]) valeurs[1 - k] = valeurs[k];  // faux s'il n'y en a qu'une
  retenir(Object.fromEntries(reglage.cles.map((cle, i) => [cle, valeurs[i]])));
}

export const remettre = (reglages: Reglage[]) => retenir(Object.fromEntries(reglages.flatMap((r) => r.cles.map((cle) => [cle, null]))));

export function Reglettes({ reglages }: { reglages: Reglage[] }) {
  const etendues = JSON.parse(useEtendues(reglages)) as number[][];
  return (
    <div id="tailles">
      {reglages.map((r, i) => {
        const valeurs = etendues[i], seule = valeurs.length === 1;
        const champs = valeurs.map((v, k) => (
          <Champ key={r.cles[k]} type="range" min={r.bornes[k][0]} max={r.bornes[k][1]} step={r.pas} aria-label={seule ? r.nom : `${r.nom}, ${k ? 'maximum' : 'minimum'}`}
            valeur={String(v)} surValeur={(texte) => regler(r, k, Number(texte))} continu />
        ));
        return (
          <fieldset className="reglettes" key={r.nom}>
            <legend>{r.nom} <output>{valeurs.map((v) => v.toLocaleString('fr-FR')).join(' à ')}</output></legend>
            {seule ? champs : champs.map((champ, k) => <label key={r.cles[k]}>{k ? 'Max' : 'Min'}{champ}</label>)}
          </fieldset>
        );
      })}
    </div>
  );
}
