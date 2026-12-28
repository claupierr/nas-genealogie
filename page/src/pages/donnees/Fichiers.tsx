// Bloc Fichiers : branches, rafraîchissement, questions et résumé.
import { useState } from 'react';
import { envoyer } from '../../noyau/api.ts';
import { nombre, pluriel } from '../../noyau/format.ts';
import { signaler, tenter } from '../../noyau/message.ts';
import type { Bilan, Etat } from '../../noyau/modeles.ts';
import { Case, Champ } from '../../rendu/champs.tsx';
import { Bouton, Discret, Tete } from '../../rendu/elements.tsx';

const ETATS: Record<string, string> = { inchange: 'inchangé', modifie: 'modifié depuis la lecture', nouveau: 'nouveau', disparu: 'disparu du dossier', absent: 'absent du dossier',
  a_importer: 'pas encore lu', ignore: 'non chargé', ignore_a_retirer: 'retiré au prochain rafraîchissement' };

export interface Releve { dossier: string; fichiers: { id: number | null; nom: string; etat: string; branche: string; ignore: boolean }[] }
export type Agir = (action: () => Promise<unknown>) => Promise<void>;

interface Disparu { id: number; nom: string; branche: string }
type Tranches = Record<string, string | number>;                         // nom du fichier → 'branche', 'ignorer', ou le fichier qu'il remplace
interface Decisions { nouveaux: Tranches; retirer: number[] }
interface Questions { nouveaux: string[]; disparus: Disparu[]; decisions: Decisions | null }
type Reponse = { resultat: 'questions'; nouveaux: string[]; disparus: Disparu[] } | { resultat: 'inchange' | 'lance' };

export function Fichiers({ etat, releve, precedente, agir, actualiser }: { etat: Etat | null; releve: Releve | null; precedente: boolean; agir: Agir; actualiser: () => Promise<void> }) {
  const [questions, setQuestions] = useState<Questions | null>(null), phase = etat?.tache.phase, occupe = phase === 'construction';
  const modifier = (id: number, champs: object) => agir(() => envoyer('PATCH', `/api/donnees/fichiers/${id}`, champs));
  const terminer = async () => { setQuestions(null); await actualiser(); };
  const rafraichir = async (decisions: Decisions | null) => {
    let reponse: Reponse | undefined;
    await tenter(async () => { reponse = await envoyer<Reponse>('POST', '/api/donnees/rafraichir', decisions); });
    if (reponse?.resultat === 'questions') { setQuestions({ ...reponse, decisions }); return; }
    if (reponse?.resultat === 'inchange') signaler('Aucun fichier n’a changé : rien à mettre à jour');
    await terminer();
  };
  const revenir = () => {
    if (confirm('Remettre en service la base précédente ? La base actuelle est gardée : vous pourrez y revenir.')) void agir(() => envoyer('POST', '/api/donnees/revenir'));
  };
  return (
    <section className="carte" id="fichiers" aria-label="Fichiers">
      <Tete picto="donnees" teinte="bleu" titre="Fichiers"><p className="discret" id="dossier">{releve?.dossier}</p></Tete>
      <ul id="liste-fichiers">
        {releve?.fichiers.map((f) => (
          <li className="fichier" key={f.nom}>
            <p><b>{f.nom}</b><span className={`jeton ${f.etat}`}>{ETATS[f.etat]}</span></p>
            {f.id && (
              <div className="champs">
                <label>Branche <Champ type="text" maxLength={30} valeur={f.branche} surValeur={(branche) => modifier(f.id!, { branche })} /></label>
                <Case cochee={!f.ignore} surChange={(charger) => modifier(f.id!, { ignore: !charger })}> Charger</Case>
              </div>
            )}
          </li>
        ))}
        {releve && !releve.fichiers.length && <li>Aucun fichier .ged dans ce dossier : copiez-y vos exports GEDCOM, puis rechargez la page.</li>}
      </ul>
      <div id="suivi" role="status" aria-live="polite">
        {questions ? <Demande key={JSON.stringify(questions)} {...questions} surReponse={rafraichir} surAbandon={terminer} /> : etat && <Suivi etat={etat} agir={agir} />}
      </div>
      <div className="actions">
        <Bouton className="plein" id="rafraichir" disabled={occupe || phase === 'confirmation'} onClick={() => rafraichir(null)}>Rafraîchir</Bouton>
        <Bouton className="contour" id="revenir" hidden={!precedente} disabled={occupe} onClick={revenir}>Revenir à la base précédente</Bouton>
      </div>
    </section>
  );
}

// Fichiers nouveaux ou disparus : rien n'est lu avant la réponse.
function Demande({ nouveaux, disparus, decisions, surReponse, surAbandon }: Questions & { surReponse: (decisions: Decisions) => void; surAbandon: () => void }) {
  const [choix, setChoix] = useState<Record<string, string>>(() => Object.fromEntries(nouveaux.map((nom) => [nom, disparus.length ? String(disparus[0].id) : 'branche'])));
  const valider = () => {
    const tranches: Tranches = Object.fromEntries(Object.entries(choix).map(([nom, valeur]) => [nom, Number(valeur) || valeur]));
    const remplaces = new Set(Object.values(tranches)), retires = disparus.filter((d) => !remplaces.has(d.id));
    if (retires.length && !confirm(`${retires.map((d) => d.nom).join(', ')} : ce fichier n’est plus dans le dossier. Retirer la branche ${
      retires.map((d) => d.branche).join(', ')} de l’arbre ? Vos choix sont gardés pour son retour.`)) return;
    surReponse({ nouveaux: { ...decisions?.nouveaux, ...tranches }, retirer: retires.map((d) => d.id) });
  };
  return (
    <div className="question">
      {disparus.map((d) => <p key={d.id}>{`${d.nom} (branche ${d.branche}) n’est plus dans le dossier.`}</p>)}
      {nouveaux.map((nom) => (
        <label key={nom}>{nom} est <select value={choix[nom]} onChange={(e) => setChoix({ ...choix, [nom]: e.target.value })}>
          <option value="branche">une nouvelle branche</option>
          {disparus.map((d) => <option key={d.id} value={d.id}>la nouvelle version de {d.nom}</option>)}
          <option value="ignorer">à ne pas charger</option>
        </select></label>
      ))}
      <div className="actions"><Bouton className="plein" onClick={valider}>Continuer</Bouton><Bouton className="contour" onClick={surAbandon}>Annuler</Bouton></div>
    </div>
  );
}

const Resume = ({ bilan }: { bilan: Bilan[] }) => (
  <ul>{bilan.map((f) => <li key={f.nom}><b>{f.nom}</b>{` : ${pluriel(f.ajoutees, 'ajoutée')}, ${pluriel(f.modifiees, 'modifiée')}, ${pluriel(f.disparues, 'disparue')} (${nombre(f.avant)} → ${pluriel(f.apres, 'personne')})`}</li>)}</ul>
);

function Suivi({ etat: { tache, source_erreur }, agir }: { etat: Etat; agir: Agir }) {
  if (tache.phase === 'construction') return <><p>{tache.etape}…</p><progress max={1} value={tache.part ?? undefined} /><Discret>L’arbre reste consultable pendant ce temps.</Discret></>;
  if (tache.phase === 'confirmation') {
    const trancher = (accepter: boolean) => agir(() => envoyer('POST', '/api/donnees/confirmer', { accepter }));
    return (
      <div className="question">
        <p>Plus de 10 % des personnes d’une branche disparaissent : l’export est peut-être incomplet.</p>
        <Resume bilan={tache.bilan!} />
        <div className="actions"><Bouton className="contour" onClick={() => trancher(false)}>Garder la base actuelle</Bouton><Bouton className="contour" onClick={() => trancher(true)}>Mettre à jour quand même</Bouton></div>
      </div>
    );
  }
  if (tache.phase === 'echec') return <p className="erreur">{`Mise à jour impossible. ${tache.erreur}. La base en service n’a pas changé.`}</p>;
  if (tache.termine) {
    const { action, bilan, orphelins } = tache.termine;
    return (
      <>
        <p className="reussite">{action === 'construire' ? 'Mise à jour terminée.' : 'Choix appliqués.'}</p>
        {!!bilan?.length && <Resume bilan={bilan} />}
        {orphelins > 0 && <p>{nombre(orphelins)} choix à vérifier ci-dessous.</p>}
      </>
    );
  }
  return source_erreur ? <p className="erreur">{source_erreur}</p> : null;
}
