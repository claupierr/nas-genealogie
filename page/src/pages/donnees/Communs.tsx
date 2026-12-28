// Blocs Personnes communes (fusions, rien sans validation) et Choix à vérifier (export renuméroté).
import { envoyer } from '../../noyau/api.ts';
import { nomPropre, pluriel } from '../../noyau/format.ts';
import type { Etat } from '../../noyau/modeles.ts';
import { nomBranche } from '../../rendu/branches.ts';
import { Bouton, Discret, Tete, VersFiche } from '../../rendu/elements.tsx';
import type { Agir } from './Fichiers.tsx';

interface FaitDit { date: string; lieu: string }
interface Cote { ref: string; individu: number; fichier: number; nom: string; prenoms: string; naissance: FaitDit | null; deces: FaitDit | null; parents: string[]; conjoints: string[] }
interface Paire { a: Cote; b: Cote; meme: boolean | null; motifs: string[] }
interface Orphelin { id: number; identite: { nom: string; prenoms: string; naissance?: (string | null)[]; commune?: string }; candidats: Cote[] }
export interface Rapprochements { paires: Paire[]; orphelins: Orphelin[] }

function Personne({ cote: p }: { cote: Cote }) {
  const lignes = [['Naissance', [p.naissance?.date, p.naissance?.lieu]], ['Décès', [p.deces?.date, p.deces?.lieu]], ['Parents', p.parents.map(nomPropre)], ['Conjoints', p.conjoints.map(nomPropre)]] as const;
  return (
    <div className="cote">
      <Discret>{nomBranche(p.fichier)}</Discret>
      <VersFiche reference={p.ref} texte={`${p.prenoms} ${nomPropre(p.nom)}`} />
      <dl>{lignes.map(([titre, textes]) => { const dit = textes.filter(Boolean).join(', '); return dit && [<dt key={titre}>{titre}</dt>, <dd key={`${titre} dit`}>{dit}</dd>]; })}</dl>
    </div>
  );
}

// paires : null tant qu'il n'y a pas de données
export function Communs({ etat, paires, agir }: { etat: Etat | null; paires: Paire[] | null; agir: Agir }) {
  const toutes = paires ?? [], attente = toutes.filter((p) => p.meme === null), validees = toutes.filter((p) => p.meme), occupe = etat?.tache.phase === 'construction';
  const decider = (choisies: Paire[], meme: boolean | null) => agir(() => envoyer('POST', '/api/rapprochements', { decisions: choisies.map((p) => ({ a: p.a.individu, b: p.b.individu, meme })) }));
  const reponse = (p: Paire, texte: string, meme: boolean | null) => <Bouton className="contour" onClick={() => decider([p], meme)}>{texte}</Bouton>;
  const resume = toutes.length ? `${pluriel(attente.length, 'proposition')} à examiner, ${pluriel(validees.length, 'personne')} réunie${validees.length > 1 ? 's' : ''}. Rien n’est réuni sans votre accord.`
    : (etat?.branches.length ?? 0) > 1 ? 'Aucune personne commune trouvée : les branches ne se rejoignent pas dans les données.' : 'Il faut au moins deux fichiers.';
  return (
    <section className="carte" id="communs" aria-label="Personnes communes" hidden={!paires}>
      <Tete picto="personnes" teinte="vert" titre="Personnes communes"><p className="discret" id="resume-communs">{resume}</p></Tete>
      <div className="actions">
        <Bouton className="contour" id="tout-valider" hidden={!attente.length} disabled={occupe} onClick={() => decider(attente, true)}>Tout valider</Bouton>
        <Bouton className="plein" id="appliquer" hidden={!etat?.a_appliquer} disabled={occupe} onClick={() => agir(() => envoyer('POST', '/api/rapprochements/appliquer'))}>Appliquer les choix</Bouton>
      </div>
      <ul id="liste-communs">
        {[...attente, ...toutes.filter((p) => p.meme !== null)].map((p) => (
          <li className="paire" key={`${p.a.individu} ${p.b.individu}`}>
            <div className="cotes"><Personne cote={p.a} /><Personne cote={p.b} /></div>
            {p.motifs.length > 0 && <Discret>{`En commun : ${p.motifs.join(', ')}`}</Discret>}
            <div className="actions">
              {p.meme === null ? <>{reponse(p, 'Même personne', true)}{reponse(p, 'Personnes différentes', false)}</>
                : <><span className={p.meme ? 'jeton inchange' : 'jeton'}>{p.meme ? 'Même personne' : 'Personnes différentes'}</span>{reponse(p, p.meme ? 'Annuler la fusion' : 'Annuler', null)}</>}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function Orphelins({ orphelins, agir }: { orphelins: Orphelin[]; agir: Agir }) {
  const trancher = (id: number, individu: number | null) => {
    if (individu === null && !confirm('Abandonner les choix faits sur cette personne (fusion, valeurs retenues) ?')) return;
    void agir(() => envoyer('POST', `/api/orphelins/${id}`, { individu }));
  };
  return (
    <section className="carte" id="orphelins" aria-label="Choix à vérifier" hidden={!orphelins.length}>
      <Tete picto="alerte" teinte="orange" titre="Choix à vérifier"><Discret>Ces personnes, sur lesquelles vous aviez fait un choix, n’ont pas été retrouvées avec certitude dans le nouvel export.</Discret></Tete>
      <ul id="liste-orphelins">
        {orphelins.map(({ id, identite: i, candidats }) => (
          <li className="paire" key={id}>
            <p><b>{`${i.prenoms} ${i.nom}`.replace(/(^|[\s-])\p{L}/gu, (c) => c.toUpperCase())}</b>{` ${[i.naissance?.filter(Boolean)[0]?.slice(0, 4), i.commune].filter(Boolean).join(', ')}`}</p>
            {candidats.map((c) => <div className="candidat" key={c.individu}><Personne cote={c} /><Bouton className="contour" onClick={() => trancher(id, c.individu)}>C’est cette personne</Bouton></div>)}
            {!candidats.length && <Discret>Aucune fiche ressemblante dans le nouvel export.</Discret>}
            <Bouton className="contour" onClick={() => trancher(id, null)}>Abandonner ce choix</Bouton>
          </li>
        ))}
      </ul>
    </section>
  );
}
