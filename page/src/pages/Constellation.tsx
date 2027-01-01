// Écran Constellation : les ascendants ou les descendants d'une personne, en graphe libre. Elle est au centre ; choisir une bulle ne change pas le dessin.
// Un lien entre deux personnes s'y suit si toutes ses étapes y sont ; sinon, il se montre dans l'arbre.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Changements } from '../noyau/adresse.ts';
import { allerA, changerAdresse } from '../noyau/adresse.ts';
import { useDernier, useParametre, useTitre } from '../noyau/crochets.ts';
import { nomComplet, pluriel, prenom, vie } from '../noyau/format.ts';
import { signaler, tenter } from '../noyau/message.ts';
import type { Fiche, Personne, PersonneLiee } from '../noyau/modeles.ts';
import { Picto } from '../noyau/pictos.tsx';
import { retenir, session } from '../noyau/session.ts';
import type { Ciel } from '../donnees/ciel.ts';
import { enPas, fil, lireCiel } from '../donnees/ciel.ts';
import { chargerFiche } from '../donnees/fiche.ts';
import type { Filtres as Filtrage } from '../donnees/filtres.ts';
import { SENS, ecrireSens, lireSens, retenue } from '../donnees/filtres.ts';
import type { Liaison } from '../donnees/itineraire.ts';
import { MONTE, chargerLiaison, enLigneDirecte, parcours, suivies } from '../donnees/itineraire.ts';
import { connue, nommer, voir } from '../donnees/recents.ts';
import { charger } from '../donnees/sablier.ts';
import { Cadre, useZone } from '../rendu/cadre.tsx';
import { INCONNUE, cssDe } from '../rendu/couleurs.ts';
import { Bouton } from '../rendu/elements.tsx';
import { useColoration, useTeintes } from '../rendu/legende.tsx';
import { useLien } from '../rendu/lien.ts';
import { useParente } from '../rendu/panneau.tsx';
import { Pastille } from '../rendu/pastilles.tsx';
import { usePeriode } from '../rendu/periode.ts';
import { VoletPersonne } from '../rendu/personne.tsx';
import { ChampPersonnes } from '../rendu/recherche.tsx';
import { SceneCiel } from '../rendu/sceneCiel.ts';
import { VoletLien } from '../rendu/trajet.tsx';
import { useFicheDemandee, usePliage } from '../rendu/volet.tsx';
import { quitterInconnue, useEcran } from './Ecran.tsx';

const DROIT = 1;  // à un degré près, le dessin est droit

interface Lignee { centre: PersonneLiee; sens: string }                    // celle que l'on dessine ; un nouvel objet : un nouveau dessin
interface Vu { lignee: Lignee; fiche: Fiche; liaison: Liaison | null; autre: string | null; version: number }
interface Survol { ciel: Ciel; k: number }

// Personne dont les ascendants montrent ce lien en entier, s'il ne tient pas dans ce dessin ; null : aucune.
const dOuLeVoir = ({ chemin }: Liaison, ref: string, autre: string) => (!enLigneDirecte(chemin) ? null : chemin.pas[0] === MONTE ? ref : autre);

export default function Constellation() {
  const { etat, modifierEtat } = useEcran(), ref = useParametre('personne') ?? etat.centrale, autour = useParametre('autour') ?? ref, sens = lireSens(useParametre('sens'));
  const demandee = useParametre('lien'), autre = demandee !== ref ? demandee : null;

  // --- Personne et lignée ---
  const cadre = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), scene = useRef<SceneCiel>(null);
  const [vu, setVu] = useState<Vu | null>(null), [ciel, setCiel] = useState<Ciel | null>(null), [version, setVersion] = useState(0);
  const [visee, setVisee] = useState(0);              // compte les choix : chacun ramène la personne au milieu, pas Précédent, qui ne vise que si elle change
  const [appuyee, setAppuyee] = useState(false);      // son lien jusqu'au centre se voit
  const [etape, setEtape] = useState<string | null>(null), [survol, setSurvol] = useState<Survol | null>(null);
  const viseeFaite = useRef(0), aViser = useRef(false);
  useEffect(() => {
    let voulue = true;
    const relire = vu?.version !== version, actuel = scene.current!.ciel, memeLien = !relire && vu?.autre === autre && vu?.fiche.ref === ref;
    const connu = !relire && !!vu && vu.lignee.centre.ref === autour && vu.lignee.sens === sens && !!actuel?.rang.has(ref);
    const viser = visee !== viseeFaite.current || ref !== vu?.fiche.ref;
    cadre.current!.classList.toggle('calcul', !connu);
    void tenter(async () => {
      let [fiche, centre, liaison] = await Promise.all([!relire && ref === vu?.fiche.ref ? vu.fiche : chargerFiche(ref), connu ? null : charger(autour), !autre ? null : memeLien ? vu!.liaison : chargerLiaison(ref, autre),
        nommer(etat.centrale), autre ? nommer(autre) : null]);
      if (centre && ref !== autour && !lireCiel(centre, sens).rang.has(ref)) centre = await charger(ref);  // adresse écrite à la main, ou base qui a changé
      if (!voulue) return;  // un autre choix a été fait entre-temps
      if (liaison && autre) {
        const { rang } = lireCiel(centre ?? vu!.lignee.centre, sens);
        if (!liaison.chemin.personnes.every((p) => rang.has(p.ref))) {
          const mieux = dOuLeVoir(liaison, ref, autre);
          if (mieux && !(mieux === autour && sens === SENS[0])) { changerAdresse({ autour: mieux === ref ? null : mieux, sens: null }, true); return; }
          // Demandé ici, il s'ouvre dans l'arbre ; venu d'un autre écran, on voulait la constellation : elle s'affiche sans lui.
          if (vu) allerA(`/?${new URLSearchParams({ personne: ref, lien: autre })}`, true); else changerAdresse({ lien: null }, true);
          signaler(`Ce lien passe par deux lignées : il ${vu ? 'se montre' : 'ne se voit que'} dans l’arbre.`);
          return;
        }
      }
      voir(fiche);
      viseeFaite.current = visee;
      aViser.current = connu && viser && !autre;
      if (centre) setAppuyee(fiche.ref !== centre.ref);
      if (!memeLien) setEtape(null);
      setVu({ lignee: centre ? { centre, sens } : vu!.lignee, fiche, liaison, autre, version });
    }, (erreur) => { if (voulue) quitterInconnue(erreur); }).then(() => { if (voulue) cadre.current?.classList.remove('calcul'); });
    return () => { voulue = false; };
  }, [ref, autour, autre, sens, version, visee, etat.centrale]);

  const aller = (changements: Changements) => { changerAdresse(changements); setVisee((n) => n + 1); };
  // Une bulle garde le dessin en cours ; une personne qui n'y est pas en devient le centre.
  const centrePour = (choisie: string) => { const montre = scene.current!.ciel; return montre?.rang.has(choisie) && choisie !== montre.racine ? montre.racine : null; };
  const surEtape = (r: string) => {  // retouchée, elle revient au milieu
    if (r !== etape) { aViser.current = true; setEtape(r); return; }
    const montre = scene.current!.ciel!, k = montre.rang.get(r);
    if (k !== undefined) scene.current!.viser(montre.personnes[k]);
  };

  const liaison = vu?.liaison ?? null, chemins = useMemo(() => (liaison ? parcours(liaison).slice(0, 1) : []), [liaison]), suivi = chemins[0]?.pas.length ? chemins[0] : null;
  const lignes = useMemo(() => (liaison && suivi ? [...suivies(liaison, suivi), ...parcours(liaison).slice(1)].map((c) => c.personnes.map((p) => p.ref)) : null), [liaison, suivi]);  // le plus court, et toutes les branches
  const lien = useLien({ ref, centrale: etat.centrale, etapes: lignes?.flat() ?? [], surPersonnes: (a, b) => aller({ personne: a, lien: b, autour: centrePour(a) }), surEtape });
  const pliage = usePliage();
  const choisir = (choisie: string) => {
    if (lien.places) { lien.choisir(choisie); return; }
    if (choisie === ref) pliage.plier(true);
    aller({ personne: choisie, autour: centrePour(choisie) });
  };
  const lacher = () => { setAppuyee(false); setEtape(null); };  // plus rien en évidence

  // --- Dessin ---
  const derniers = useDernier({ choisir, lacher }), [degres, setDegres] = useState(0), { feuille, marges } = useZone(!!lien.places);
  useLayoutEffect(() => {
    const angle = Number(session.rotation ?? 0), mienne: SceneCiel = scene.current = new SceneCiel(cadre.current!, canvas.current!, marges, angle, {
      surAngle: (d) => { setDegres(d); retenir({ rotation: d || null }); },
      surSurvol: (k) => setSurvol(k === null ? null : { ciel: mienne.ciel!, k }),
      surAppui: (k) => {
        setAppuyee(k !== null);
        if (k === null) derniers.current.lacher(); else derniers.current.choisir(mienne.ciel!.personnes[k].ref);
      },
    });
    setDegres(angle);
    const surTouche = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector(':popover-open')) derniers.current.lacher(); };
    document.addEventListener('keydown', surTouche);
    return () => {
      document.removeEventListener('keydown', surTouche);
      mienne.detruire();
    };
  }, [derniers, marges]);

  const { retenus, montres } = usePeriode(), teintes = useTeintes(), lignee = vu?.lignee, fiche = vu?.fiche;
  const coloration = useColoration(lignee, lignee?.sens ?? null, retenus);
  // À montrer : la période choisie, et toujours le centre, la personne choisie et le lien demandé.
  const garder = (filtres: Filtrage) => {
    const toujours = new Set([lignee!.centre.ref, fiche!.ref, ...(lignes ?? []).flat()]);
    return (p: Personne & Pick<PersonneLiee, 'fin'>) => toujours.has(p.ref) || retenue(p, filtres);
  };

  // Un geste sur la frise ne fait que cacher : le dessin se refait au relâchement.
  const dessine = useRef<{ lignee?: Lignee; lignes?: string[][] | null }>({});
  useLayoutEffect(() => {
    if (!lignee) return;
    const nouvelle = dessine.current.lignee !== lignee, nouveau = lignes !== dessine.current.lignes;
    dessine.current = { lignee, lignes };
    setCiel(nouvelle ? scene.current!.ouvrir(lignee.centre, lignee.sens, garder(retenus)) : scene.current!.filtrer(garder(retenus), nouveau ? lignes?.flat() ?? null : null));
  }, [lignee, retenus, lignes]);
  const survolee = survol && survol.ciel === ciel ? survol.k : null;
  useLayoutEffect(() => {
    const montre = scene.current!.ciel;
    if (!montre || !coloration || !fiche) return;
    const k = montre.rang.get((lignes && (etape ?? autre)) || fiche.ref) ?? null, suivies_ = lignes && lignes.map((l) => l.map((r) => montre.rang.get(r)).filter((j) => j !== undefined)), rangs = suivies_?.flat() ?? null;
    const sous = survol?.ciel === montre ? survol.k : null;  // survolée : son lien au centre, comme si on l'avait choisie, le temps du survol
    const suite = sous !== null ? fil(montre, sous) : suivies_ ? suivies_.flatMap(enPas) : appuyee && k ? fil(montre, k) : [];
    const accent = suite.length ? new Set(suite.flat()) : sous === null && rangs ? new Set(rangs) : null;  // ceux du lien, sans leurs proches
    scene.current!.montrer({ coloration, choisie: sous ?? k, accent, suite, garde: garder(montres) });
    if (aViser.current && k !== null) scene.current!.viser(montre.personnes[k]);
    aViser.current = false;
  }, [ciel, vu, coloration, lignes, appuyee, survol, montres, etape]);
  useLayoutEffect(() => { scene.current!.repeindre(); }, [teintes]);

  // --- Autour du dessin ---
  useFicheDemandee(pliage);
  useTitre(vu && `${nomComplet(vu.fiche)}, ${vu.lignee.sens} — Généalogie`);
  const mot = (ciel?.sens ?? sens).slice(0, -1), combien = ciel ? ciel.personnes.filter((p) => !p.conjoint).length - 1 : 0, centre = lignee?.centre;
  const connus = centre && (lignee.sens === SENS[0] ? centre.parents?.some(Boolean) : centre.couples?.some((c) => c.enfants.length));
  const qui = survolee !== null ? ciel!.personnes[survolee] : null, parente = useParente(fiche ?? null, etat.centrale, null), defaut = connue(etat.centrale);
  const choixSens = (s: string, nom: string, picto: 'ascendants' | 'descendants') => <Pastille nom={nom} picto={picto} data-sens={s} active={(ciel?.sens ?? sens) === s} surAppui={() => aller({ sens: ecrireSens(s), autour: null })} />;
  return (
    <Cadre etat={etat} feuille={feuille} surFeuille={() => scene.current?.revoir()} legende={coloration?.legende ?? null} zoomer={(f) => scene.current!.zoomer(f)}
      cible={{ centree: true, nom: '', recentrer: () => {}, toutVoir: () => scene.current!.toutVoir() }} defaut={lien.places ? null : defaut} surDefaut={() => { lien.oublier(); aller({ personne: etat.centrale, autour: null, lien: null }); }}
      avant={Math.abs(degres) >= DROIT && (
        <Bouton className="rond" id="boussole" title="Redresser le dessin" aria-label="Redresser le dessin" onClick={() => scene.current!.redresser()}>
          <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true" style={{ transform: `rotate(${degres}deg)` }}><path d="M12 3l4 9H8z" fill="currentColor" /><path d="M8 12l4 9 4-9z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" /></svg>
        </Bouton>
      )}
      champ={<ChampPersonnes lien={lien} personne={fiche ?? null} defaut={defaut} surChoix={choisir} />}
      pastilles={!lien.places && <>{choixSens(SENS[0], 'Ascendants', 'ascendants')}{choixSens(SENS[1], 'Descendants', 'descendants')}</>}
      volet={lien.places ? (
        <VoletLien places={lien.places} liaison={fiche?.ref === ref && vu!.autre === autre ? liaison : null} chemins={chemins} rang={0} etape={etape} pliage={pliage} surRang={() => {}} surEtape={surEtape} couleurDe={(p) => (p.ref === centre?.ref ? 'var(--or)' : cssDe(coloration?.de(p) ?? INCONNUE))} />
      ) : fiche && (
        <VoletPersonne fiche={fiche} lien={parente} centrale={etat.centrale} pliage={pliage} surChoix={choisir} surValeur={() => setVersion(version + 1)}
          surCentrale={(centrale) => { modifierEtat({ centrale }); }} surBranches={(ancetre) => aller({ personne: ref, lien: ancetre, autour: centrePour(ref) })} />
      )}>
      <section id="ciel" aria-label="Constellation" ref={cadre}>
        <canvas id="dessin" role="img" aria-label="Une bulle par personne, reliée à ses proches. La recherche et la fiche donnent accès aux mêmes personnes." ref={canvas} />
        <p className="attente discret" role="status">Calcul du dessin…</p>
      </section>
      <p className="legende-plan">
        {qui ? <span id="qui"><b>{nomComplet(qui)}</b> <span className="discret">{vie(qui)}</span></span>
          : <span id="compte" className="discret">{combien && !lien.places ? `${pluriel(combien, mot)}, ${pluriel(ciel!.generations, 'génération')}` : ''}</span>}
      </p>
      <p id="vide" className="discret" role="status" hidden={!ciel || !!combien}>{centre && (connus ? `Aucun ${mot} de ${nomComplet(centre)} dans cette période` : `Aucun ${mot} connu pour ${nomComplet(centre)}`)}</p>
      <Bouton className="plein" id="autour" hidden={!ciel || !fiche || !!lien.places || fiche.ref === ciel.racine} onClick={() => aller({ autour: null })}><Picto nom="recadrer" /><span>{fiche && `Centrer sur ${prenom(fiche)}`}</span></Bouton>
    </Cadre>
  );
}
