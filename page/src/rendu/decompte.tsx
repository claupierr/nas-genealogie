// Listes ouvertes par un nombre des statistiques : personnes comptées (avec leur évolution), ou toutes les valeurs d'une mesure. Le reste se charge à la demande.
import type { ReactNode } from 'react';
import { useRef, useState } from 'react';
import { lire } from '../noyau/api.ts';
import { court, enTitre, nombre, nomComplet, pluriel, vie } from '../noyau/format.ts';
import { tenter } from '../noyau/message.ts';
import type { Personne } from '../noyau/modeles.ts';
import type { Ligne } from '../donnees/listes.ts';
import { objet } from '../donnees/listes.ts';
import type { Criteres } from '../donnees/decompte.ts';
import { titreListe, titrePeriodes, titreValeurs } from '../donnees/decompte.ts';
import { ANS_PAR_TRANCHE, periode } from '../donnees/evolution.ts';
import type { LigneStat } from '../donnees/statistiques.ts';
import { useFrappe } from '../gestes/frappe.ts';
import { Histogramme, LigneBarre } from './barres.tsx';
import { Bouton, BoutonLigne, Discret } from './elements.tsx';
import { Volet } from './liste.tsx';

interface Page<L> { lignes: L[]; total: number }
interface PersonnesComptees extends Page<Ligne[]> {
  champs_personne: string[]; libelle: string; precision: string; evolution: [number, number][]; variantes?: string[]; commune?: string; communes?: { cle: string; libelle: string; n: number }[];
}
type ValeursComptees = Page<LigneStat>;

export type Filtrage = Record<string, string>;
type CriteresLus = Record<string, string>;
// Liste à montrer : ce qui a été demandé, et sa première page.
export type ListeRecue = { criteres: CriteresLus; filtres: Filtrage } & ({ personnes: PersonnesComptees; valeurs?: undefined } | { valeurs: ValeursComptees; personnes?: undefined });

const demander = <R,>(quoi: 'liste' | 'valeurs', filtres: Filtrage, criteres: Record<string, string | number>) => (
  lire<R>(`/api/statistiques/${quoi}?${new URLSearchParams({ ...filtres, ...criteres } as Record<string, string>)}`));
const demanderValeurs = ({ valeurs: mesure, tri = 'nombre', sexe }: CriteresLus, filtres: Filtrage, q: string, debut: number) => demander<ValeursComptees>('valeurs', filtres, { mesure, tri, q, debut, ...(sexe && { sexe }) });

// Le sexe choisi dans les filtres l'emporte sur celui d'une carte, même choisi après l'ouverture de la liste.
export async function chargerListe({ sans_filtre, sexe, ...autres }: CriteresLus, tous: Filtrage): Promise<ListeRecue> {
  const filtres = sans_filtre ? { focus: tous.focus } : tous, criteres = sexe && !tous.sexe ? { ...autres, sexe } : autres;
  return criteres.valeurs ? { criteres, filtres, valeurs: await demanderValeurs(criteres, filtres, '', 0) }
    : { criteres: sans_filtre ? { ...criteres, sans_filtre } : criteres, filtres, personnes: await demander<PersonnesComptees>('liste', filtres, criteres) };
}

// Lignes déjà reçues, puis un bouton pour la suite. suite(debut) rend la page suivante.
function Pages<L>({ premiere, suite, classe, enLigne }: { premiere: Page<L>; suite: (debut: number) => Promise<Page<L>>; classe?: string; enLigne: (ligne: L, k: number) => ReactNode }) {
  const [ajoutees, setAjoutees] = useState<L[]>([]), [attente, setAttente] = useState(false), lignes = [...premiere.lignes, ...ajoutees];
  const continuer = async () => {
    setAttente(true);
    await tenter(async () => { const { lignes: recues } = await suite(lignes.length); setAjoutees((avant) => [...avant, ...recues]); });
    setAttente(false);
  };
  return (
    <>
      <ul className={classe}>{lignes.map(enLigne)}</ul>
      {lignes.length < premiere.total && <Bouton className="contour suite-liste" disabled={attente} onClick={continuer}>{`Afficher la suite (${nombre(lignes.length)} sur ${nombre(premiere.total)})`}</Bouton>}
    </>
  );
}

interface Actions { ouvrir: (criteres: Criteres) => void; surPersonne: (ref: string) => void; surFermer: () => void }
let numeros = 0;
const numeroter = new WeakMap<object, number>();  // une clé par liste reçue : la suivante repart de sa première page
const cleDe = (recue: object) => numeroter.get(recue) ?? numeroter.set(recue, ++numeros).get(recue)!;

export function Decompte({ liste, ...actions }: { liste: ListeRecue | null } & Actions) {
  if (!liste) return <Volet nom="Personnes comptées" ouvert cache titre="" sousTitre="" cle={null} surFermer={actions.surFermer} />;
  return liste.personnes ? <Personnes {...liste} {...actions} /> : <Valeurs key={cleDe(liste)} {...liste} {...actions} />;
}

function Personnes({ criteres, filtres, personnes: recue, ouvrir, surPersonne, surFermer }: ListeRecue & { personnes: PersonnesComptees } & Actions) {
  const changer = (plus: Criteres) => ouvrir({ ...criteres, ...plus });  // la même liste, resserrée ou élargie
  const { evolution, communes = [], variantes = [] } = recue, tranche = criteres.tranche === undefined ? null : Number(criteres.tranche), unite = criteres.mesure === 'enfants' ? 'couple' : 'personne';
  const { titre, sousTitre } = titreListe(criteres, recue.libelle), datees = evolution.reduce((total, [, n]) => total + n, 0), maximum = Math.max(...communes.map((c) => c.n));
  const restriction = (texte: string, cle: string) => <Bouton className="jeton" title="Retirer cette restriction" onClick={() => changer({ [cle]: undefined })}>{texte} ×</Bouton>;
  const enLigne = (membres: Ligne[], k: number) => (
    <li key={k} className={membres.length > 1 ? 'couple' : ''}>
      {membres.map((m) => objet<Personne>(recue.champs_personne, m)).map((p, rang) => <BoutonLigne key={rang} titre={nomComplet(p)} detail={vie(p)} surAppui={() => surPersonne(p.ref)} />)}
    </li>
  );
  return (
    <Volet nom="Personnes comptées" ouvert titre={titre} sousTitre={[pluriel(recue.total, unite), sousTitre, recue.precision].filter(Boolean).join(' · ')} cle={recue} surFermer={surFermer}>
      {(tranche !== null || criteres.commune) && <p className="restrictions">{tranche !== null && restriction(periode(tranche), 'tranche')}{criteres.commune && restriction(recue.commune!, 'commune')}</p>}
      {variantes.length > 0 && <Discret>{`Avec ${variantes.map(enTitre).join(', ')}.`}</Discret>}
      {evolution.length > 0 && (
        <>
          <h3>{titrePeriodes(criteres.mesure)}</h3>
          <Histogramme evolution={evolution} choisie={tranche} surPeriode={(t) => changer({ tranche: t ?? undefined })} />
          <Discret>{`Une colonne pour ${ANS_PAR_TRANCHE} ans. ${pluriel(datees, unite)} avec une date connue.`}</Discret>
        </>
      )}
      {communes.length > 0 && !criteres.commune && (
        <>
          <h3>Communes de naissance</h3>
          <ul>{communes.map((c) => <LigneBarre key={c.cle} ligne={c} maximum={maximum} surAppui={() => changer({ commune: c.cle })} />)}</ul>
        </>
      )}
      <h3>{enTitre(`${unite}s`)}</h3>
      <Pages key={cleDe(recue)} premiere={recue} classe="comptees" enLigne={enLigne} suite={(debut) => demander<PersonnesComptees>('liste', filtres, { ...criteres, debut })} />
    </Volet>
  );
}

function Valeurs({ criteres, filtres, valeurs, ouvrir, surFermer }: ListeRecue & { valeurs: ValeursComptees } & Actions) {
  const [{ q, recue }, setTrouvees] = useState({ q: '', recue: valeurs }), derniere = useRef(''), mesure = criteres.valeurs, maximum = Math.max(...recue.lignes.map((l) => l.n), 1);
  const surFrappe = useFrappe((saisie) => tenter(async () => {
    const texte = saisie.trim(), trouvees = await demanderValeurs(criteres, filtres, texte, 0);
    if (derniere.current === saisie) setTrouvees({ q: texte, recue: trouvees });  // sinon, une frappe plus récente
  }));
  return (
    <Volet nom="Personnes comptées" ouvert titre={titreValeurs(mesure)} sousTitre={nombre(recue.total) + (recue.total > 1 ? ' différents' : ' seul')} cle={valeurs} surFermer={surFermer}>
      <input type="search" placeholder="Chercher" aria-label="Chercher dans la liste" autoComplete="off" maxLength={60}
        onInput={(e) => { derniere.current = e.currentTarget.value; surFrappe(derniere.current); }} />
      <Pages key={cleDe(recue)} premiere={recue} suite={(debut) => demanderValeurs(criteres, filtres, q, debut)} enLigne={(l) => (
        <LigneBarre key={l.cle} ligne={l} maximum={maximum} detail={[l.precision, l.depuis && `dès ${court(...l.depuis)}`].filter(Boolean).join(', ')} surAppui={() => ouvrir({ mesure, cle: l.cle, sexe: criteres.sexe })} />
      )} />
    </Volet>
  );
}
