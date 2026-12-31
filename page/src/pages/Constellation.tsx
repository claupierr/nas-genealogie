// Écran Constellation : les ascendants ou les descendants d'une personne, en graphe libre. Elle est au centre ; choisir une bulle ne change pas le dessin.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { changerAdresse } from '../noyau/adresse.ts';
import { useDernier, useParametre, useTitre } from '../noyau/crochets.ts';
import { nomComplet, pluriel, prenom, vie } from '../noyau/format.ts';
import { signaler, tenter } from '../noyau/message.ts';
import type { Fiche, Personne, PersonneLiee } from '../noyau/modeles.ts';
import { Picto } from '../noyau/pictos.tsx';
import { retenir, session } from '../noyau/session.ts';
import type { Ciel } from '../donnees/ciel.ts';
import { enPas, famille, fil, lireCiel } from '../donnees/ciel.ts';
import { VARIABLES, colorer } from '../donnees/coloration.ts';
import { chargerFiche } from '../donnees/fiche.ts';
import type { Filtres as Filtrage } from '../donnees/filtres.ts';
import { SENS, ecrireSens, lireSens, retenue } from '../donnees/filtres.ts';
import { charger } from '../donnees/sablier.ts';
import { Bouton, Rond, Segments } from '../rendu/elements.tsx';
import { BoutonFiltrer, Filtres } from '../rendu/filtres.tsx';
import { AvecFrise } from '../rendu/frise.tsx';
import { ChoixCouleur, useTeintes, useVariable } from '../rendu/legende.tsx';
import { Panneau, useParente } from '../rendu/panneau.tsx';
import { useFiltres } from '../rendu/periode.ts';
import type { Reglage } from '../rendu/reglettes.tsx';
import { Reglettes, remettre, useEtendues } from '../rendu/reglettes.tsx';
import type { Tailles } from '../rendu/sceneCiel.ts';
import { SceneCiel } from '../rendu/sceneCiel.ts';
import { useEcran } from './Ecran.tsx';

const DROIT = 1;  // à un degré près, le dessin est droit
const TAILLES: Reglage[] = [{ nom: 'Bulles', cles: ['bulle_min', 'bulle_max'], bornes: [[2, 60], [8, 240]], pas: 1, defaut: [8, 80] },
  { nom: 'Traits', cles: ['trait_min', 'trait_max'], bornes: [[0.5, 10], [1, 25]], pas: 0.5, defaut: [1, 12] }];  // comme stockage/session.rs
const lireTailles = (etendues: string): Tailles => { const [bulle, trait] = JSON.parse(etendues); return { bulle, trait }; };

interface Lignee { centre: PersonneLiee; sens: string }                    // celle que l'on dessine ; un nouvel objet : un nouveau dessin
interface Vu { lignee: Lignee; fiche: Fiche; version: number }
interface Survol { ciel: Ciel; k: number }

export default function Constellation() {
  const { etat, modifierEtat, chercherPersonne } = useEcran({ surPersonne: (ref) => choisir(ref) });
  const personne = useParametre('personne'), ref = personne ?? etat.centrale, autour = useParametre('autour') ?? ref, sens = lireSens(useParametre('sens'));
  const avecFiche = useParametre('fiche') !== null, lienDemande = useParametre('lien');

  // --- Personne et lignée ---
  const cadre = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), scene = useRef<SceneCiel>(null);
  const [vu, setVu] = useState<Vu | null>(null), [ciel, setCiel] = useState<Ciel | null>(null), [version, setVersion] = useState(0);
  const [visee, setVisee] = useState(0);              // compte les choix : chacun ramène la personne au milieu, pas Précédent, qui ne vise que si elle change
  const [appuyee, setAppuyee] = useState(false);      // son lien jusqu'au centre se voit
  const [survol, setSurvol] = useState<Survol | null>(null);
  const viseeFaite = useRef(0), aViser = useRef(false);
  useEffect(() => {
    let voulue = true;
    const relire = vu?.version !== version, actuel = scene.current!.ciel;
    const connu = !relire && !!vu && vu.lignee.centre.ref === autour && vu.lignee.sens === sens && !!actuel?.rang.has(ref);
    const viser = visee !== viseeFaite.current || ref !== vu?.fiche.ref;
    cadre.current!.classList.toggle('calcul', !connu);
    void tenter(async () => {
      let [fiche, centre] = await Promise.all([!relire && ref === vu?.fiche.ref ? vu.fiche : chargerFiche(ref), connu ? null : charger(autour)]);
      if (centre && ref !== autour && !lireCiel(centre, sens).rang.has(ref)) centre = await charger(ref);  // adresse écrite à la main, ou base qui a changé
      if (!voulue) return;  // un autre choix a été fait entre-temps
      viseeFaite.current = visee;
      aViser.current = connu && viser;
      if (centre) setAppuyee(fiche.ref !== centre.ref);
      setVu({ lignee: centre ? { centre, sens } : vu!.lignee, fiche, version });
    }).then(() => { if (voulue) cadre.current?.classList.remove('calcul'); });
    return () => { voulue = false; };
  }, [ref, autour, sens, version, visee]);

  const aller = (changements: Parameters<typeof changerAdresse>[0]) => { changerAdresse(changements); setVisee((n) => n + 1); };
  // Une bulle garde le dessin en cours ; une personne qui n'y est pas en devient le centre.
  const choisir = (choisie: string) => {
    const montre = scene.current!.ciel;
    aller({ personne: choisie, autour: montre?.rang.has(choisie) && choisie !== montre.racine ? montre.racine : null });
  };
  // Lien de la personne choisie à l'un de ses ancêtres : dans ce dessin s'ils y sont tous deux, sinon dans celui de ses ascendants.
  const voirBranches = (ancetre: string) => {
    const montre = scene.current!.ciel, tient = montre?.sens === SENS[0] && [ref, ancetre].every((r) => montre.rang.has(r));
    aller({ lien: ancetre, ...(tient ? {} : { autour: null, sens: null }) });
  };
  // Plus rien en évidence : ni proches, ni lien demandé (Précédent le rétablit).
  const lacher = () => {
    setAppuyee(false);
    changerAdresse({ lien: null });
  };

  // --- Dessin ---
  const derniers = useDernier({ choisir, lacher }), [degres, setDegres] = useState(0);
  const etendues = useEtendues(TAILLES), tailles = useMemo(() => lireTailles(etendues), [etendues]);
  useLayoutEffect(() => {
    const angle = Number(session.rotation ?? 0), mienne: SceneCiel = scene.current = new SceneCiel(cadre.current!, canvas.current!, tailles, angle, {
      surAngle: (d) => { setDegres(d); retenir({ rotation: d || null }); },
      surSurvol: (k) => setSurvol(k === null ? null : { ciel: mienne.ciel!, k }),
      surAppui: (k) => {
        setAppuyee(k !== null);
        if (k === null) derniers.current.lacher(); else derniers.current.choisir(mienne.ciel!.personnes[k].ref);
      },
    });
    setDegres(angle);
    const surTouche = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector(':popover-open, #recherche:not([hidden])')) derniers.current.lacher(); };
    document.addEventListener('keydown', surTouche, true);  // avant que la recherche se ferme : la même touche ne fait qu'une chose
    return () => {
      document.removeEventListener('keydown', surTouche, true);
      mienne.detruire();
    };
  }, [derniers]);

  const lien = useParente(vu?.fiche ?? null, etat.centrale), parente = lienDemande && lien?.demande ? lien.parente : null, chemin = parente?.chemin ?? null;  // les personnes du plus court, dans l'ordre
  const lignes = useMemo(() => parente && [parente.chemin.map((p) => p.ref), ...parente.branches.map((b) => b.chemin)], [parente]);  // lui, et toutes les branches
  const { retenus, montres } = useFiltres(), variable = useVariable(), teintes = useTeintes(), lignee = vu?.lignee, fiche = vu?.fiche;
  const coloration = useMemo(() => lignee && colorer(variable, { centre: lignee.centre }, lignee.sens), [lignee, variable]);
  // À montrer : la période et la branche choisies, et toujours le centre, la personne choisie et le lien demandé.
  const garder = (filtres: Filtrage) => {
    const toujours = new Set([lignee!.centre.ref, fiche!.ref, ...(lignes ?? []).flat()]);
    return (p: Personne & Pick<PersonneLiee, 'fin'>) => toujours.has(p.ref) || retenue(p, filtres);
  };

  // Un geste sur la frise ne fait que cacher : le dessin se refait au relâchement.
  const dessine = useRef<{ lignee?: Lignee; chemin?: Personne[] | null }>({});
  useLayoutEffect(() => {
    if (!lignee) return;
    const nouvelle = dessine.current.lignee !== lignee, nouveau = chemin !== dessine.current.chemin;
    dessine.current = { lignee, chemin };
    const suivant = nouvelle ? scene.current!.ouvrir(lignee.centre, lignee.sens, garder(retenus)) : scene.current!.filtrer(garder(retenus), nouveau && !!chemin);
    setCiel(suivant);
    const dehors = nouveau && chemin ? chemin.filter((p) => !suivant.rang.has(p.ref)).length : 0;
    if (dehors) signaler(`${pluriel(dehors, 'personne')} du chemin ${dehors > 1 ? 'ne figurent' : 'ne figure'} pas dans ce dessin.`);
  }, [lignee, retenus, chemin]);
  const survolee = survol && survol.ciel === ciel ? survol.k : null;
  useLayoutEffect(() => {
    const montre = scene.current!.ciel;
    if (!montre || !coloration || !fiche) return;
    const k = montre.rang.get(fiche.ref) ?? null, suivies = lignes && lignes.map((l) => l.map((r) => montre.rang.get(r)).filter((j) => j !== undefined)), rangs = suivies?.flat() ?? null;
    const sous = survol?.ciel === montre ? survol.k : null;  // survolée : son lien au centre et ses proches, comme si on l'avait choisie, le temps du survol
    const suite = sous !== null ? fil(montre, sous) : suivies ? suivies.flatMap(enPas) : appuyee && k ? fil(montre, k) : [];
    const pres = sous ?? (rangs || !suite.length ? null : k);  // celle dont on montre les proches
    const accent = pres === null ? rangs && new Set(rangs) : new Set([...famille(montre, pres), ...suite.flat()]);
    scene.current!.montrer({ coloration, choisie: sous ?? k, accent, suite, garde: garder(montres) });
    const p = sous === null ? null : montre.personnes[sous] as unknown as PersonneLiee;  // la coloration ne lit que ses champs propres (rendu/ciel.ts)
    scene.current!.annoncer(p && { k: sous!, titre: nomComplet(p), lignes: [`${VARIABLES.find(([v]) => v === variable)?.[1]} : ${coloration.dire(p)}`] });
    if (aViser.current && k !== null) scene.current!.viser(montre.personnes[k]);
    aViser.current = false;
  }, [ciel, vu, coloration, chemin, appuyee, survol, montres]);
  useLayoutEffect(() => { scene.current!.repeindre(); }, [teintes]);
  useLayoutEffect(() => { scene.current!.redimensionner(tailles); }, [tailles]);

  // --- Autour du dessin ---
  useTitre(vu && `${nomComplet(vu.fiche)}, ${vu.lignee.sens} — Généalogie`);
  const mot = (ciel?.sens ?? sens).slice(0, -1), combien = ciel ? ciel.personnes.filter((p) => !p.conjoint).length - 1 : 0, centre = lignee?.centre;
  const connus = centre && (lignee.sens === SENS[0] ? centre.parents?.some(Boolean) : centre.couples?.some((c) => c.enfants.length));
  const qui: Personne | undefined = survolee !== null ? ciel!.personnes[survolee] : fiche;
  return (
    <>
      <Filtres cle="branche" etat={etat}>Seules restent les personnes de cette branche et de la période, et la personne centrale. Un pointillé passe par-dessus les générations écartées.</Filtres>
      <section id="affichage" className="boite de-cote" popover="auto" aria-label="Tailles">
        <h2>Tailles</h2>
        <Reglettes reglages={TAILLES} />
        <p className="discret">Plus une personne compte d’ascendants (ou de descendants) dessinés, plus sa bulle et son trait sont grands.</p>
        <Bouton className="contour" id="tailles-initiales" onClick={() => remettre(TAILLES)}>Tailles d’origine</Bouton>
      </section>
      <main id="ecran">
        <AvecFrise annees={etat.annees} aria-label="Période vécue">{(frise) => (
          <>
            <div id="colonne">
              <section id="ciel-carte" className="carte" aria-label="Constellation">
                <div className="entete-ciel">
                  <div className="place-legende"><ChoixCouleur legende={coloration?.legende ?? null} /></div>
                  <span id="compte" className="discret">{combien ? `${pluriel(combien, mot)}, ${pluriel(ciel!.generations, 'génération')}` : ''}</span>
                  <Bouton id="qui" className="lien" title="Ouvrir ou fermer la fiche" onClick={() => aller({ fiche: avecFiche ? null : 1 })}><b>{qui && nomComplet(qui)}</b> <span className="discret">{qui && vie(qui)}</span></Bouton>
                </div>
                <div id="ciel" ref={cadre}>
                  <canvas id="dessin" role="img" aria-label="Une bulle par personne, reliée à ses proches. La recherche et la fiche donnent accès aux mêmes personnes." ref={canvas} />
                  <p className="attente discret" role="status">Calcul du dessin…</p>
                  <Bouton className="rond" id="boussole" title="Redresser le dessin" aria-label="Redresser le dessin" hidden={Math.abs(degres) < DROIT} onClick={() => scene.current!.redresser()}>
                    <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true" style={{ transform: `rotate(${degres}deg)` }}><path d="M12 3l4 9H8z" fill="currentColor" /><path d="M8 12l4 9 4-9z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" /></svg>
                  </Bouton>
                </div>
                <p id="vide" className="discret" role="status" hidden={!ciel || !!combien}>{centre && (connus ? `Aucun ${mot} de ${nomComplet(centre)} dans cette période` : `Aucun ${mot} connu pour ${nomComplet(centre)}`)}</p>
                <Bouton className="plein" id="autour" hidden={!ciel || !fiche || fiche.ref === ciel.racine} onClick={() => aller({ autour: null })}><Picto nom="recadrer" /><span>{fiche && `Centrer sur ${prenom(fiche)}`}</span></Bouton>
              </section>
              <section className="carte reglages" inert={!ciel} aria-label="Réglages de la constellation">
                {/* Le sélecteur s'applique à la personne choisie : elle devient le centre. */}
                <Segments nom="Personnes dessinées" cle="sens" choix={[['ascendants', 'Ascendants'], ['descendants', 'Descendants']]} actif={ciel?.sens ?? ''} surChoix={(s) => aller({ sens: ecrireSens(s), autour: null })} />
                {frise}
                <BoutonFiltrer cle="branche" />
                <Rond picto="reglages" titre="Tailles des bulles et des traits" popoverTarget="affichage" />
                <Rond picto="recadrer" titre="Tout voir" id="tout-voir" onClick={() => scene.current!.toutVoir()} />
                <Rond picto="accueil" titre="Revenir à la personne centrale" id="accueil" onClick={() => aller({ personne: etat.centrale, autour: null })} />
              </section>
            </div>
            <Panneau fiche={fiche ?? null} arrivee={fiche?.ref === ref} lien={lien} centrale={etat.centrale} chercherPersonne={chercherPersonne} surChoix={choisir} surValeur={() => setVersion(version + 1)}
              surCentrale={(centrale) => { modifierEtat({ centrale }); setVisee(visee + 1); }} vers={['/', 'arbre', 'Voir dans l’arbre']} surBranches={voirBranches} />
          </>
        )}</AvecFrise>
      </main>
    </>
  );
}
