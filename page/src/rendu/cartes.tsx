// Cartes de l'écran Statistiques : titre, couverture, vues au choix, lignes.
import { memo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { court, nombre } from '../noyau/format.ts';
import { Picto } from '../noyau/pictos.tsx';
import { couleurDomaine } from '../donnees/coloration.ts';
import type { Bloc, CarteStat, Criteres, LigneStat, MesureRecue, VueStat } from '../donnees/statistiques.ts';
import { distinguer, mesureDe, periode, phraseMoitie } from '../donnees/statistiques.ts';
import { animerHauteur } from './animation.ts';
import { LigneBarre } from './barres.tsx';
import { Bouton, Discret } from './elements.tsx';
import { Aires, Courbe } from './evolution.tsx';
import { Legende, useTeintes } from './legende.tsx';

const COURTE = 8;  // lignes avant « Voir plus » ; 5 quand la carte a deux parties
const GLISSANT = 'Chaque point porte sur 50 ans, de 10 ans en 10 ans.', LECTURE = `${GLISSANT} Trait : la médiane. Fond clair : les 70 % du milieu (P15 à P85). Point creux : moins de 5 valeurs.`, LECTURE_TAUX = `En %. ${GLISSANT} Point creux : moins de 5 enfants.`,
  LECTURE_PARTS = `En % des personnes. ${GLISSANT} Pâle : moins de 5 personnes.`, VIDE = 'Aucune donnée avec ces filtres.';
const SEXES: Record<string, string> = { F: 'Femmes', M: 'Hommes' };
const FIXES = /^(durees|mortalite|mariages|enfants|freres|survivants|distances|transmis_de|domaines)/;  // toujours montrées en entier

// Mesures d'une carte, telles que le serveur les a rendues, et les réglages demandés alors.
export interface ReponseCarte { mesures: Record<string, MesureRecue>; sens: string; tousPrenoms: boolean }
type Ouvrir = (criteres: Criteres) => void;

// Toutes les mesures de la carte, quelle que soit la vue : en changer n'attend pas le serveur.
export const mesuresDe = (carte: CarteStat, tousPrenoms: boolean) => [...new Set(carte.vues.flatMap((v) => v.blocs.map((b) => mesureDe(b.mesure, tousPrenoms))))];

interface Propres { carte: CarteStat; reponse: ReponseCarte | null; attente: boolean; adresseCarte: string; ouvrir: Ouvrir; surOption: (tous: boolean) => void }

// attente : une nouvelle réponse est demandée ; ouvrir(criteres) : liste demandée ; surOption(tous) : « Tous les prénoms » basculé
export const Carte = memo(function Carte({ carte, reponse, attente, adresseCarte, ouvrir, surOption }: Propres) {
  const [vue, setVue] = useState(carte.vues[0]), [etendue, setEtendue] = useState(false), element = useRef<HTMLElement>(null);
  const { note } = carte, texteNote = typeof note === 'object' ? note[reponse?.sens ?? 'lignee'] : note;
  const premier = vue.blocs[0], donnees = (bloc: Bloc) => reponse!.mesures[mesureDe(bloc.mesure, reponse!.tousPrenoms)];
  const etendre = () => animerHauteur(element.current!, () => setEtendue(!etendue));
  return (
    <section className={attente ? 'carte carte-n attente-n' : 'carte carte-n'} aria-label={carte.titre} ref={element}>
      <div className="tete">
        <span className="pastille" data-teinte="gris"><Picto nom={carte.picto} /></span>
        <div><h2>{carte.titre}</h2><p className="discret">{reponse && <Phrase vue={vue} mesure={mesureDe(premier.mesure, reponse.tousPrenoms)} donnees={donnees(premier)} ouvrir={ouvrir} />}</p></div>
      </div>
      {carte.vues.length > 1 && (
        <div className="vues" role="group" aria-label={`${carte.titre} : vues`}>
          {carte.vues.map((v) => <Bouton key={v.nom} aria-pressed={v === vue} onClick={() => { setVue(v); setEtendue(false); }}>{v.nom}</Bouton>)}
        </div>
      )}
      {carte.option && (
        <label className="option"><input type="checkbox" checked={reponse?.tousPrenoms ?? false} onChange={(e) => surOption(e.target.checked)} />Compter tous les prénoms, pas seulement le premier</label>
      )}
      <div className="blocs">
        {reponse && (premier.forme === 'evolution' ? <Evolution bloc={premier} donnees={donnees(premier)} ouvrir={ouvrir} />
          : premier.forme === 'aires' ? <Parts bloc={premier} donnees={donnees(premier)} titre={carte.titre} ouvrir={ouvrir} />
            : <Repartition vue={vue} donnees={donnees} tousPrenoms={reponse.tousPrenoms} etendue={etendue} etendre={etendre} ouvrir={ouvrir} />)}
      </div>
      {note && <Discret>{texteNote}</Discret>}
      {(carte.ecritures || carte.surCarte) && (
        <p className="suite">
          {carte.surCarte && <Link to={adresseCarte}>Voir sur la carte</Link>}
          {carte.ecritures && <Link to={`/regroupements?domaine=${carte.ecritures}`}>Regrouper des écritures</Link>}
        </p>
      )}
    </section>
  );
});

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
  const moitie = vue.moitie && phraseMoitie(donnees(vue.blocs[0]).moities ?? {}, vue.moitie);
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
      {moitie && <p>{moitie}</p>}
    </>
  );
}

function Evolution({ bloc: { mesure, mots }, donnees: { evolution: points }, ouvrir }: { bloc: Bloc; donnees: MesureRecue; ouvrir: Ouvrir }) {
  if (!points.length) return <Discret>{VIDE}</Discret>;
  return <><Courbe points={points} mots={mots!} surPeriode={(tranche) => ouvrir({ mesure, tranche })} /><Discret>{mots!.taux ? LECTURE_TAUX : LECTURE}</Discret></>;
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
      <Discret>{LECTURE_PARTS}</Discret>
    </>
  );
}
