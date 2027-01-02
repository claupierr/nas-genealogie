// Écran Arbre : ascendants et descendants d'une personne. Choisir une carte ne change pas le dessin : on s'y centre ensuite, si on le veut. En mode lien, c'est
// l'arbre de la personne A, et le chemin jusqu'à B s'y suit.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { changerAdresse } from '../noyau/adresse.ts';
import { envoyer } from '../noyau/api.ts';
import { useDernier, useParametre, useTitre } from '../noyau/crochets.ts';
import { nomComplet, prenom } from '../noyau/format.ts';
import { tenter } from '../noyau/message.ts';
import type { Fiche, PersonneLiee, Reglages } from '../noyau/modeles.ts';
import { disposer } from '../donnees/disposition.ts';
import { chargerFiche } from '../donnees/fiche.ts';
import type { Filtres as Filtrage } from '../donnees/filtres.ts';
import { retenue } from '../donnees/filtres.ts';
import type { Liaison } from '../donnees/itineraire.ts';
import { avecBranche, chargerLiaison, parcours, suivies, suivre } from '../donnees/itineraire.ts';
import { connue, nommer, voir } from '../donnees/recents.ts';
import { restreindre } from '../donnees/restriction.ts';
import { charger } from '../donnees/sablier.ts';
import { Cadre, useZone } from '../rendu/cadre.tsx';
import { CLAIRES, INCONNUE, cssDe } from '../rendu/couleurs.ts';
import { useColoration, useTeintes } from '../rendu/legende.tsx';
import { useLien } from '../rendu/lien.ts';
import { useParente } from '../rendu/panneau.tsx';
import { Pastille, PastilleCousins, lireCousins } from '../rendu/pastilles.tsx';
import { usePeriode } from '../rendu/periode.ts';
import { VoletPersonne } from '../rendu/personne.tsx';
import { ChampPersonnes } from '../rendu/recherche.tsx';
import type { ArbreCharge } from '../rendu/sceneArbre.ts';
import { SceneArbre } from '../rendu/sceneArbre.ts';
import { VoletLien } from '../rendu/trajet.tsx';
import { useFicheDemandee, usePliage } from '../rendu/volet.tsx';
import { quitterInconnue, useEcran } from './Ecran.tsx';

// Ce qui est à l'écran : il ne change qu'une fois tout reçu.
interface Vu { centre: PersonneLiee; cousins: string | null; fiche: Fiche; liaison: Liaison | null; autre: string | null; version: number }

const TOUT = { conjoints: true, fratries: true };  // un lien peut passer par eux

export default function Arbre() {
  const { etat, modifierEtat } = useEcran(), ref = useParametre('personne') ?? etat.centrale, cousins = lireCousins(useParametre('cousins'));
  const demandee = useParametre('lien'), autre = demandee !== ref ? demandee : null, montree = useParametre('autour'), autour = autre ? ref : montree ?? ref;
  const [vu, setVu] = useState<Vu | null>(null), [version, setVersion] = useState(0), [rang, setRang] = useState(0), [etape, setEtape] = useState<string | null>(null);

  // --- Données ---
  useEffect(() => {
    let voulue = true;
    const connu = vu?.version === version ? vu : null, memeFiche = connu?.fiche.ref === ref;
    void tenter(async () => {
      const [centre, fiche, liaison] = await Promise.all([connu?.centre.ref === autour && connu.cousins === cousins ? connu.centre : charger(autour, cousins), memeFiche ? connu.fiche : chargerFiche(ref),
        !autre ? null : memeFiche && connu.autre === autre ? connu.liaison : chargerLiaison(ref, autre), nommer(etat.centrale), autre ? nommer(autre) : null]);
      if (!voulue) return;  // une autre personne a été choisie entre-temps
      voir(fiche);
      if (!(memeFiche && connu.autre === autre)) { setRang(0); setEtape(null); }
      setVu({ centre, cousins, fiche, liaison, autre, version });
    }, (erreur) => { if (voulue) quitterInconnue(erreur); });
    return () => { voulue = false; };
  }, [ref, autour, cousins, autre, version, etat.centrale]);

  const liaison = vu?.liaison ?? null, chemins = useMemo(() => (liaison ? parcours(liaison) : []), [liaison]), suivi = chemins[rang]?.pas.length ? chemins[rang] : null;
  const gardees = useMemo(() => new Set(liaison && suivi ? suivies(liaison, suivi).flatMap((c) => c.personnes.map((p) => p.ref)) : []), [liaison, suivi]);
  const montrerEtape = (r: string | null) => scene.current!.montrerEtape(r && suivi ? suivi.personnes.findIndex((p) => p.ref === r) : null);
  const surEtape = (r: string) => { if (r === etape) montrerEtape(r); else setEtape(r); };  // retouchée, elle revient au milieu
  const lien = useLien({ ref, centrale: etat.centrale, etapes: suivi?.personnes.map((p) => p.ref) ?? [], surPersonnes: (a, b) => changerAdresse({ personne: a, lien: b, autour: null }), surEtape });

  // --- Dessin ---
  const cadre = useRef<HTMLElement>(null), canvas = useRef<HTMLCanvasElement>(null), blocs = useRef<HTMLDivElement>(null), scene = useRef<SceneArbre>(null);
  const { feuille, marges } = useZone(!!lien.places), [but, setBut] = useState<string | null>(null), pliage = usePliage();
  const choisir = (choisie: string) => {
    if (lien.places) { lien.choisir(choisie); return; }
    const ici = scene.current!.porte(choisie);  // sans carte dans cet arbre, elle en devient le centre
    if (choisie === ref) {
      pliage.plier(true);
      if (ici) { scene.current!.choisir(ref, true); return; }
    }
    changerAdresse({ personne: choisie, autour: ici && choisie !== autour ? autour : null });
  };
  const surChoix = useDernier(choisir);
  useLayoutEffect(() => {
    const mienne = scene.current = new SceneArbre(cadre.current!, canvas.current!, blocs.current!, marges, (r) => surChoix.current(r), setBut);
    return () => mienne.detruire();
  }, [surChoix, marges]);

  const centre = vu?.centre, { retenus, montres } = usePeriode(), teintes = useTeintes(), { conjoints, fratries } = etat.reglages;
  const arbre = useMemo((): ArbreCharge | null => centre ? { lien: !!suivi, placer: (o) => {
    const disposition = disposer(restreindre(centre, o.garde!), o);
    return suivi && liaison ? suivre(disposition, suivi, suivies(liaison, suivi).slice(1), o) : disposition;
  } } : null, [centre, suivi, liaison]);
  const reglages = useMemo(() => (suivi ? TOUT : { conjoints, fratries }), [!suivi, conjoints, fratries]);
  const lignee = useMemo(() => (centre ? { centre: suivi ? avecBranche(centre, suivi) : centre } : undefined), [centre, suivi]), coloration = useColoration(lignee, null, retenus);
  const garder = (filtres: Filtrage) => (p: PersonneLiee) => p.ref === centre?.ref || p.ref === vu?.fiche.ref || gardees.has(p.ref) || retenue(p, filtres);
  const dessine = useRef<{ arbre?: ArbreCharge; reglages?: object; teintes?: string }>({});
  useLayoutEffect(() => { scene.current!.filtrer(garder(montres)); }, [montres]);
  useLayoutEffect(() => {
    if (!arbre || !coloration) return;
    const recadrer = dessine.current.arbre !== arbre || dessine.current.reglages !== reglages;
    dessine.current = { arbre, reglages, teintes };
    scene.current!.montrer({ arbre, garde: garder(retenus), reglages, coloration }, recadrer);
  }, [arbre, retenus, reglages]);
  useLayoutEffect(() => {
    if (!coloration || (scene.current!.affichage?.coloration === coloration && dessine.current.teintes === teintes)) return;
    dessine.current.teintes = teintes;
    scene.current!.colorer(coloration);
  }, [coloration, teintes]);
  // L'arbre ne glisse vers la personne choisie que si elle vient de changer, sans lui.
  const regard = useRef<Vu | null>(null);
  useLayoutEffect(() => {
    const avant = regard.current;
    regard.current = vu;
    if (suivi) montrerEtape(etape); else if (vu) scene.current!.choisir(vu.fiche.ref, avant?.centre === vu.centre && avant.fiche.ref !== vu.fiche.ref);
  }, [etape, vu, arbre, retenus, reglages]);

  // --- Autour du dessin ---
  useFicheDemandee(pliage);
  useTitre(vu && `${nomComplet(vu.fiche)} — Généalogie`);
  const parente = useParente(vu?.fiche ?? null, etat.centrale, null), defaut = connue(etat.centrale);
  const regler = (cle: 'conjoints' | 'fratries') => tenter(async () => modifierEtat({ reglages: await envoyer<Reglages>('PATCH', '/api/reglages', { [cle]: !etat.reglages[cle] }) }));
  const revenir = () => {
    lien.oublier();
    if (ref === etat.centrale && autour === ref) scene.current!.recadrer(); else changerAdresse({ personne: null, autour: null, lien: null });
  };
  return (
    <Cadre etat={etat} feuille={feuille} surFeuille={() => scene.current?.revoir()} legende={coloration?.legende ?? null} palettes={CLAIRES} zoomer={(f) => scene.current!.zoomer(f)}
      cible={{ centree: but === 'centre', nom: suivi ? 'Voir tout le lien' : centre ? `Recentrer sur ${prenom(centre)}` : 'Recentrer', recentrer: () => scene.current!.recadrer(), toutVoir: () => scene.current!.toutVoir() }}
      aCentrer={vu && !lien.places && vu.fiche.ref !== vu.centre.ref ? vu.fiche : null} surCentrer={() => changerAdresse({ autour: null })}
      defaut={lien.places ? null : defaut} surDefaut={revenir}
      champ={<ChampPersonnes lien={lien} personne={vu?.fiche ?? null} defaut={defaut} surChoix={choisir} />}
      pastilles={!lien.places && (
        <>
          <Pastille nom="Mariage" picto="couple" id="conjoints" active={conjoints} surAppui={() => regler('conjoints')} />
          <Pastille nom="Fratrie" picto="fratrie" id="fratries" active={fratries} surAppui={() => regler('fratries')} />
          <PastilleCousins choisis={cousins} nombres={centre?.cousins?.nombres ?? null} />
        </>
      )}
      volet={lien.places ? (
        <VoletLien places={lien.places} liaison={vu?.centre.ref === ref && vu.autre === autre ? liaison : null} chemins={chemins} rang={rang} etape={etape} pliage={pliage} surRang={(k) => { setRang(k); setEtape(null); }} surEtape={surEtape}
          couleurDe={(p) => (p.ref === ref ? 'var(--or)' : cssDe(coloration?.de(p) ?? INCONNUE, CLAIRES))} />
      ) : vu && (
        <VoletPersonne fiche={vu.fiche} lien={parente} centrale={etat.centrale} pliage={pliage} surChoix={choisir} surValeur={() => setVersion(version + 1)} surCentrale={(centrale) => modifierEtat({ centrale })}
          surBranches={(ancetre) => changerAdresse({ personne: ref, lien: ancetre, autour: null })} />
      )}>
      <section id="arbre" aria-label="Arbre sablier" ref={cadre}>
        <canvas id="dessin" aria-hidden="true" ref={canvas} />
        <div id="blocs" ref={blocs} />
      </section>
    </Cadre>
  );
}
