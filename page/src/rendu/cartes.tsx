// Cartes de l'écran Statistiques : titre, couverture, vues au choix, lignes.
import { memo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { court, nombre } from '../noyau/format.ts';
import { couleurDomaine } from '../donnees/coloration.ts';
import type { Criteres } from '../donnees/decompte.ts';
import { periode } from '../donnees/evolution.ts';
import { POPULATIONS } from '../donnees/filtres.ts';
import type { Bloc, CarteStat, LigneStat, MesureRecue, Options, VueStat } from '../donnees/statistiques.ts';
import { distinguer, expliquer, mesureDe, vueDuGroupe } from '../donnees/statistiques.ts';
import { animerHauteur } from './animation.ts';
import { LigneBarre } from './barres.tsx';
import { Choix } from './champs.tsx';
import { Bouton, Discret } from './elements.tsx';
import { Aires, Courbe } from './evolution.tsx';
import { Pastille } from './explication.tsx';
import { Legende, useTeintes } from './legende.tsx';

const COURTE = 8;  // lignes avant « Voir plus » ; 5 quand la carte a deux parties
const VIDE = 'Aucune donnée avec ces filtres.';
const SEXES: [string, string][] = [['', 'Tous'], ['F', 'Femmes'], ['M', 'Hommes']];
const FIXES = /^(distances|transmis_de|domaines)/;  // toujours montrées en entier

// Mesures d'une carte, telles que le serveur les a rendues, et ce qui était demandé alors ; cle : de la demande.
export interface ReponseCarte { cle: string; mesures: Record<string, MesureRecue>; sens: string; options: Options }
type Ouvrir = (criteres: Criteres) => void;

interface Propres { carte: CarteStat; reponse: ReponseCarte | null; attente: boolean; adresseCarte: string; ouvrir: Ouvrir; options: Options; sexeImpose: string | null; surOptions: (changees: Partial<Options>) => void }

// attente : une nouvelle réponse est demandée ; ouvrir(criteres) : liste demandée ; options, surOptions : réglages d'une carte qui a `option` ; sexeImpose : celui du filtre de l'écran
export const Carte = memo(function Carte({ carte, reponse, attente, adresseCarte, ouvrir: ouvrirListe, options, sexeImpose, surOptions }: Propres) {
  const [vue, setVue] = useState(carte.vues[0]), [etendue, setEtendue] = useState(false), element = useRef<HTMLElement>(null);
  const premier = vue.blocs[0], donnees = (bloc: Bloc) => reponse!.mesures[mesureDe(bloc.mesure, reponse!.options.tous)];
  const ouvrir: Ouvrir = (criteres) => ouvrirListe({ ...criteres, sexe: reponse!.options.sexe });
  const surVue = (choisie: VueStat) => { setVue(choisie); setEtendue(false); };
  const etendre = () => animerHauteur(element.current!, () => setEtendue(!etendue));
  return (
    <section className={attente ? 'carte carte-n attente-n' : 'carte carte-n'} aria-label={carte.titre} ref={element}>
      <div className="tete">
        <Pastille picto={carte.picto} titre={carte.titre} explication={expliquer(carte, vue, reponse?.sens ?? POPULATIONS[0])} />
        <div><h2>{carte.titre}</h2><p className="discret">{reponse && <Phrase vue={vue} mesure={mesureDe(premier.mesure, reponse.options.tous)} donnees={donnees(premier)} ouvrir={ouvrir} />}</p></div>
      </div>
      {carte.vues.length > 1 && (!carte.option && !vue.groupe ? <Boutons carte={carte} vue={vue} surVue={surVue} /> : (
        <div className="menus">
          {carte.option ? <MenuSexe choisi={options.sexe} impose={sexeImpose} surSexe={(s) => surOptions({ sexe: s })} /> : <MenuGroupe carte={carte} vue={vue} surVue={surVue} />}
          <MenuVue carte={carte} vue={vue} surVue={surVue} />
        </div>
      ))}
      {carte.option && (
        <label className="option"><input type="checkbox" checked={options.tous} onChange={(e) => surOptions({ tous: e.target.checked })} />Compter tous les prénoms, pas seulement le premier</label>
      )}
      <div className="blocs">
        {reponse && (premier.forme === 'evolution' ? <Evolution bloc={premier} donnees={donnees(premier)} ouvrir={ouvrir} />
          : premier.forme === 'aires' ? <Parts bloc={premier} donnees={donnees(premier)} titre={carte.titre} ouvrir={ouvrir} />
            : <Repartition vue={vue} donnees={donnees} tousPrenoms={reponse.options.tous} etendue={etendue} etendre={etendre} ouvrir={ouvrir} />)}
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

// --- Choisir la vue : un bouton chacune, ou deux menus, le second pour la vue ---

interface ChoixVue { carte: CarteStat; vue: VueStat; surVue: (vue: VueStat) => void }
const paires = (noms: string[]) => [...new Set(noms)].map((nom) => [nom, nom] as const);

const Boutons = ({ carte: { titre, vues }, vue, surVue }: ChoixVue) => (
  <div className="vues" role="group" aria-label={`${titre} : vues`}>{vues.map((v) => <Bouton key={v.nom} aria-pressed={v === vue} onClick={() => surVue(v)}>{v.nom}</Bouton>)}</div>
);
const MenuVue = ({ carte: { vues }, vue: { groupe, nom }, surVue }: ChoixVue) => (
  <Choix aria-label="Vue" valeur={nom!} surValeur={(n) => surVue(vueDuGroupe(vues, groupe, n))} choix={paires(vues.filter((v) => v.groupe === groupe).map((v) => v.nom!))} />
);
const MenuGroupe = ({ carte: { vues }, vue: { groupe, nom }, surVue }: ChoixVue) => (
  <Choix aria-label="Lieu" valeur={groupe!} surValeur={(g) => surVue(vueDuGroupe(vues, g, nom))} choix={paires(vues.map((v) => v.groupe!))} />
);
// impose : celui du filtre de l'écran, qui l'emporte.
const MenuSexe = ({ choisi, impose, surSexe }: { choisi: string | null; impose: string | null; surSexe: (sexe: string | null) => void }) => (
  <Choix aria-label="Sexe" title={impose ? 'Choisi dans les filtres' : undefined} disabled={!!impose} valeur={impose ?? choisi ?? ''} surValeur={(s) => surSexe(s || null)} choix={SEXES} />
);

function Phrase({ vue, mesure, donnees, ouvrir }: { vue: VueStat; mesure: string; donnees: MesureRecue; ouvrir: Ouvrir }) {
  const criteres: Record<'differents' | 'connus' | 'base', Criteres> = {
    differents: { valeurs: mesure, tri: vue.blocs[0].forme === 'anciennete' ? 'anciennete' : undefined }, connus: { mesure }, base: { mesure, ensemble: 1 } };
  return vue.phrase.map((x, k) => (typeof x === 'string' ? x : <Bouton key={k} className="nombre" onClick={() => ouvrir(criteres[x.nombre])}>{nombre(donnees[x.nombre])}</Bouton>));
}

function Repartition({ vue, donnees, tousPrenoms, etendue, etendre, ouvrir }: {
  vue: VueStat; donnees: (bloc: Bloc) => MesureRecue; tousPrenoms: boolean; etendue: boolean; etendre: () => void; ouvrir: Ouvrir;
}) {
  const parties = vue.blocs.map((bloc) => ({
    mesure: mesureDe(bloc.mesure, tousPrenoms), forme: bloc.forme, titre: bloc.titre, lignes: distinguer(donnees(bloc)[(bloc.forme ?? 'lignes') as 'lignes' | 'periodes' | 'anciennete']!) }));
  const longueur = etendue ? Infinity : parties.length > 1 ? 5 : COURTE, montrees = parties.map((p) => (FIXES.test(p.mesure) ? p.lignes : p.lignes.slice(0, longueur)));
  const maximum = Math.max(...montrees.flatMap((lignes) => lignes.map((l) => l.n))) || 1, restent = parties.some((p, k) => montrees[k].length < p.lignes.length);
  const detail = (forme: Bloc['forme'], l: LigneStat) => (forme === 'periodes' ? periode(l.tranche!) : forme === 'anciennete' ? l.depuis && `dès ${court(...l.depuis)}` : l.complement);
  return (
    <>
      {parties.map((p, k) => (
        <div key={p.mesure}>
          {p.titre && <h3>{p.titre}</h3>}
          <ul>{montrees[k].map((l) => (
            <LigneBarre key={`${l.tranche} ${l.cle}`} ligne={l} maximum={maximum} detail={detail(p.forme, l)} surAppui={() => ouvrir({ mesure: p.mesure, cle: l.cle, tranche: l.tranche })} />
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
function Parts({ bloc: { mesure, mots }, donnees: { evolution: points, lignes }, titre, ouvrir }: { bloc: Bloc; donnees: MesureRecue; titre: string; ouvrir: Ouvrir }) {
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
