// Écran Regroupements : variantes proposées d'un prénom, d'un nom ou d'un métier. Rien n'est réuni sans accord ; tout se retire.
import type { ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import { changerAdresse } from '../noyau/adresse.ts';
import { envoyer, lire } from '../noyau/api.ts';
import { useParametre, useTitre } from '../noyau/crochets.ts';
import { enTitre, nombre, pluriel } from '../noyau/format.ts';
import { signaler, tenter } from '../noyau/message.ts';
import { Bouton, Segments } from '../rendu/elements.tsx';
import { BarreRetour } from '../rendu/entete.tsx';
import { useClasses } from './Ecran.tsx';

const MONTREES = 100;
const DOMAINES: [string, string][] = [['prenoms', 'Prénoms'], ['noms', 'Noms'], ['metiers', 'Professions']];

interface Ecriture { cle: string; libelle: string; n: number }
interface Proposition { variante: Ecriture; vers: Ecriture; decision: 'reunie' | 'separee' | null }
interface Decision { variante: string; vers?: string | null }  // vers : null pour garder séparée, absent pour retirer la décision

const Dite = ({ ecriture: { libelle, n } }: { ecriture: Ecriture }) => <><b>{enTitre(libelle)}</b>{` (${nombre(n)})`}</>;

export default function Regroupements() {
  const demande = useParametre('domaine'), domaine = DOMAINES.some(([d]) => d === demande) ? demande! : DOMAINES[0][0];
  const [lignes, setLignes] = useState<Proposition[] | null>(null), [decidees, setDecidees] = useState(false), [montrees, setMontrees] = useState(MONTREES), [enCours, setEnCours] = useState(false), numero = useRef(0);
  useClasses('page-regroupements');
  useTitre('Regroupements — Généalogie');

  const relire = async () => {
    const n = ++numero.current, recues = await lire<Proposition[]>(`/api/regroupements?domaine=${domaine}`);
    if (n === numero.current) setLignes(recues);  // sinon, un autre domaine a été choisi entre-temps
  };
  useEffect(() => {
    setMontrees(MONTREES);
    void tenter(relire);
  }, [domaine]);
  const decider = async (decisions: Decision[], message: string) => {
    setEnCours(true);
    await tenter(async () => {
      await envoyer('PUT', '/api/regroupements', { domaine, decisions });
      await relire();
      signaler(message);
    });
    setEnCours(false);
  };

  const propositions = (lignes ?? []).filter((l) => l.decision === null), liste = decidees ? (lignes ?? []).filter((l) => l.decision !== null) : propositions;
  return (
    <>
      <BarreRetour vers="/statistiques" retour="Statistiques" titre="Regroupements" etat={<p id="etat" role="status">{lignes ? `${nombre(propositions.length)} à décider` : 'Connexion…'}</p>} />
      <main className="carte" id="ecritures-carte">
        <p className="discret">Un même nom a pu être écrit « Lefebvre » ou « Lefèvre » selon les actes. Regrouper deux écritures les compte ensemble dans les
          statistiques ; les fiches gardent l’écriture d’origine. Accents et majuscules sont déjà ignorés.</p>
        <fieldset className="sans-cadre" disabled={enCours}>
          <div className="actions">
            <Segments nom="Écritures" cle="domaine" choix={DOMAINES} actif={domaine} surChoix={(d) => changerAdresse({ domaine: d })} />
            <Segments nom="Propositions montrées" cle="decides" choix={[['0', 'À décider'], ['1', 'Décidées']]} actif={decidees ? '1' : '0'} surChoix={(v) => { setDecidees(v === '1'); setMontrees(MONTREES); }} />
            <Bouton className="contour" id="tout-regrouper" hidden={decidees || !propositions.length}
              onClick={() => decider(propositions.map((l) => ({ variante: l.variante.cle, vers: l.vers.cle })), `${pluriel(propositions.length, 'écriture')} regroupées : elles sont dans « Décidées »`)}>{`Tout regrouper (${nombre(propositions.length)})`}</Bouton>
          </div>
          <ul className="ecritures" id="ecritures">
            {liste.slice(0, montrees).map((l) => <LigneEcriture key={l.variante.cle} proposition={l} decider={decider} />)}
            {lignes && !liste.length && <li className="discret">{decidees ? 'Aucune décision.' : 'Plus rien à décider.'}</li>}
          </ul>
          <Bouton className="contour" id="suite" hidden={liste.length <= montrees} onClick={() => setMontrees(montrees + MONTREES)}>{`Afficher la suite (${nombre(Math.min(montrees, liste.length))} sur ${nombre(liste.length)})`}</Bouton>
        </fieldset>
      </main>
    </>
  );
}

function LigneEcriture({ proposition: { variante, vers, decision }, decider }: { proposition: Proposition; decider: (decisions: Decision[], message: string) => void }): ReactNode {
  if (decision) {
    return (
      <li className="ecriture"><p><Dite ecriture={variante} />{decision === 'reunie' ? <> comptée avec <Dite ecriture={vers} /></> : ' gardée séparée'}</p>
        <Bouton className="contour" onClick={() => decider([{ variante: variante.cle }], 'Décision retirée')}>Retirer</Bouton></li>
    );
  }
  const [celle, autre] = [enTitre(variante.libelle), enTitre(vers.libelle)];
  return (
    <li className="ecriture"><p><Dite ecriture={variante} /> avec <Dite ecriture={vers} /></p>
      <Bouton className="plein" title={`Compter ensemble, sous « ${autre} »`} onClick={() => decider([{ variante: variante.cle, vers: vers.cle }], `${celle} est comptée avec ${autre}`)}>Regrouper</Bouton>
      <Bouton className="contour" title="Ne plus proposer" onClick={() => decider([{ variante: variante.cle, vers: null }], 'Écritures gardées séparées')}>Séparer</Bouton></li>
  );
}
