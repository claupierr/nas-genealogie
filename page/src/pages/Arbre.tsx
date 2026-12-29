// Écran Arbre : personne centrale (portée par l'adresse), lien entre deux personnes, panneau de la personne, réglages d'affichage.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { TELEPHONE, changerAdresse } from '../noyau/adresse.ts';
import { envoyer } from '../noyau/api.ts';
import { useDernier, useMedia, useParametre, useRetour, useTitre } from '../noyau/crochets.ts';
import { nombre, nomComplet, prenom } from '../noyau/format.ts';
import { signaler, tenter } from '../noyau/message.ts';
import type { Fiche, Personne, PersonneLiee, Reglages } from '../noyau/modeles.ts';
import { colorer } from '../donnees/coloration.ts';
import { disposer } from '../donnees/disposition.ts';
import { chargerFiche } from '../donnees/fiche.ts';
import type { Filtres as Filtrage } from '../donnees/filtres.ts';
import { retenue } from '../donnees/filtres.ts';
import { chargerLiaison, chercherPlace, disposerLiaison } from '../donnees/liaison.ts';
import { restreindre } from '../donnees/restriction.ts';
import { charger } from '../donnees/sablier.ts';
import { Case } from '../rendu/champs.tsx';
import { Discret, Rond } from '../rendu/elements.tsx';
import { BoutonFiltrer, Filtres } from '../rendu/filtres.tsx';
import { AvecFrise } from '../rendu/frise.tsx';
import { ChoixCouleur, useTeintes, useVariable } from '../rendu/legende.tsx';
import type { Annonce, Nomme } from '../rendu/lien.tsx';
import { PastilleLien } from '../rendu/lien.tsx';
import { Panneau, useParente } from '../rendu/panneau.tsx';
import { useFiltres } from '../rendu/periode.ts';
import type { ArbreCharge } from '../rendu/sceneArbre.ts';
import { SceneArbre } from '../rendu/sceneArbre.ts';
import { useEcran } from './Ecran.tsx';

type Places = [string | null, string | null];  // personne 1, personne 2 ; null : à choisir
interface Change { place: number; ancien: string; touchee: boolean; proche: boolean }
// Ce qui est à l'écran : il ne change qu'une fois tout reçu.
interface Vu { arbre: ArbreCharge; fiche: Fiche; places: Places | null; lie: boolean; version: number }

const nommer = (p: Personne): Nomme => ({ prenom: prenom(p), complet: nomComplet(p) });
const allerAuLien = (k: number, ref: string, autre: string) => changerAdresse({ personne: ref, lien: autre, bout: k === 1 ? 1 : null });
const COUSINS = ['Germains', 'Issus de germains', '3e degré', '4e degré', '5e degré'];  // comme calculs/cousins.rs
const lireCousins = (texte: string | null) => (/^[1-5]$/.test(texte ?? '') ? texte : null);
const garder = (centre: string | undefined, filtres: Filtrage) => (p: PersonneLiee) => p.ref === centre || retenue(p, filtres);

// L'arbre d'une personne, ou son lien avec l'autre.
async function chargerArbre(ref: string, liees: [string, string] | null, cousins: string | null, cle: string): Promise<ArbreCharge> {
  const liaison = liees && await chargerLiaison(...liees);
  if (liaison?.chemin.length) {
    return { cle, lien: true, lignee: { bouts: [liaison.chemin[0], liaison.chemin.at(-1)!] }, placer: (o) => disposerLiaison(liaison, o), avis: liaison.sang ? '' : 'Aucun ancêtre commun connu : lien par mariage.' };
  }
  const centre = await charger(ref, cousins);
  return { cle, lien: false, centre: centre.ref, lignee: { centre }, cousins: centre.cousins!.nombres, placer: (o) => disposer(restreindre(centre, o.garde!), o), avis: liees ? 'Aucun lien connu entre ces deux personnes.' : '' };
}

export default function Arbre() {
  const { etat, modifierEtat, chercherPersonne } = useEcran({ surPersonne: (ref) => choisir(ref), pourQui: () => (attendue ? `Personne ${attendue} : ` : '') });

  // --- Mode lien. Dans l'adresse : `personne`, celle dont on montre la fiche, et `lien`, l'autre ; `bout` = 1 si `personne` est la première ---
  const ref = useParametre('personne') ?? etat.centrale, autre = useParametre('lien'), premiere = useParametre('bout') === '1', lie = !!autre && autre !== ref;
  const [attente, setAttente] = useState<Places | null>(null);  // mode ouvert, une place encore vide
  const [place, setPlace] = useState<number | null>(null);      // place touchée : la prochaine personne choisie la prend, au lieu de remplacer la plus proche
  const [annonce, setAnnonce] = useState<Annonce | null>(null);
  const change = useRef<Change | null>(null);                   // dernier remplacement, à annoncer une fois l'arbre dessiné
  const places: Places | null = lie ? (premiere ? [ref, autre] : [autre, ref]) : attente, [un, deux] = places ?? [null, null];
  const attendue = place ?? (lie || !attente ? null : attente.indexOf(null) + 1);

  // --- Personne et arbre à dessiner ---
  const noms = useRef(new Map<string, Nomme>()), [vu, setVu] = useState<Vu | null>(null), [version, setVersion] = useState(0), numero = useRef(0);
  const cousins = lireCousins(useParametre('cousins')), cle = lie ? `${un} ${deux}` : `${ref} ${cousins ?? ''}`;
  useEffect(() => {
    const mien = ++numero.current, relire = vu?.version !== version, memeArbre = !relire && vu?.arbre.cle === cle, connus = noms.current;
    void tenter(async () => {
      const [arbre, fiche] = await Promise.all([memeArbre ? vu.arbre : chargerArbre(ref, lie ? [un!, deux!] : null, cousins, cle), !relire && vu?.fiche.ref === ref ? vu.fiche : chargerFiche(ref),
        ...[un, deux].filter((r) => r && r !== ref && !connus.has(r)).map(async (r) => { connus.set(r!, nommer(await chargerFiche(r!))); })]);
      if (mien !== numero.current) return;  // une autre personne a été choisie entre-temps
      connus.set(ref, nommer(fiche));
      setVu({ arbre, fiche, places, lie, version });
      setAnnonce(lie && change.current ? annoncer(change.current, connus.get(change.current.place === 1 ? un! : deux!)!, connus.get(change.current.ancien)!) : null);
      if (lie) change.current = null;
      if (!memeArbre && arbre.avis) signaler(arbre.avis);
    });
  }, [ref, cle, un, deux, lie, cousins, version]);
  useEffect(() => () => { numero.current++; }, []);

  const quitterLien = () => { setAttente(null); setPlace(null); change.current = null; };
  useRetour(quitterLien);

  function basculerLien() {
    if (places) {
      quitterLien();
      changerAdresse({ lien: null, bout: null });
    } else if (ref === etat.centrale) setAttente([ref, null]);
    else allerAuLien(2, ref, etat.centrale);
  }

  // Poubelle de la consigne : retire la personne de la place touchée, qui redevient à choisir. Sans lien complet, il n'y a rien à garder : on quitte.
  function viderPlace() {
    if (!lie) { basculerLien(); return; }
    const reste = (attendue === 1 ? deux : un)!;
    quitterLien();
    setAttente(attendue === 1 ? [null, reste] : [reste, null]);
    changerAdresse({ personne: reste, lien: null, bout: null });
  }

  // En mode lien, la personne choisie prend la place touchée, sinon la place vide, sinon celle de la plus proche des deux.
  async function placer(choisie: string) {
    const deja = places!.indexOf(choisie) + 1;
    if (deja) {
      if (attendue && attendue !== deja) { signaler(`C’est déjà la personne ${deja}.`); return; }
      setPlace(null);
      if (lie && choisie !== vu?.fiche.ref) allerAuLien(deja, choisie, places![2 - deja]!);  // l'autre bout du lien : on montre sa fiche
      else if (!attendue) changerAdresse({ personne: choisie, fiche: 1 });
      return;
    }
    const mien = ++numero.current, { place: k, proche } = attendue ? { place: attendue, proche: false } : await chercherPlace(choisie, un!, deux!);
    if (mien !== numero.current) return;  // une autre personne a été choisie entre-temps
    const reste = places![2 - k];
    if (lie) change.current = { place: k, ancien: places![k - 1]!, touchee: !!attendue, proche };
    setPlace(null);
    setAttente(reste ? null : k === 1 ? [choisie, null] : [null, choisie]);
    if (reste) allerAuLien(k, choisie, reste); else changerAdresse({ personne: choisie });
  }

  function choisir(choisie: string) {
    if (places) void tenter(() => placer(choisie));
    else changerAdresse(choisie === vu?.fiche.ref ? { personne: choisie, fiche: 1 } : { personne: choisie });
  }

  function revenirAccueil() {
    quitterLien();
    changerAdresse({ personne: null, lien: null, bout: null, fiche: null });
  }

  // --- Dessin ---
  const cadre = useRef<HTMLElement>(null), canvas = useRef<HTMLCanvasElement>(null), blocs = useRef<HTMLDivElement>(null), scene = useRef<SceneArbre>(null), surChoix = useDernier(choisir);
  useLayoutEffect(() => {
    const mienne = scene.current = new SceneArbre(cadre.current!, canvas.current!, blocs.current!, (r) => surChoix.current(r));
    return () => mienne.detruire();
  }, [surChoix]);

  const arbre = vu?.arbre, { retenus, montres } = useFiltres(), variable = useVariable(), teintes = useTeintes(), { reglages } = etat;
  const coloration = useMemo(() => arbre && colorer(variable, arbre.lignee), [arbre, variable]);
  const dessine = useRef<{ arbre?: ArbreCharge; reglages?: Reglages; teintes?: string }>({});
  useLayoutEffect(() => { scene.current!.filtrer(garder(arbre?.centre, montres)); }, [montres]);
  useLayoutEffect(() => {
    if (!arbre || !coloration) return;
    const recadrer = dessine.current.arbre !== arbre || dessine.current.reglages !== reglages;
    dessine.current = { arbre, reglages, teintes };
    scene.current!.montrer({ arbre, garde: garder(arbre.centre, retenus), reglages, coloration }, recadrer);
  }, [arbre, retenus, reglages]);
  useLayoutEffect(() => {
    if (!coloration || (scene.current!.affichage?.coloration === coloration && dessine.current.teintes === teintes)) return;
    dessine.current.teintes = teintes;
    scene.current!.colorer(coloration);
  }, [coloration, teintes]);

  const lien = useParente(vu?.fiche ?? null, etat.centrale), telephone = useMedia(TELEPHONE);
  useTitre(vu && `${nomComplet(vu.fiche)} — Généalogie`);
  const legende = <div id="legende"><ChoixCouleur legende={coloration?.legende ?? null} /></div>;  // au téléphone, le panneau n'a pas la place
  const reglage = (cle: 'conjoints' | 'fratries', texte: string) => (
    <Case id={cle} cochee={reglages[cle]} surChange={(cochee) => tenter(async () => modifierEtat({ reglages: await envoyer<Reglages>('PATCH', '/api/reglages', { [cle]: cochee }) }))}> {texte}</Case>
  );
  return (
    <>
      <Filtres cle="branche" etat={etat}>Seules restent les personnes de cette branche et de la période, et la personne centrale. Un pointillé passe par-dessus les générations écartées.</Filtres>
      <main id="ecran">
        <AvecFrise annees={etat.annees} en="section" className="carte" aria-label="Période vécue">{(frise) => (
          <>
            <div id="colonne">
              <section id="arbre" aria-label="Arbre sablier" ref={cadre}>
                <canvas id="dessin" aria-hidden="true" ref={canvas} />
                <div id="blocs" ref={blocs} />
                <div className="commandes">
                  <div className="ronds">
                    <Rond picto="plus" titre="Agrandir" id="zoom-plus" onClick={() => scene.current!.zoomer(1.3)} />
                    <Rond picto="moins" titre="Réduire" id="zoom-moins" onClick={() => scene.current!.zoomer(1 / 1.3)} />
                    <Rond picto="recadrer" titre="Revenir près de la personne centrale" id="recadrer" onClick={() => scene.current!.recadrer()} />
                    <Rond picto="arbre" titre="Voir tout l’arbre" id="tout-voir" onClick={() => scene.current!.toutVoir()} />
                    <BoutonFiltrer cle="branche" />
                    <Rond picto="reglages" titre="Réglages d’affichage" popoverTarget="affichage" />
                    <Rond picto="personnes" titre="Cousins" id="montrer-cousins" className={cousins ? 'rond actif' : 'rond'} hidden={!!places} popoverTarget="cousins" />
                  </div>
                  <PastilleLien noms={vu?.places?.map((r) => (r ? noms.current.get(r) ?? null : null)) ?? null} active={vu?.places ? attendue : null} annonce={annonce} surBouton={basculerLien}
                    surPlace={(k) => { setPlace(place === k ? null : k); setAnnonce(null); }} surRecherche={() => chercherPersonne(choisir)} surPoubelle={viderPlace} surFinAnnonce={() => setAnnonce(null)} />
                </div>
                <div id="cousins" className="boite de-cote" popover="auto">
                  <fieldset><legend>Cousins de la même génération</legend>
                    {[null, ...COUSINS].map((nom, k) => {
                      const n = k ? arbre?.cousins?.[k - 1] ?? 0 : null, choisi = String(k) === (cousins ?? '0');
                      return <label key={k} className={n === 0 ? 'discret' : undefined}><input type="radio" name="cousins" value={k} checked={choisi} disabled={n === 0 && !choisi} onChange={() => changerAdresse({ cousins: k || null })} /> {nom ?? 'Aucun'}{n !== null && <span className="total">{nombre(n)}</span>}</label>;
                    })}
                  </fieldset>
                  <Discret>Chaque degré comprend les plus proches.</Discret>
                </div>
                <div id="affichage" className="boite" popover="auto">
                  {reglage('conjoints', 'Conjoints')}
                  {reglage('fratries', 'Frères et sœurs de la personne centrale')}
                  {telephone && legende}
                </div>
              </section>
              {frise}
            </div>
            <Panneau fiche={vu?.fiche ?? null} arrivee={vu?.fiche.ref === ref} lien={lien} centrale={etat.centrale} chercherPersonne={chercherPersonne} surChoix={choisir} surValeur={() => setVersion(version + 1)}
              surCentrale={(centrale) => modifierEtat({ centrale })} surBranches={(ancetre) => allerAuLien(2, ref, ancetre)} vers={['/constellation', 'temps', 'Voir dans le temps']} classes={[vu?.lie && 'lie', vu?.places && 'mode-lien'].filter(Boolean).join(' ')}
              legende={telephone ? <></> : legende} apres={<Rond picto="accueil" titre="Revenir à la personne centrale" id="accueil" onClick={revenirAccueil} />} />
          </>
        )}</AvecFrise>
      </main>
    </>
  );
}

const annoncer = ({ place, touchee, proche }: Change, nouvelle: Nomme, ancienne: Nomme): Annonce => (
  { place, texte: touchee ? '' : `${nouvelle.prenom} remplace ${ancienne.prenom}${proche ? ', plus proche' : ''}` });
