// Personne choisie, dans le volet de l'arbre et de la constellation : ses proches en quelques lignes, puis tout ce que disent les fichiers.
import type { ReactNode } from 'react';
import { dates, nomComplet, nomCourt } from '../noyau/format.ts';
import type { Fiche, Personne } from '../noyau/modeles.ts';
import { Picto } from '../noyau/pictos.tsx';
import { metiers } from '../donnees/evenements.ts';
import { direAge, direDemi, direFratrie } from '../donnees/fiche.ts';
import { phraseDuLien } from '../donnees/parente.ts';
import { Apparentes } from './consanguinite.tsx';
import { Bouton } from './elements.tsx';
import type { SurChoix } from './fiche.tsx';
import { Evenements, Origines, Proche, parentsDe } from './fiche.tsx';
import type { LienDeParente } from './panneau.tsx';
import { useCentrale, useValeurs } from './retenir.ts';
import type { Pliage } from './volet.tsx';
import { Volet } from './volet.tsx';

interface Propres {
  fiche: Fiche;
  lien: LienDeParente | null;                // avec la personne par défaut (useParente) ; null : c'est elle
  centrale: string;
  pliage: Pliage;
  surChoix: SurChoix;
  surValeur: () => void;                     // une valeur retenue a changé : tout relire
  surCentrale: (ref: string) => void;
  surBranches: (ancetre: string) => void;    // montrer ses branches jusqu'à cet ancêtre commun
}

export function VoletPersonne({ fiche, lien, centrale, pliage, surChoix, surValeur, surCentrale, surBranches }: Propres) {
  const { refus, choisirValeur } = useValeurs(fiche, surValeur), { enCours, choisirCentrale } = useCentrale(fiche, 'personne par défaut', surCentrale);
  const defaut = fiche.ref === centrale, age = direAge(fiche), intitule = defaut ? `${nomComplet(fiche)} est la personne par défaut` : `Définir ${nomComplet(fiche)} comme personne par défaut`;
  const sousTitre = [dates(fiche), fiche.lieu_naissance].filter(Boolean).join(' · ');
  return (
    <Volet nom="Personne sélectionnée" pliage={pliage} cle={fiche.ref}
      tete={<><h2>{nomComplet(fiche)}</h2><span className="sous-titre"><span>{sousTitre || 'Dates inconnues'}</span>{age && <span className="age">{` - ${age}`}</span>}</span></>}
      boutons={<Bouton className="maison" id="centrale" aria-label={intitule} title={intitule} aria-pressed={defaut} disabled={enCours} onClick={() => { if (!defaut) void choisirCentrale(); }}><Picto nom="accueil" taille={22} plein={defaut} /></Bouton>}>
      <p id="phrase">{defaut ? 'Personne par défaut' : lien ? phraseDuLien(lien.fiche, lien.parente) : '…'}</p>
      <Proches fiche={fiche} surChoix={surChoix} />
      <div className="fiche">
        <Apparentes fiche={fiche} complete={false} surChoix={surChoix} surBranches={surBranches} />
        <Evenements key={`${fiche.ref} ${refus}`} fiche={fiche} surChoix={surChoix} surValeur={choisirValeur} />
        <Origines fiche={fiche} />
      </div>
    </Volet>
  );
}

const MARIAGE = ['MARR', 'MARC', 'DIV'];

function Proches({ fiche, surChoix }: { fiche: Fiche; surChoix: SurChoix }) {
  const { unions, fratrie } = fiche, metier = metiers(fiche.evenements), marie = (u: Fiche['unions'][number]) => fiche.evenements.some((e) => e.couple === u.id && MARIAGE.includes(e.type));
  const gens = (liste: [Personne, string?][], sinon: string) => (liste.length ? liste.map(([p, precision]) => (
    <span key={p.ref}><Proche personne={p} surChoix={surChoix} />{precision && <small>{` ${precision}`}</small>}</span>
  )) : sinon);
  const conjoints = unions.filter((u) => u.conjoint), maries = conjoints.filter(marie), autres = conjoints.filter((u) => !marie(u)), enfants = unions.filter((u) => u.enfants.length);
  const rubrique = (titre: string, contenu: ReactNode) => <><dt>{titre}</dt><dd>{contenu}</dd></>;
  const un = (n: number, mot: string) => (n > 1 ? `${mot}s` : mot), filiation = (texte?: string) => (texte ? `(${texte})` : undefined);
  return (
    <dl className="proches">
      {metier.length > 0 && rubrique('Métier', metier.join(', '))}
      {rubrique('Parents', gens(parentsDe(fiche).map(({ p, filiation: f }) => [p, filiation(f)]), 'Inconnus'))}
      {(maries.length > 0 || !autres.length) && rubrique(un(maries.length, 'Mariage'), gens(maries.map((u) => [u.conjoint!]), 'Aucun connu'))}
      {autres.length > 0 && rubrique(un(autres.length, 'Conjoint'), gens(autres.map((u) => [u.conjoint!]), ''))}
      {rubrique(un(enfants.reduce((n, u) => n + u.enfants.length, 0), 'Enfant'), enfants.length ? enfants.map((u) => (
        <div key={u.id}>{unions.length > 1 && <small>{u.conjoint ? `avec ${nomCourt(u.conjoint)} : ` : 'autre parent inconnu : '}</small>}{gens(u.enfants.map((e) => [e, filiation(e.filiation)]), '')}</div>
      )) : 'Aucun connu')}
      {rubrique('Fratrie', gens(fratrie.map((p) => [p, filiation(direDemi(p).replace(/^demi-\S+( ou demi-\S+)? /, ''))]), 'Aucune connue'))}
      {fratrie.length > 1 && <dd className="suite-proches"><small>{direFratrie(fratrie.length, fiche.survivants)}</small></dd>}
    </dl>
  );
}
