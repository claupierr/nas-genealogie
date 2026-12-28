// Boîte « Filtres » : chaque champ est gardé dans l'adresse sous son nom. La période a sa frise.
import type { ReactNode } from 'react';
import { changerAdresse } from '../noyau/adresse.ts';
import { useParametre } from '../noyau/crochets.ts';
import type { Etat } from '../noyau/modeles.ts';
import { ecrirePeriode } from '../donnees/filtres.ts';
import { nomBranche } from './branches.ts';
import { Choix } from './champs.tsx';
import { Bouton, Rond } from './elements.tsx';

type Cle = 'branche' | 'sexe';
const SEXES: [string, string][] = [['', 'Femmes et hommes'], ['F', 'Femmes'], ['M', 'Hommes']];

export function Filtres({ cle, etat, children }: { cle: Cle; etat: Etat; children: ReactNode }) {
  const branches = [...etat.branches.map((b) => b.id), ...(etat.jonction ? [0] : [])].map((id): [string, string] => [String(id), nomBranche(id)]);
  const champ = <Choix name={cle} valeur={useParametre(cle) ?? ''} surValeur={(v) => changerAdresse({ [cle]: v })} choix={cle === 'sexe' ? SEXES : [['', 'Toutes'], ...branches]} />;
  return (
    <section id="filtres" className="boite" popover="auto" aria-label="Filtres">
      <h2>Filtres</h2>
      <label>{cle === 'sexe' ? 'Sexe' : 'Branche du fichier'} {champ}</label>
      <p className="discret">{children}</p>
      <Bouton className="contour" id="sans-filtre" onClick={() => changerAdresse({ ...ecrirePeriode({ de: null, a: null }), [cle]: null })}>Tout afficher</Bouton>
    </section>
  );
}

export function BoutonFiltrer({ cle }: { cle: Cle }) {
  return <Rond picto="filtre" titre="Filtrer" id="filtrer" className={useParametre(cle) ? 'rond actif' : 'rond'} popoverTarget="filtres" />;
}
