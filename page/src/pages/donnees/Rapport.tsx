// Bloc Compte rendu : ce qui a été lu dans chaque fichier, jonction des branches, incohérences à corriger dans le logiciel.
import { dateHeure, nombre, nomComplet, pluriel } from '../../noyau/format.ts';
import type { Personne } from '../../noyau/modeles.ts';
import { Discret, Tete, VersFiche } from '../../rendu/elements.tsx';

type Nommee = Pick<Personne, 'ref' | 'nom' | 'prenoms'>;
interface Fichier { nom: string; personnes: number; unions: number; logiciel: string; version: string; encodage: string; avertissements: string[]; etiquettes: [string, number][] }
export interface DonneesLues { date: string; precedente: boolean; personnes: number; jonction: [Nommee, Nommee] | null; fichiers: Fichier[]; anomalies: (Nommee & { type: string; detail: string })[] }

const Lien = ({ personne }: { personne: Nommee }) => <VersFiche reference={personne.ref} texte={nomComplet(personne)} />;

export function Rapport({ donnees }: { donnees: DonneesLues | null }) {
  return (
    <section className="carte" id="rapport" aria-label="Compte rendu" hidden={!donnees}>
      <Tete picto="rapport" teinte="gris" titre="Compte rendu"><p className="discret" id="date">{donnees && `Dernier rafraîchissement : ${dateHeure(donnees.date)}`}</p></Tete>
      <div id="contenu-rapport">{donnees && <Contenu {...donnees} />}</div>
    </section>
  );
}

function Contenu({ personnes, jonction, fichiers, anomalies }: DonneesLues) {
  return (
    <>
      <p><b>{pluriel(personnes, 'personne')}</b> une fois les fusions appliquées. {jonction ? <>Les branches se rejoignent par <Lien personne={jonction[0]} /> et <Lien personne={jonction[1]} />.</>
        : fichiers.length > 1 && 'Les branches ne sont pas encore réunies par un couple commun.'}</p>
      {fichiers.map((f) => <Lu key={f.nom} fichier={f} />)}
      {[...Map.groupBy(anomalies, (a) => a.type)].map(([type, liste]) => (
        <details key={type}><summary>{`${type} : ${nombre(liste.length)}`}</summary><ul>{liste.map((a, k) => <li key={k}><Lien personne={a} />{` (${a.detail})`}</li>)}</ul></details>
      ))}
    </>
  );
}

function Lu({ fichier: f }: { fichier: Fichier }) {
  const s = f.etiquettes.length > 1 ? 's' : '';
  return (
    <div>
      <p><b>{f.nom}</b></p>
      <p>{`${pluriel(f.personnes, 'personne')}, ${pluriel(f.unions, 'union')}`}</p>
      <Discret>{`${f.logiciel || 'logiciel inconnu'}, GEDCOM ${f.version || 'sans version'}, ${f.encodage}`}</Discret>
      {f.avertissements.map((a) => <p className="avis" key={a}>{a}</p>)}
      {f.etiquettes.length > 0 && (
        <details><summary>{`${pluriel(f.etiquettes.length, 'étiquette')} sans usage, gardée${s} telle${s} quelle${s}`}</summary>
          <ul className="etiquettes">{f.etiquettes.map(([nom, n]) => <li key={nom}>{`${nom} : ${nombre(n)}`}</li>)}</ul></details>
      )}
    </div>
  );
}
