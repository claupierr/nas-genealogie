// Écran Lieux à vérifier : communes sans position, ou dont la position contredit le département. Une correction vaut pour toutes leurs occurrences.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { envoyer, lire } from '../noyau/api.ts';
import { useDernier, useTitre } from '../noyau/crochets.ts';
import { nombre, pluriel } from '../noyau/format.ts';
import { signaler, tenter } from '../noyau/message.ts';
import { useFrappe } from '../gestes/frappe.ts';
import { Bouton, Segments } from '../rendu/elements.tsx';
import { BarreRetour } from '../rendu/entete.tsx';
import type { Point, Repere } from '../rendu/sceneLieux.ts';
import { SceneLieux } from '../rendu/sceneLieux.ts';
import { useClasses } from './Ecran.tsx';

const ETATS = { absent: 'sans position', douteux: 'position contraire au département', corrige: 'corrigé', ecarte: 'laissé hors de la carte' };

interface Lieu {
  cle: string; commune: string; code: string; departement: string; pays: string; etat: keyof typeof ETATS; personnes: number;
  lu: Point | null; point: Point | null; alentours: Point | null; proposition: { point: Point; motif: string } | null;
}
interface Correction { cle: string; point: Point | 'ecarte' | null }

const precision = (l: Lieu) => [l.code, l.departement, l.pays].filter(Boolean).join(', ');
const aVerifier = (l: Lieu) => l.etat === 'absent' || l.etat === 'douteux';
const visibles = (lieux: Lieu[], corriges: boolean) => lieux.filter((l) => aVerifier(l) !== corriges);

export default function Lieux() {
  const [lieux, setLieux] = useState<Lieu[] | null>(null), [corriges, setCorriges] = useState(false), [choisi, setChoisi] = useState<Lieu | null>(null), [pose, setPose] = useState<Point | null>(null);
  const fond = useRef<HTMLDivElement>(null), panneau = useRef<HTMLDivElement>(null), scene = useRef<SceneLieux>(null);
  useClasses('plein-ecran page-lieux');
  useTitre('Lieux à vérifier — Généalogie');
  useEffect(() => { void tenter(async () => setLieux(await lire<Lieu[]>('/api/lieux'))); }, []);

  const choisir = (l: Lieu | null) => { setChoisi(l); setPose(null); };
  const surPoint = useDernier((point: Point) => { if (choisi) setPose(point); });
  useLayoutEffect(() => {
    const mienne = scene.current = new SceneLieux(fond.current!, (point) => surPoint.current(point));
    return () => mienne.detruire();
  }, [surPoint]);
  useLayoutEffect(() => {
    const l = choisi, reperes: (Repere | false | null | undefined)[] = [l?.lu && l.etat !== 'corrige' && [l.lu, 'Position du fichier', 'orange'], l?.point && [l.point, 'Position retenue', 'vert'],
      l?.proposition && [l.proposition.point, 'Proposition', 'bleu'], pose && [pose, 'Ici', 'vert']];
    scene.current!.montrer(reperes.filter((r) => !!r));
  }, [choisi, pose]);
  const viser = (point: Point, zoom: number) => scene.current!.viser(point, zoom, panneau.current!.offsetHeight);
  useLayoutEffect(() => {
    if (!choisi) return;
    const connu = choisi.point ?? choisi.proposition?.point, point = connu ?? choisi.alentours ?? choisi.lu;  // une position douteuse trompe : le département d'abord
    if (point) viser(point, connu ? 8 : 7);
  }, [choisi]);

  const corriger = (corrections: Correction[], message: string) => tenter(async () => {
    await envoyer('PUT', '/api/lieux', { corrections });
    signaler(message);
    const rang = visibles(lieux!, corriges).findIndex((l) => l.cle === choisi?.cle), relus = await lire<Lieu[]>('/api/lieux');
    setLieux(relus);
    choisir(visibles(relus, corriges)[Math.max(0, rang)] ?? null);  // le suivant prend sa place dans la liste
  });

  const liste = visibles(lieux ?? [], corriges), propositions = (lieux ?? []).filter((l) => l.proposition), restent = (lieux ?? []).filter(aVerifier).length;
  const action = (id: string, texte: string, cache: boolean, point: () => Correction['point'], message: string, className = 'contour') => (
    <Bouton className={className} id={id} hidden={cache} onClick={() => corriger([{ cle: choisi!.cle, point: point() }], message)}>{texte}</Bouton>
  );
  return (
    <>
      <BarreRetour vers="/donnees" retour="Gestion des données" titre="Lieux à vérifier" etat={<p id="etat"><Link to="/carte">Voir la carte</Link></p>} />
      <main id="ecran">
        <section id="verification" className="carte" aria-label="Lieux à vérifier">
          <p className="discret" id="resume" role="status">{lieux && `${nombre(restent)} à vérifier, ${pluriel(lieux.length - restent, 'traité')}`}</p>
          <Segments nom="Lieux montrés" cle="corriges" choix={[['0', 'À vérifier'], ['1', 'Traités']]} actif={corriges ? '1' : '0'} surChoix={(v) => { setCorriges(v === '1'); choisir(null); }} />
          <Bouton className="contour" id="tout-accepter" hidden={corriges || !propositions.length}
            onClick={() => corriger(propositions.map((l) => ({ cle: l.cle, point: l.proposition!.point })), 'Propositions acceptées : elles sont dans « Traités »')}>{`Accepter les ${nombre(propositions.length)} propositions`}</Bouton>
          <ul id="lieux">
            {liste.map((l) => (
              <li key={l.cle}><Bouton className="lieu" aria-pressed={l === choisi} onClick={() => choisir(l)}><b>{l.commune}</b><small>{precision(l)}</small>
                <small>{`${pluriel(l.personnes, 'personne')} · ${ETATS[l.etat]}${l.proposition ? ` · proposé : ${l.proposition.motif}` : ''}`}</small></Bouton></li>
            ))}
            {lieux && !liste.length && <li className="discret">{corriges ? 'Aucune correction.' : 'Tous les lieux sont situés.'}</li>}
          </ul>
        </section>
        <section id="carte" aria-label="Position du lieu">
          <div id="fond" ref={fond} />
          <div id="correction" className="carte" hidden={!choisi} ref={panneau}>
            <div><h2>{choisi?.commune}</h2><p className="discret">{choisi && `${precision(choisi)} · touchez la carte pour placer ce lieu`}</p></div>
            {choisi && <Communes key={choisi.cle + choisi.etat} surChoix={(point) => { setPose(point); viser(point, 9); }} />}
            <div className="actions">
              {action('enregistrer', 'Enregistrer ici', !pose, () => pose, 'Position enregistrée', 'plein')}
              {action('accepter', 'Accepter', !choisi?.proposition, () => choisi!.proposition!.point, 'Position enregistrée')}
              {action('garder', 'Garder celle du fichier', choisi?.etat !== 'douteux', () => choisi!.lu, 'Position du fichier gardée')}
              {action('ecarter', 'Hors de la carte', choisi?.etat === 'ecarte', () => 'ecarte', 'Lieu laissé hors de la carte')}
              {action('annuler', 'Retirer', !choisi || aVerifier(choisi), () => null, 'Correction retirée')}
            </div>
          </div>
        </section>
      </main>
    </>
  );
}

// Recherche d'une commune ou d'une ville, pour y placer le lieu.
function Communes({ surChoix }: { surChoix: (point: Point) => void }) {
  const [trouvees, setTrouvees] = useState<{ nom: string; precision: string; point: Point }[]>([]), derniere = useRef('');
  const surFrappe = useFrappe((texte) => tenter(async () => {
    const recues = texte.trim() ? await lire<typeof trouvees>(`/api/lieux/recherche?q=${encodeURIComponent(texte)}`) : [];
    if (texte === derniere.current) setTrouvees(recues);  // sinon, une frappe plus récente
  }));
  return (
    <>
      <input type="search" id="trouver" placeholder="Chercher une commune ou une ville" aria-label="Chercher une commune ou une ville" autoComplete="off" maxLength={100}
        onInput={(e) => { derniere.current = e.currentTarget.value; surFrappe(derniere.current); }} />
      <ul id="trouves">{trouvees.map((t, k) => <li key={k}><Bouton className="lieu" onClick={() => { setTrouvees([]); surChoix(t.point); }}><b>{t.nom}</b><small>{t.precision}</small></Bouton></li>)}</ul>
    </>
  );
}
