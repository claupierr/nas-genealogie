// Cartes de l'écran Statistiques : titre, couverture, vues au choix, lignes.
import { memo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { court, nombre } from '../noyau/format.ts';
import { couleurDomaine } from '../donnees/coloration.ts';
import { POPULATIONS } from '../donnees/filtres.ts';
import type { Bloc, CarteStat, Criteres, LigneStat, MesureRecue, VueStat } from '../donnees/statistiques.ts';
import { distinguer, expliquer, mesureDe, periode, vueDuGroupe } from '../donnees/statistiques.ts';
import { animerHauteur } from './animation.ts';
import { LigneBarre } from './barres.tsx';
import { Choix } from './champs.tsx';
import { Bouton, Discret } from './elements.tsx';
import { Aires, Courbe } from './evolution.tsx';
import { Pastille } from './explication.tsx';
import { Legende, useTeintes } from './legende.tsx';

const COURTE = 8;  // lignes avant « Voir plus » ; 5 quand la carte a deux parties
const VIDE = 'Aucune donnée avec ces filtres.';
const SEXES: Record<string, string> = { F: 'Femmes', M: 'Hommes' };
const FIXES = /^(distances|transmis_de|domaines)/;  // toujours montrées en entier

// Mesures d'une carte, telles que le serveur les a rendues, et les réglages demandés alors.
export interface ReponseCarte { mesures: Record<string, MesureRecue>; sens: string; tousPrenoms: boolean }
type Ouvrir = (criteres: Criteres) => void;

// Toutes les mesures de la carte, quelle que soit la vue : en changer n'attend pas le serveur.
export const mesuresDe = (carte: CarteStat, tousPrenoms: boolean) => [...new Set(carte.vues.flatMap((v) => v.blocs.map((b) => mesureDe(b.mesure, tousPrenoms))))];

interface Propres { carte: CarteStat; reponse: ReponseCarte | null; attente: boolean; adresseCarte: string; ouvrir: Ouvrir; surOption: (tous: boolean) => void }

// attente : une nouvelle réponse est demandée ; ouvrir(criteres) : liste demandée ; surOption(tous) : « Tous les prénoms » basculé
export const Carte = memo(function Carte({ carte, reponse, attente, adresseCarte, ouvrir, surOption }: Propres) {
  const [vue, setVue] = useState(carte.vues[0]), [etendue, setEtendue] = useState(false), element = useRef<HTMLElement>(null);
  const premier = vue.blocs[0], donnees = (bloc: Bloc) => reponse!.mesures[mesureDe(bloc.mesure, reponse!.tousPrenoms)];
  const etendre = () => animerHauteur(element.current!, () => setEtendue(!etendue));
  return (
    <section className={attente ? 'carte carte-n attente-n' : 'carte carte-n'} aria-label={carte.titre} ref={element}>
      <div className="tete">
        <Pastille picto={carte.picto} titre={carte.titre} explication={expliquer(carte, vue, reponse?.sens ?? POPULATIONS[0])} />
        <div><h2>{carte.titre}</h2><p className="discret">{reponse && <Phrase vue={vue} mesure={mesureDe(premier.mesure, reponse.tousPrenoms)} donnees={donnees(premier)} ouvrir={ouvrir} />}</p></div>
      </div>
      {carte.vues.length > 1 && <Vues carte={carte} vue={vue} surVue={(v) => { setVue(v); setEtendue(false); }} />}
      {carte.option && (
        <label className="option"><input type="checkbox" checked={reponse?.tousPrenoms ?? false} onChange={(e) => surOption(e.target.checked)} />Compter tous les prénoms, pas seulement le premier</label>
      )}
      <div className="blocs">
        {reponse && (premier.forme === 'evolution' ? <Evolution bloc={premier} donnees={donnees(premier)} ouvrir={ouvrir} />
          : premier.forme === 'aires' ? <Parts bloc={premier} donnees={donnees(premier)} titre={carte.titre} ouvrir={ouvrir} />
            : <Repartition vue={vue} donnees={donnees} tousPrenoms={reponse.tousPrenoms} etendue={etendue} etendre={etendre} ouvrir={ouvrir} />)}
      </div>
      {(carte.ecritures || carte.surCarte) && (
        <p className="suite">
          {carte.surCarte && <Link to={adresseCarte}>Voir sur la carte</Link>}
          {carte.ecritures && <Link to={`/regroupements?domaine=${carte.ecritures}`}>Regrouper des écritures</Link>}
        </p>
      )}
    </section>
  );
});

// Une vue au choix : un bouton chacune, ou deux menus quand elles sont groupées.
function Vues({ carte: { titre, vues }, vue, surVue }: { carte: CarteStat; vue: VueStat; surVue: (vue: VueStat) => void }) {
  const { groupe } = vue, paires = (noms: string[]) => [...new Set(noms)].map((nom) => [nom, nom] as const);
  if (!groupe) {
    return <div className="vues" role="group" aria-label={`${titre} : vues`}>{vues.map((v) => <Bouton key={v.nom} aria-pressed={v === vue} onClick={() => surVue(v)}>{v.nom}</Bouton>)}</div>;
  }
  return (
    <div className="menus">
      <Choix aria-label="Lieu" valeur={groupe} surValeur={(g) => surVue(vueDuGroupe(vues, g, vue.nom))} choix={paires(vues.map((v) => v.groupe!))} />
      <Choix aria-label="Regroupement" valeur={vue.nom!} surValeur={(nom) => surVue(vueDuGroupe(vues, groupe, nom))} choix={paires(vues.filter((v) => v.groupe === groupe).map((v) => v.nom!))} />
    </div>
  );
}

function Phrase({ vue, mesure, donnees, ouvrir }: { vue: VueStat; mesure: string; donnees: MesureRecue; ouvrir: Ouvrir }) {
  const criteres: Record<'differents' | 'connus' | 'base', Criteres> = {
    differents: { valeurs: mesure, tri: vue.blocs[0].forme === 'anciennete' ? 'anciennete' : undefined }, connus: { mesure }, base: { mesure, ensemble: 1 } };
  return vue.phrase.map((x, k) => (typeof x === 'string' ? x : <Bouton key={k} className="nombre" onClick={() => ouvrir(criteres[x.nombre])}>{nombre(donnees[x.nombre])}</Bouton>));
}

function Repartition({ vue, donnees, tousPrenoms, etendue, etendre, ouvrir }: {
  vue: VueStat; donnees: (bloc: Bloc) => MesureRecue; tousPrenoms: boolean; etendue: boolean; etendre: () => void; ouvrir: Ouvrir;
}) {
  const parties = vue.blocs.flatMap((bloc) => donnees(bloc).sections.map((s) => ({
    mesure: mesureDe(bloc.mesure, tousPrenoms), forme: bloc.forme, sexe: s.sexe ?? undefined, titre: bloc.titre ?? SEXES[s.sexe ?? ''],
    lignes: distinguer(s[(bloc.forme ?? 'lignes') as 'lignes' | 'periodes' | 'anciennete']!) })));
  const longueur = etendue ? Infinity : parties.length > 1 ? 5 : COURTE, montrees = parties.map((p) => (FIXES.test(p.mesure) ? p.lignes : p.lignes.slice(0, longueur)));
  const maximum = Math.max(...montrees.flatMap((lignes) => lignes.map((l) => l.n))) || 1, restent = parties.some((p, k) => montrees[k].length < p.lignes.length);
  const detail = (forme: Bloc['forme'], l: LigneStat) => (forme === 'periodes' ? periode(l.tranche!) : forme === 'anciennete' ? l.depuis && `dès ${court(...l.depuis)}` : l.complement);
  return (
    <>
      {parties.map((p, k) => (
        <div key={`${p.mesure} ${p.sexe}`}>
          {p.titre && <h3>{p.titre}</h3>}
          <ul>{montrees[k].map((l) => (
            <LigneBarre key={`${l.tranche} ${l.cle}`} ligne={l} maximum={maximum} detail={detail(p.forme, l)} surAppui={() => ouvrir({ mesure: p.mesure, cle: l.cle, tranche: l.tranche, sexe: p.sexe })} />
          ))}</ul>
        </div>
      ))}
      {parties.every((p) => !p.lignes.length) && <Discret>{VIDE}</Discret>}
      {(restent || etendue) && <Bouton className="lien voir-plus" onClick={etendre}>{etendue ? 'Voir moins' : 'Voir plus'}</Bouton>}
    </>
  );
}

function Evolution({ bloc: { mesure, mots }, donnees: { evolution: points }, ouvrir }: { bloc: Bloc; donnees: MesureRecue; ouvrir: Ouvrir }) {
  if (!points.length) return <Discret>{VIDE}</Discret>;
  return <Courbe points={points} mots={mots!} surPeriode={(tranche) => ouvrir({ mesure, tranche })} />;
}

// Valeurs dans l'ordre du serveur ; les personnes sans date de naissance n'ont pas de période.
function Parts({ bloc: { mesure, mots }, donnees: { evolution: points, sections: [{ lignes }] }, titre, ouvrir }: { bloc: Bloc; donnees: MesureRecue; titre: string; ouvrir: Ouvrir }) {
  useTeintes();
  const presentes = lignes.map((l) => l.cle).filter((v) => points.some((p) => p.parts[v]));
  if (!points.length) return <Discret>{VIDE}</Discret>;
  return (
    <>
      <Aires points={points} ordre={presentes} qui={mots!.qui} couleurDe={couleurDomaine} surPart={(tranche, cle) => ouvrir({ mesure, cle, tranche })} />
      <Legende legende={{ classes: presentes.map((v) => [couleurDomaine(v), v]) }} nom={titre} />
    </>
  );
}
