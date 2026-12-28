// Listes de l'écran Carte : derniers déplacements, lieux réunis, personnes d'un lieu, parcours d'une personne. Chacune : son titre, son sous-titre, ses lignes.
import type { ReactNode } from 'react';
import { court, nombre, nomComplet, nomCourt, pluriel, vie } from '../noyau/format.ts';
import type { Personne } from '../noyau/modeles.ts';
import type { Etape, Groupe, Site, Trajet } from '../donnees/migrations.ts';
import { Bouton, Discret, Ligne } from './elements.tsx';

const LIGNES_MAX = 100;
const FAITS: Record<string, string> = { naissance: 'naissance', deces: 'décès', union: 'mariage', enfant: 'naissance d’un enfant', autre: 'autre événement' };

export interface FaitDuLieu { personne: Personne; type: string; annee: number | null; signe: string }
export interface Contenu { titre: string; sousTitre: string; lignes: ReactNode }
type SurPersonne = (ref: string) => void;

const dire = (faits: Pick<FaitDuLieu, 'type' | 'annee' | 'signe'>[]) => faits.map((f) => `${FAITS[f.type]} ${court(f.annee, f.signe)}`).join(', ');

export const listerTrajets = (passes: Trajet[], sites: Site[], surPersonne: SurPersonne): Contenu => ({
  titre: 'Déplacements', sousTitre: `${nombre(passes.length)} retracé${passes.length > 1 ? 's' : ''}, les derniers d’abord`,
  lignes: <ul>{passes.slice(-LIGNES_MAX).reverse().map((t, k) => (
    <Ligne key={k} titre={nomCourt(t.personne)} detail={`${sites[t.de].commune} → ${sites[t.a].commune}, ${court(t.annee, t.signe)}`} surAppui={() => surPersonne(t.personne.ref)} />
  ))}</ul>,
});

// Plusieurs lieux réunis à ce zoom : on choisit d'abord lequel. totaux : événements retenus de chaque lieu (donnees/migrations.ts, parLieu).
export function listerGroupe(groupe: Groupe, totaux: Map<number, number>, surLieu: (cle: string) => void): Contenu {
  const total = (s: Site) => totaux.get(s.k) ?? 0, sites = groupe.sites.filter(total).sort((a, b) => total(b) - total(a));
  return {
    titre: `${groupe.nom} et alentours`, sousTitre: pluriel(sites.length, 'lieu').replace('lieus', 'lieux'),
    lignes: <ul>{sites.map((s) => <Ligne key={s.cle} titre={s.commune} detail={[s.departement, pluriel(total(s), 'événement')].filter(Boolean).join(', ')} surAppui={() => surLieu(s.cle)} />)}</ul>,
  };
}

// faits : déjà filtrés.
export function listerLieu(nom: string, faits: FaitDuLieu[], surPersonne: SurPersonne): Contenu {
  const parPersonne = [...Map.groupBy(faits, (f) => f.personne)].sort((a, b) => (b[1][0].annee ?? 0) - (a[1][0].annee ?? 0)), autres = parPersonne.length - LIGNES_MAX;
  return {
    titre: nom, sousTitre: pluriel(parPersonne.length, 'personne'),
    lignes: <>
      <ul>{parPersonne.slice(0, LIGNES_MAX).map(([p, siens]) => <Ligne key={p.ref} titre={nomComplet(p)} detail={dire(siens)} surAppui={() => surPersonne(p.ref)} />)}</ul>
      {autres > 0 && <Discret>{`Et ${nombre(autres)} autres : resserrer la période ou la branche.`}</Discret>}
    </>,
  };
}

// La date du départ est inconnue : on ne dit que ce qui est attesté.
export const listerParcours = (personne: Personne, etapes: Etape[], surFiche: () => void): Contenu => ({
  titre: nomComplet(personne), sousTitre: vie(personne),
  lignes: <>
    <ul>{etapes.map((e, k) => <li className="evenement" key={k}><p>Attesté à <b>{e.commune}</b></p><small>{dire(e.faits)}</small></li>)}</ul>
    <p className="actions">{!etapes.length && <span className="discret">Aucun lieu daté et situé.</span>}<Bouton className="contour" onClick={surFiche}>Voir la fiche</Bouton></p>
  </>,
});
