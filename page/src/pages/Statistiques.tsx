// Écran Statistiques : les ascendants ou les descendants d'une personne, une carte par thème. Tout nombre ouvre la liste de ce qu'il compte, puis la fiche d'une personne.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { changerAdresse } from '../noyau/adresse.ts';
import { lire } from '../noyau/api.ts';
import { useParametre, useTitre } from '../noyau/crochets.ts';
import { nomComplet, pluriel, prenom } from '../noyau/format.ts';
import { signaler, tenter } from '../noyau/message.ts';
import type { Fiche, Personne } from '../noyau/modeles.ts';
import { chargerFiche } from '../donnees/fiche.ts';
import { ecrireSens, lireSens } from '../donnees/filtres.ts';
import type { Criteres, MesureRecue } from '../donnees/statistiques.ts';
import { CARTES, ecrireListe, lireListe } from '../donnees/statistiques.ts';
import type { ReponseCarte } from '../rendu/cartes.tsx';
import { Carte, mesuresDe } from '../rendu/cartes.tsx';
import type { Filtrage, ListeRecue } from '../rendu/decompte.tsx';
import { Decompte, chargerListe } from '../rendu/decompte.tsx';
import { Bouton, Segments } from '../rendu/elements.tsx';
import { BoutonFiltrer, Filtres } from '../rendu/filtres.tsx';
import { AvecFrise } from '../rendu/frise.tsx';
import { Panneau, useParente } from '../rendu/panneau.tsx';
import { useEcran } from './Ecran.tsx';

interface Recue { focus: Personne; personnes: number; mesures: Record<string, MesureRecue> }
interface Comptee { focus: Personne; personnes: number; sens: string }

// Une carte après l'autre, de haut en bas : les premières n'attendent pas les dernières.
function useCartes(filtres: Filtrage, tousPrenoms: boolean, version: number) {
  const [reponses, setReponses] = useState<(ReponseCarte | null)[]>(() => CARTES.map(() => null)), [comptee, setComptee] = useState<Comptee | null>(null);
  const cle = JSON.stringify([filtres, tousPrenoms, version]), [avancee, setAvancee] = useState({ cle: '', recues: 0 }), recues = avancee.cle === cle ? avancee.recues : 0;
  useEffect(() => {
    const demande = new AbortController(), { signal } = demande;
    const remplir = async () => {
      try {
        for (const [k, carte] of CARTES.entries()) {
          const parametres = new URLSearchParams([...Object.entries(filtres), ...mesuresDe(carte, tousPrenoms).map((m) => ['mesure', m])]);
          const { focus, personnes, mesures } = await lire<Recue>(`/api/statistiques?${parametres}`, signal);
          if (signal.aborted) return;
          setComptee({ focus, personnes, sens: filtres.sens });
          setReponses((avant) => avant.with(k, { mesures, sens: filtres.sens, tousPrenoms }));
          setAvancee({ cle, recues: k + 1 });
        }
      } catch (erreur) {
        if ((erreur as Error).name !== 'AbortError') signaler((erreur as Error).message, true);  // sinon, un filtre plus récent a remplacé cette demande
      }
    };
    void remplir();
    return () => demande.abort();
  }, [cle]);
  return { reponses, comptee, recues, pret: recues === CARTES.length ? cle : undefined };
}

export default function Statistiques() {
  const { etat, modifierEtat, chercherPersonne } = useEcran({ surPersonne: (ref) => centrer(ref) }), [version, setVersion] = useState(0);
  const personne = useParametre('personne'), autour = useParametre('autour') ?? personne ?? etat.centrale, sens = lireSens(useParametre('sens')), tousPrenoms = useParametre('prenoms') === 'tous';
  const de = useParametre('de'), a = useParametre('a'), sexe = useParametre('sexe');  // pas d'aperçu : chaque période demande ses nombres au serveur
  const filtres = useMemo(() => ({ focus: autour, sens, ...Object.fromEntries(Object.entries({ de, a, sexe }).filter(([, v]) => v !== null && v !== 'tout')) }) as Filtrage, [autour, sens, de, a, sexe]);
  const { reponses, comptee, recues, pret } = useCartes(filtres, tousPrenoms, version);
  const adresseCarte = `/carte?${new URLSearchParams({ personne: autour, autour, parcours: 'non', de: de ?? 'tout', a: a ?? 'tout', mode: 'points', perimetre: sens })}`;  // la carte n'a pas le filtre du sexe

  // --- Liste et fiche ---
  const demandee = useParametre('liste'), avecFiche = useParametre('fiche') !== null, [liste, setListe] = useState<ListeRecue | null>(null), [fiche, setFiche] = useState<Fiche | null>(null);
  const ouvrir = useCallback((criteres: Criteres) => changerAdresse({ liste: ecrireListe(criteres), fiche: null }), []);
  const surOption = useCallback((tous: boolean) => changerAdresse({ prenoms: tous ? 'tous' : null }), []);
  const surPersonne = (ref: string) => changerAdresse({ personne: ref, autour: ref === autour ? null : autour, fiche: 1 });
  const centrer = (ref: string) => changerAdresse({ personne: ref, autour: null, fiche: null, liste: null });
  useEffect(() => {
    const criteres = lireListe(demandee);
    if (!criteres) { setListe(null); return; }
    let voulue = true;
    void tenter(async () => { const recue = await chargerListe(criteres, filtres); if (voulue) setListe(recue); });
    return () => { voulue = false; };
  }, [demandee, filtres, version]);
  const aMontrer = avecFiche ? personne : null;
  useEffect(() => {
    if (!aMontrer) return;
    let voulue = true;
    void tenter(async () => { const lue = await chargerFiche(aMontrer); if (voulue) setFiche(lue); });
    return () => { voulue = false; };
  }, [aMontrer, version]);
  const montree = aMontrer ? fiche : null, lien = useParente(montree, etat.centrale);
  const relire = () => setVersion((n) => n + 1);

  useTitre(comptee && `${nomComplet(comptee.focus)}, ${comptee.sens} — Statistiques`);
  return (
    <>
      <Filtres cle="sexe" etat={etat}>Personnes ayant vécu pendant cette période.</Filtres>
      <main id="ecran">
        <AvecFrise annees={etat.annees} en="section" className="carte" aria-label="Période vécue">{(frise) => (
          <>
            <div id="colonne">
              <section id="selection" className="carte" aria-label="Personnes comptées">
                <div><h2 id="qui">{comptee && nomComplet(comptee.focus)}</h2>
                  <p className="discret" id="resume" role="status">{comptee && `${pluriel(comptee.personnes, comptee.sens.slice(0, -1))}. Choisir une ligne, un point ou un nombre pour voir la liste.`}</p></div>
                <Segments nom="Lignée" cle="sens" choix={[['ascendants', 'Ascendants'], ['descendants', 'Descendants']]} actif={sens} surChoix={(s) => changerAdresse({ sens: ecrireSens(s), liste: null })} />
                <BoutonFiltrer cle="sexe" />
              </section>
              <div id="cartes" data-pret={pret}>
                {CARTES.map((c, k) => <Carte key={c.titre} carte={c} reponse={reponses[k]} attente={k >= recues} adresseCarte={c.surCarte ? adresseCarte : ''} ouvrir={ouvrir} surOption={surOption} />)}
              </div>
              {frise}
            </div>
            <Decompte liste={demandee ? liste : null} ouvrir={ouvrir} surPersonne={surPersonne} surFermer={() => changerAdresse({ liste: null })} />
            <Panneau fiche={montree} arrivee={montree?.ref === personne} lien={lien} centrale={etat.centrale} chercherPersonne={chercherPersonne} surChoix={surPersonne} surValeur={relire}
              surCentrale={(centrale) => { modifierEtat({ centrale }); relire(); }} vers={['/', 'arbre', 'Voir dans l’arbre']}>
              <Bouton className="contour" id="centrer" hidden={!montree || montree.ref === autour} onClick={() => centrer(montree!.ref)}>{montree && `Statistiques de ${prenom(montree)}`}</Bouton>
            </Panneau>
          </>
        )}</AvecFrise>
      </main>
    </>
  );
}
