// Écran Carte : déplacements attestés pendant la période choisie. Une personne choisie montre son parcours ; un lieu, les personnes concernées.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { TELEPHONE, changerAdresse } from '../noyau/adresse.ts';
import { envoyer, lire } from '../noyau/api.ts';
import { useDernier, useMedia, useParametre, useRetour } from '../noyau/crochets.ts';
import { nombre } from '../noyau/format.ts';
import { tenter } from '../noyau/message.ts';
import type { Fiche, Reglages } from '../noyau/modeles.ts';
import { basculerFait, faitsMontres } from '../donnees/anneaux.ts';
import { chargerFiche } from '../donnees/fiche.ts';
import type { Filtres as Filtrage } from '../donnees/filtres.ts';
import { SENS, faitRetenu } from '../donnees/filtres.ts';
import type { Etape, Groupe, Migrations, MigrationsRecues } from '../donnees/migrations.ts';
import { lireMigrations, lirePersonnes, parLieu } from '../donnees/migrations.ts';
import { Champ } from '../rendu/champs.tsx';
import { Bouton, Rond, Segments } from '../rendu/elements.tsx';
import { BoutonFiltrer, Filtres } from '../rendu/filtres.tsx';
import { AvecFrise } from '../rendu/frise.tsx';
import type { FaitDuLieu } from '../rendu/lieux.tsx';
import { listerGroupe, listerLieu, listerParcours, listerTrajets } from '../rendu/lieux.tsx';
import { Volet } from '../rendu/liste.tsx';
import { COULEURS } from '../rendu/migrations.ts';
import { Panneau, useParente } from '../rendu/panneau.tsx';
import { useFiltres } from '../rendu/periode.ts';
import type { Reglage } from '../rendu/reglettes.tsx';
import { Reglettes, useEtendues } from '../rendu/reglettes.tsx';
import { SceneCarte } from '../rendu/sceneCarte.ts';
import { useEcran } from './Ecran.tsx';

const INTERVALLE_LISTE = 250;    // ms : pendant un geste sur la frise, la liste ne suit pas chaque image
const REGLAGES: Reglage[] = [{ nom: 'Cercles des naissances et décès', cles: ['cercle_min', 'cercle_max'], bornes: [[3, 20], [10, 120]], pas: 1, defaut: [6, 38] },
  { nom: 'Réunir les lieux à moins de, en pixels', cles: ['regroupement'], bornes: [[5, 120]], pas: 1, defaut: [40] }];  // bornes : comme stockage/session.rs
const PERIMETRES = [['directe', 'Lignée directe'], ['famille', 'Toute la famille'], ['ascendants', 'Ascendants de la personne choisie'], ['descendants', 'Descendants de la personne choisie'], ['lignee', 'Ascendants et descendants de la personne choisie'], ['tous', 'Tout le monde']];

interface Lieu { nom: string; faits: FaitDuLieu[] }
interface LieuRecu { champs_personne: string[]; personnes: unknown[][]; commune: string; faits: [number, string, number | null, string][] }
interface Vu { donnees: Migrations; choix: string; personne: Fiche | null; etapes: Etape[] | null; lieu: Lieu | null; version: number }

function lireLieu(recu: LieuRecu): Lieu {
  const personnes = lirePersonnes(recu);
  return { nom: recu.commune, faits: recu.faits.map(([p, type, annee, signe]) => ({ personne: personnes[p], type, annee, signe })) };
}

// Pendant un geste, la dernière valeur prise en compte n'est remplacée qu'à intervalles ; hors d'un geste, aussitôt.
function useRalenti<T>(valeur: T, enGeste: boolean) {
  const prise = useRef({ valeur, heure: 0 });
  if (!enGeste || performance.now() - prise.current.heure >= INTERVALLE_LISTE) prise.current = { valeur, heure: performance.now() };
  return prise.current.valeur;
}

export default function Carte() {
  const { etat, modifierEtat, chercherPersonne } = useEcran((ref) => choisir(ref)), telephone = useMedia(TELEPHONE);
  const personne = useParametre('personne'), ref = useParametre('parcours') === 'non' ? null : personne, cle = useParametre('lieu'), perimetre = useParametre('perimetre') ?? (telephone ? 'directe' : 'famille');
  // sans choix : la lignée directe sur téléphone, toute la famille sur ordinateur ; une lignée garde sa personne de départ : en choisir une autre sur la carte ne la change pas
  const demandee = useParametre('autour'), autour = [...SENS, 'lignee'].includes(perimetre) ? demandee ?? personne ?? etat.centrale : null;
  useLayoutEffect(() => { if (autour !== demandee) changerAdresse({ autour }, true); }, [autour, demandee]);

  const [vu, setVu] = useState<Vu | null>(null), [version, setVersion] = useState(0), [groupe, setGroupe] = useState<Groupe | null>(null), numero = useRef(0), aCadrer = useRef(false);
  const choix = `perimetre=${perimetre}${autour ? `&autour=${encodeURIComponent(autour)}` : ''}`;
  useEffect(() => {
    let voulu = true;
    const mien = ++numero.current, relire = vu?.version !== version;
    void tenter(async () => {
      const [donnees, lue, etapes, lieu] = await Promise.all([!relire && vu?.choix === choix ? vu.donnees : lire<MigrationsRecues>(`/api/carte?${choix}`).then(lireMigrations), ref ? chargerFiche(ref) : null,
        ref ? lire<Etape[]>(`/api/parcours/${encodeURIComponent(ref)}`) : null, cle && !ref ? lire<LieuRecu>(`/api/carte/lieu?${choix}&cle=${encodeURIComponent(cle)}`).then(lireLieu) : null]);
      if (!voulu) return;  // un autre choix a été fait entre-temps
      aCadrer.current = !!etapes?.length && ref !== vu?.personne?.ref;
      setVu({ donnees, choix, personne: lue, etapes, lieu, version });
      cadre.current!.dataset.pret = String(mien);
    });
    return () => { voulu = false; };
  }, [choix, ref, cle, version]);

  // --- Dessin ---
  const cadre = useRef<HTMLElement>(null), fond = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), scene = useRef<SceneCarte>(null);
  const surGroupe = useDernier((touche: Groupe) => {
    if (touche.sites.length === 1) { ouvrirLieu(touche.sites[0].cle); return; }
    setGroupe(touche);
    changerAdresse({ parcours: 'non', lieu: null, fiche: null });
  });
  useLayoutEffect(() => {
    const mienne = scene.current = new SceneCarte(cadre.current!, fond.current!, canvas.current!, (g) => surGroupe.current(g));
    return () => mienne.detruire();
  }, [surGroupe]);

  const enPoints = useParametre('mode') === 'points', faits = useParametre('faits'), { montres, enGeste } = useFiltres(), etendues = useEtendues(REGLAGES);
  const donnees = vu?.donnees, etapes = groupe ? null : vu?.etapes ?? null, lieu = groupe ? null : vu?.lieu ?? null;
  useLayoutEffect(() => {
    if (!donnees) return;
    const [rayons, [ecart]] = JSON.parse(etendues) as number[][];
    scene.current!.montrer({ donnees, filtres: montres, ecart, points: enPoints ? { montres: faitsMontres(faits), rayons } : null, parcours: etapes });
  }, [donnees, montres, etendues, enPoints, faits, etapes]);
  const toutVoir = () => { if (donnees) scene.current!.cadrer(donnees.comptes.map((c) => donnees.sites[c.site])); }, premier = useRef(true);
  useLayoutEffect(() => {
    if (!vu) return;
    if (aCadrer.current) scene.current!.cadrer(vu.etapes!, 0);
    else if (premier.current) toutVoir();
    premier.current = aCadrer.current = false;
  }, [vu]);
  const regroupement = JSON.parse(etendues)[1][0];
  useEffect(() => setGroupe(null), [regroupement]);
  useRetour(() => setGroupe(null));

  // --- Choix ---
  const aller = (changements: Parameters<typeof changerAdresse>[0]) => { setGroupe(null); changerAdresse(changements); };
  const choisir = (choisie: string) => aller({ personne: choisie, parcours: null, lieu: null });
  const ouvrirLieu = (l: string) => aller({ lieu: l, parcours: 'non', fiche: null });

  const filtresListe = useRalenti(montres, enGeste);
  const contenu = useMemo(() => donnees && lister(filtresListe), [donnees, vu, groupe, filtresListe, enPoints, faits]);
  function lister(f: Filtrage) {
    const types = enPoints ? faitsMontres(faits) : null;
    if (etapes) return listerParcours(vu!.personne!, etapes, () => changerAdresse({ fiche: 1 }));
    if (lieu) return listerLieu(lieu.nom, lieu.faits.filter((x) => (!types || types.includes(x.type)) && (x.annee === null || faitRetenu(x.personne.branche, x.annee, f))), choisir);
    if (groupe) return listerGroupe(groupe, parLieu(donnees!, f, types), ouvrirLieu);
    return listerTrajets(donnees!.trajets.filter((t) => faitRetenu(t.personne.branche, t.annee, f)), donnees!.sites, choisir);
  }

  const fiche = ref && !groupe ? vu?.personne ?? null : null, lien = useParente(fiche, etat.centrale, useParametre('lien')), { distance_min } = etat.reglages;
  const regler = (distance: string) => tenter(async () => {
    modifierEtat({ reglages: await envoyer<Reglages>('PATCH', '/api/reglages', { distance_min: Number(distance) }) });
    setGroupe(null);
    setVersion(version + 1);
  });
  const { sans_lieu, a_verifier, sans_date } = donnees?.absents ?? { sans_lieu: 0, a_verifier: 0, sans_date: 0 };
  return (
    <>
      <Filtres cles={['branche']} etat={etat}>La période porte sur l’année des événements.</Filtres>
      <main id="ecran">
        <AvecFrise annees={etat.annees} aria-label="Période">{(frise) => (
          <>
            <div id="colonne">
              <section id="carte" aria-label="Carte des migrations" ref={cadre}>
                <div id="fond" ref={fond} />
                <canvas id="migrations" role="img" aria-label="Déplacements de la période choisie. La liste donne les mêmes informations." ref={canvas} />
                <div className="surimpression">
                  <div><Bouton id="non-localises" className="lien" popoverTarget="absents">{donnees && `${nombre(sans_lieu + a_verifier)} événements non localisés`}</Bouton></div>
                  <div hidden={!enPoints}><div className="place-legende"><FaitsMontres montres={faitsMontres(faits)} /></div></div>
                </div>
                <div className="commandes">
                  <Rond picto="recadrer" titre="Tout voir" id="tout-voir" onClick={toutVoir} />
                  <BoutonFiltrer cles={['branche']} />
                  <Rond picto="reglages" titre="Personnes, cercles et distances" popoverTarget="affichage" />
                </div>
              </section>
              <section className="carte reglages" aria-label="Réglages de la carte">
                <Segments nom="Affichage" cle="mode" choix={[['trajets', 'Dépl.', 'Déplacements'], ['points', 'Naiss., décès', 'Naissances, décès']]} actif={enPoints ? 'points' : 'trajets'}
                  surChoix={(mode) => changerAdresse({ mode: mode === 'points' ? mode : null })} />
                {frise}
              </section>
              <div id="affichage" className="boite de-cote" popover="auto">
                <fieldset><legend>Personnes</legend>
                  {PERIMETRES.map(([valeur, texte]) => (
                    <label key={valeur}><input type="radio" name="perimetre" value={valeur} checked={valeur === perimetre} onChange={() => aller({ perimetre: valeur, autour: null })} /> {texte}</label>
                  ))}
                </fieldset>
                <label>Déplacements d’au moins <Champ type="number" id="distance" min={1} max={500} valeur={String(distance_min)} surValeur={regler} /> km</label>
                <Reglettes reglages={REGLAGES} />
              </div>
              <div id="absents" className="boite" popover="auto"><h2>Événements non localisés</h2>
                <p id="detail-absents">{`${nombre(sans_lieu)} sans lieu dans les fichiers, ${nombre(a_verifier)} dont le lieu est à vérifier. ${nombre(sans_date)} autres ont un lieu mais pas de date.`}</p>
                <p><Link to="/lieux">Vérifier les lieux</Link></p></div>
            </div>
            <Volet nom="Déplacements" ouvert={!!(etapes || lieu || groupe)} titre={contenu?.titre ?? ''} sousTitre={contenu?.sousTitre ?? ''} cle={null} surFermer={() => aller({ parcours: 'non', lieu: null })}>{contenu?.lignes}</Volet>
            <Panneau fiche={fiche} arrivee={fiche?.ref === ref} lien={lien} centrale={etat.centrale} chercherPersonne={chercherPersonne} surChoix={choisir} surValeur={() => setVersion(version + 1)}
              surCentrale={(centrale) => { modifierEtat({ centrale }); setVersion(version + 1); }} vers={['/', 'arbre', 'Voir dans l’arbre']} />
          </>
        )}</AvecFrise>
      </main>
    </>
  );
}

// Naissances et décès : la légende choisit ce que l'on voit. Les déplacements n'en ont pas besoin.
const FaitsMontres = ({ montres }: { montres: string[] }) => (
  <div className="faits" role="group" aria-label="Événements montrés">
    {[['naissance', 'Naissances'], ['deces', 'Décès']].map(([fait, nom]) => (
      <Bouton key={fait} aria-pressed={montres.includes(fait)} data-fait={fait} onClick={() => changerAdresse({ faits: basculerFait(montres, fait) })}><span className="puce" style={{ background: `var(--${COULEURS[fait]})` }} />{nom}</Bouton>
    ))}
  </div>
);
