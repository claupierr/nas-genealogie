// Frise de la période, toujours visible : une ligne en bas de l'écran (année de début, piste à deux poignées, année de fin), ou, au téléphone tenu
// droit, une colonne à gauche où les années s'écrivent dans les poignées, la plus ancienne en haut. Rien au-dessus. Le bouton règle ce que couvre la barre.
import type { ComponentProps, CSSProperties, ReactNode } from 'react';
import { useEffect, useLayoutEffect, useRef } from 'react';
import { TELEPHONE_DROIT, apercevoir, changerAdresse, lireRetenue } from '../noyau/adresse.ts';
import { useDernier, useMedia, useParametre, useSession } from '../noyau/crochets.ts';
import type { Etat } from '../noyau/modeles.ts';
import { retenir, session } from '../noyau/session.ts';
import type { Periode } from '../donnees/filtres.ts';
import { ecrireAnnee, ecrirePeriode, lireEntier } from '../donnees/filtres.ts';
import type { Echelle, Partie } from '../donnees/periode.ts';
import { choixBarre, deplacer, ecrire, etendue, libelle, lireEchelle, part, premiereRonde, restreindre, viser } from '../donnees/periode.ts';
import { suivrePiste } from '../gestes/frise.ts';
import { Champ, Choix } from './champs.tsx';
import { Rond } from './elements.tsx';

const MARGE = 14;                            // pixels de la plage qui reviennent encore aux poignées
const SANS_DATES = { premiere: 1500, debut: 1500 };

type EtendueConnue = Etat['annees'];
const anneesDe = (annees: EtendueConnue) => {
  const { premiere, debut } = annees ?? SANS_DATES, derniere = new Date().getFullYear();
  return { premiere, ancienne: premiereRonde(debut, derniere), derniere };
};
const lireBarre = (): Periode => ({ de: lireEntier(session.barre_de), a: lireEntier(session.barre_a) });

// Période de l'adresse, ramenée dans la barre : elle y est écrite telle qu'elle s'applique.
export function ramenerPeriode(annees: EtendueConnue) {
  const adresse = lireRetenue(), periode = { de: lireEntier(adresse.get('de')), a: lireEntier(adresse.get('a')) };
  changerAdresse(ecrirePeriode(restreindre(periode, lireEchelle(lireBarre(), anneesDe(annees)))), true);
}

// Enfants de #ecran, avec la frise à sa place : en colonne, elle quitte sa ligne (`frise` donné à children) pour prendre toute la hauteur de l'écran.
export function AvecFrise({ children, ...reste }: ComponentProps<typeof Frise> & { children: (frise: ReactNode) => ReactNode }) {
  const enColonne = useMedia(TELEPHONE_DROIT), frise = <Frise {...reste} />;
  return <>{enColonne && frise}{children(enColonne ? null : frise)}</>;
}

// en : sa balise et son intitulé, selon l'écran ; repere : une année à situer sur la piste, d'un trait
export interface Repere { annee: number; titre: string }
export function Frise({ annees: connues, en: Balise = 'div', repere, ...reste }: { annees: EtendueConnue; en?: 'div' | 'section'; repere?: Repere | null; className?: string; 'aria-label': string }) {
  const barre = { de: lireEntier(useSession('barre_de')), a: lireEntier(useSession('barre_a')) }, annees = anneesDe(connues), echelle = lireEchelle(barre, annees);
  const enColonne = useMedia(TELEPHONE_DROIT), periode = { de: lireEntier(useParametre('de', true)), a: lireEntier(useParametre('a', true)) };
  const [debut, fin] = etendue(periode, echelle), menus = choixBarre(barre, annees);
  const retenue = [useParametre('de'), useParametre('a')].join();
  useLayoutEffect(() => ramenerPeriode(connues), [connues, retenue]);  // Précédent a pu en rétablir une qui n'y tient plus
  const finir = (p: Periode, e: Echelle = echelle) => changerAdresse(ecrirePeriode(restreindre(p, e)));
  const piste = usePiste(periode, echelle, enColonne, finir);

  const menu = (partie: 'de' | 'a', titre: string) => (
    <Choix aria-label={titre} data-barre={partie} valeur={String(barre[partie] ?? '')} choix={menus[partie].map(([annee, texte]) => [String(annee ?? ''), texte])}
      surValeur={(v) => {
        const nouvelle = { ...barre, [partie]: v === '' ? null : Number(v) };
        retenir({ barre_de: ecrireAnnee(nouvelle.de), barre_a: ecrireAnnee(nouvelle.a) });
        finir(periode, lireEchelle(nouvelle, annees));
      }} />
  );
  const champ = (partie: 'de' | 'a', titre: string, invite: number) => (
    <Champ type="number" id={`filtre-${partie}`} min={0} max={2100} placeholder={String(invite)} title={titre} aria-label={titre} valeur={String(periode[partie] ?? '')}
      surValeur={(v) => finir(ecrire(partie, v === '' ? null : Math.round(Number(v)), periode, echelle))} />
  );
  const poignee = (partie: Partie, titre: string, annee: number, plus: object = {}) => (
    <span className={partie} tabIndex={0} role="slider" aria-label={titre} data-partie={partie} aria-valuemin={echelle.min} aria-valuemax={echelle.max} aria-valuenow={annee} {...plus} />
  );
  const classes = [reste.className, enColonne && 'verticale', (periode.de !== null || periode.a !== null) && 'active'].filter(Boolean).join(' ');
  const situe = repere && repere.annee >= echelle.min && repere.annee <= echelle.max;  // au-delà, il serait faux de le poser au bout
  return (
    <Balise role={Balise === 'div' ? 'group' : undefined} {...reste} id="frise" className={classes}>
      <Rond picto="bornes" titre="Début et fin de la barre" id="regler-frise" popoverTarget="bornes" />
      <div className="boite" id="bornes" popover="auto" aria-label="Étendue de la barre">Barre de {menu('de', 'Début de la barre')} à {menu('a', 'Fin de la barre')}</div>
      {champ('de', 'À partir de l’année', annees.premiere)}
      <div className="piste" ref={piste} style={{ '--de': part(debut, echelle), '--a': part(fin, echelle) } as CSSProperties}>
        {poignee('plage', 'Déplacer la période', debut, { 'aria-valuetext': libelle(periode) })}
        {situe && <i className="naissance" role="img" aria-label={repere.titre} style={{ '--ici': part(repere.annee, echelle) } as CSSProperties} />}
        {poignee('de', 'Début de la période', debut, { children: debut })}
        {poignee('a', 'Fin de la période', fin, { children: fin })}
      </div>
      {champ('a', 'Jusqu’à l’année', annees.derniere)}
    </Balise>
  );
}

// Gestes sur la piste. Pendant l'un d'eux, la période suit sans entrer dans l'adresse (apercevoir) ; elle y entre au relâchement.
function usePiste(periode: Periode, echelle: Echelle, enColonne: boolean, finir: (p: Periode) => void) {
  const piste = useRef<HTMLDivElement>(null), derniers = useDernier({ periode, echelle, enColonne, finir });
  useEffect(() => {
    const element = piste.current!;
    let depart: Periode | null = null, courante = derniers.current.periode;  // au début du geste ; où il en est
    let image: number | null = null;                                         // aperçu demandé pour la prochaine image
    const actuelle = () => (depart ? courante : derniers.current.periode);
    const oublierImage = () => {
      if (image !== null) cancelAnimationFrame(image);
      image = null;
    };
    const mesures = () => {
      const bout = parseFloat(getComputedStyle(element).getPropertyValue('--bout'));
      return { bout, longueur: (derniers.current.enColonne ? element.clientHeight : element.clientWidth) - 2 * bout };
    };
    const bouger = (partie: Partie, ecart: number) => {
      depart ??= actuelle();
      courante = deplacer(partie, depart, ecart, derniers.current.echelle);
      image ??= requestAnimationFrame(() => { image = null; apercevoir(ecrirePeriode(courante)); });
    };
    suivrePiste(element, {
      enColonne: () => derniers.current.enColonne,
      viser: (x) => {
        const { bout, longueur } = mesures(), e = derniers.current.echelle, [debut, fin] = etendue(actuelle(), e).map((a) => bout + part(a, e) * longueur);
        return viser(x, debut, fin, MARGE);
      },
      surPrise: () => element.classList.add('tenue'),
      surGlisse: (partie, dx) => { const { min, max } = derniers.current.echelle; bouger(partie, Math.round(dx / mesures().longueur * (max - min))); },
      surTouche: (partie, ecart) => {
        const debut = depart ?? actuelle(), atteinte = actuelle();
        depart = atteinte;  // chaque appui part de la période déjà déplacée
        bouger(partie, ecart);
        depart = debut;
      },
      surFin: (abouti) => {
        element.classList.remove('tenue');
        if (!depart) return;
        depart = null;
        oublierImage();
        if (abouti) derniers.current.finir(courante); else apercevoir(null);
      },
    });
    return oublierImage;
  }, [derniers]);
  return piste;
}
