// Une personne : résumé (sous l'arbre) et fiche complète. Chaque proche est cliquable.
import type { ReactNode } from 'react';
import { Fragment } from 'react';
import { initiales, nomComplet, nomCourt, prenom, vie } from '../noyau/format.ts';
import type { Fiche, Personne } from '../noyau/modeles.ts';
import type { EvenementReuni } from '../donnees/evenements.ts';
import { direDemi, direFratrie } from '../donnees/fiche.ts';
import { desaccords, libelle, lieuDit, metiers, ordonner, reunir, role } from '../donnees/evenements.ts';
import { nomBranche } from './branches.ts';
import { Bouton, Discret, Ligne } from './elements.tsx';

type SurChoix = (ref: string) => void;

export const Identite = ({ personne }: { personne: Personne }) => (
  <div className="identite" data-teinte="gris">
    <span className="pastille">{initiales(personne)}</span>
    <div><h2>{nomComplet(personne)}</h2><Discret>{vie(personne)}</Discret></div>
  </div>
);

const suite = (elements: ReactNode[], separateur: string) => elements.map((e, k) => <Fragment key={k}>{k ? separateur : ''}{e}</Fragment>);

const Proche = ({ personne: p, surChoix, texte = nomCourt(p) }: { personne: Personne; surChoix: SurChoix; texte?: string }) => (
  <Bouton className="lien" title={`${nomComplet(p)}, ${vie(p)}`} onClick={() => surChoix(p.ref)}>{texte}</Bouton>
);

// Deux fichiers peuvent donner au même enfant un parent commun et un autre qui diffère : le parent commun n'est montré qu'une fois.
function parentsDe(fiche: Fiche) {
  const tous = fiche.parents.flatMap((c) => [c.pere, c.mere].filter((p) => !!p).map((p) => ({ p, filiation: c.filiation })));
  return tous.filter(({ p }, k) => tous.findIndex((t) => t.p.ref === p.ref) === k);
}

export function Resume({ fiche, surChoix }: { fiche: Fiche; surChoix: SurChoix }) {
  const parents = parentsDe(fiche).map(({ p }) => p), conjoints = fiche.unions.map((u) => u.conjoint).filter((p) => !!p), enfants = fiche.unions.flatMap((u) => u.enfants);
  const proches = (liste: Personne[], separateur: string, sinon: string, nommer?: (p: Personne) => string) => (
    liste.length ? suite(liste.map((p) => <Proche personne={p} surChoix={surChoix} texte={nommer?.(p)} />), separateur) : sinon);
  return (
    <dl className="resume">
      <dt>Parents</dt><dd>{proches(parents, ' et ', 'Inconnus')}</dd>
      <dt>{conjoints.length > 1 ? 'Unions' : 'Union'}</dt><dd>{proches(conjoints, ', ', 'Aucune connue')}</dd>
      <dt>Enfants</dt><dd>{proches(enfants, ', ', 'Aucun connu', prenom)}</dd>
      <dt>Métier</dt><dd>{metiers(fiche.evenements).join(', ') || 'Inconnu'}</dd>
    </dl>
  );
}

const Section = ({ titre, children }: { titre: string; children: ReactNode }) => <section><h3>{titre}</h3>{children}</section>;

const Evenement = ({ evenement: e, fiche, surChoix }: { evenement: EvenementReuni; fiche: Fiche; surChoix: SurChoix }) => {
  const conjoint = e.couple && fiche.unions.find((u) => u.id === e.couple)?.conjoint;
  const ages = Object.entries(e.ages).map(([qui, age]) => `${qui === 'mari' ? 'époux : ' : qui === 'femme' ? 'épouse : ' : ''}${/^\d+$/.test(age) ? `${age} ans` : age}`);
  const details = [e.valeur && e.type !== 'OCCU' ? e.valeur : '', e.cause && `cause : ${e.cause}`, e.heure && `à ${e.heure}`, ages.join(', ')].filter(Boolean);
  return (
    <li className="evenement">
      <p><b>{libelle(e)}</b>{conjoint && <> avec <Proche personne={conjoint} surChoix={surChoix} /></>}
        {fiche.fiches.length > 1 && <span className="origine discret" title="D’après ces fichiers">{e.fichiers.map(nomBranche).join(', ')}</span>}</p>
      <p>{[e.date, lieuDit(e.lieu)].filter(Boolean).join(', ') || 'date et lieu inconnus'}</p>
      {details.length > 0 && <Discret>{details.join(' · ')}</Discret>}
      {e.temoins.length > 0 && (
        <Discret>{suite(e.temoins.map((t) => <span>{`${role(t.role)} : `}{t.personne ? <Proche personne={t.personne} surChoix={surChoix} /> : 'personne non reliée'}{t.note && ` (${t.note})`}</span>), ', ')}</Discret>
      )}
      <Notes notes={e.notes} />
      {e.sources.length > 0 && (
        <details><summary>{e.sources.length > 1 ? `${e.sources.length} sources` : 'Source'}</summary>{e.sources.map((s, k) => <Discret key={k}>{s}</Discret>)}</details>
      )}
    </li>
  );
};

const Notes = ({ notes }: { notes: string[] }) => notes.map((n, k) => <p className="note" key={k}>{n}</p>);
const uniques = (textes: string[]) => [...new Set(textes.filter(Boolean))];

// surValeur(champ, fichier) : valeur à afficher quand les fichiers se contredisent.
export function FicheComplete({ fiche, surChoix, surValeur }: { fiche: Fiche; surChoix: SurChoix; surValeur: (champ: string, fichier: number) => void }) {
  const { fiches } = fiche, evenements = ordonner(reunir(fiche.evenements)).filter((e) => e.type !== 'OCCU'), conflits = desaccords(fiche), professions = metiers(fiche.evenements);
  const autresNoms = uniques(fiches.flatMap((f) => [f.surnom && `dit(e) ${f.surnom}`, ...f.autres_noms])), filiation = uniques(fiches.map((f) => f.filiation));
  const notes = uniques(fiches.flatMap((f) => f.notes)), sources = uniques(fiches.flatMap((f) => f.sources)), divers = fiches.flatMap((f) => f.divers);
  const proche = (p: Personne, precision?: string) => <Ligne key={p.ref} titre={nomComplet(p)} detail={[vie(p), precision].filter(Boolean).join(' · ')} surAppui={() => surChoix(p.ref)} />;
  return (
    <div className="fiche">
      {autresNoms.length > 0 && <p>Autres noms : {autresNoms.join(', ')}</p>}
      {filiation.length > 0 && <p>Filiation : {filiation.join(', ')}</p>}
      {conflits.length > 0 && (
        <Section titre="Les fichiers se contredisent">{conflits.map((c) => (
          <div className="desaccord" key={c.champ}>
            <Discret>{c.libelle}</Discret>
            {c.valeurs.map((v) => (
              <label key={v.fichier}><input type="radio" name={`valeur-${c.champ}`} defaultChecked={v.affichee} onChange={() => surValeur(c.champ, v.fichier)} /><span>{`${v.texte} (${nomBranche(v.fichier)})`}</span></label>
            ))}
          </div>
        ))}</Section>
      )}
      {fiche.evenements.length > 0 && <Section titre="Événements"><ul>{evenements.map((e, k) => <Evenement key={k} evenement={e} fiche={fiche} surChoix={surChoix} />)}</ul></Section>}
      {professions.length > 0 && <Section titre="Profession"><p>{professions.join(', ')}</p></Section>}
      {fiche.parents.length > 0 && <Section titre="Parents"><ul>{parentsDe(fiche).map(({ p, filiation: f }) => proche(p, f && `enfant ${f}`))}</ul></Section>}
      {fiche.unions.map((u) => (
        <Section key={u.id} titre={u.conjoint ? `Union avec ${nomCourt(u.conjoint)}` : 'Autre parent inconnu'}>
          <ul>
            {u.conjoint && proche(u.conjoint)}
            {u.enfants.length > 0 && <li className="discret">{u.enfants.length > 1 ? `${u.enfants.length} enfants` : '1 enfant'}</li>}
            {u.enfants.map((e) => proche(e, e.filiation && `enfant ${e.filiation}`))}
          </ul>
        </Section>
      ))}
      {fiche.fratrie.length > 0 && (
        <Section titre={`Frères et sœurs : ${direFratrie(fiche.fratrie.length, fiche.survivants)}`}><ul>{fiche.fratrie.map((p) => proche(p, direDemi(p)))}</ul></Section>
      )}
      {notes.length > 0 && <Section titre="Notes"><Notes notes={notes} /></Section>}
      {sources.length > 0 && <Section titre="Sources">{sources.map((s) => <p key={s}>{s}</p>)}</Section>}
      <Section titre="Fichier d’origine">
        {fiches.map((f) => <p key={`${f.fichier} ${f.xref}`}>{`${nomBranche(f.fichier)}, fiche ${f.xref} : ${f.prenoms} ${f.nom}`}</p>)}
        {divers.length > 0 && (
          <details><summary>Autres étiquettes du logiciel</summary>{divers.map((d, k) => <Discret key={k}>{`${d.etiquette} : ${d.valeur}`}</Discret>)}</details>
        )}
      </Section>
    </div>
  );
}
