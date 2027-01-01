// Parents apparentés d'une personne : son coefficient, les ancêtres communs à son père et à sa mère, puis ce que lui transmettent ses ancêtres dans le même cas.
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { nomComplet, nomCourt, pluriel, pourcentage, vie } from '../noyau/format.ts';
import { tenter } from '../noyau/message.ts';
import type { Consanguinite, Fiche } from '../noyau/modeles.ts';
import type { AncetresCommuns } from '../donnees/parente.ts';
import { chargerConsanguinite, generations, phraseDuLien, reunirAncetres } from '../donnees/parente.ts';
import { Bouton, Discret, Ligne } from './elements.tsx';

const minuscule = (texte: string) => texte.charAt(0).toLowerCase() + texte.slice(1);
const EN_VUE = 3;  // ancêtres ou couples communs montrés d'emblée, les plus proches

interface Propres {
  fiche: Fiche;
  complete: boolean;                        // fiche ouverte : elle dit aussi qu'il n'y a rien
  surChoix: (ref: string) => void;
  surBranches?: (ancetre: string) => void;  // les montrer dans ce dessin ; sans lui, dans la constellation
}

export function Apparentes({ fiche, complete, surChoix, surBranches }: Propres) {
  const [recue, setRecue] = useState<{ fiche: Fiche; lue: Consanguinite } | null>(null);
  useEffect(() => {
    let voulue = true;
    void tenter(async () => { const lue = await chargerConsanguinite(fiche.ref); if (voulue) setRecue({ fiche, lue }); });
    return () => { voulue = false; };
  }, [fiche]);
  if (recue?.fiche.ref !== fiche.ref) return null;  // celle de la personne précédente
  const { coefficient, transmise, pere, mere, branches, total, ancetres } = recue.lue, communs = reunirAncetres(branches);
  if (!complete && !coefficient && !ancetres.length) return null;

  const enLigne = (c: AncetresCommuns) => {
    const [premier] = c.ancetres;
    return (
      <li key={c.ancetres.map((p) => p.ref).join()}>
        <p>{c.ancetres.map((p, k) => <span key={p.ref}>{k > 0 && ' et '}<Bouton className="lien" title={`${nomComplet(p)}, ${vie(p)}`} onClick={() => surChoix(p.ref)}>{nomCourt(p)}</Bouton></span>)}</p>
        <Discret>{`${generations(c.montees, 'du père')}, ${generations(c.descentes, 'de la mère')}`}</Discret>
        {surBranches ? <Bouton className="lien voir-branches" onClick={() => surBranches(premier.ref)}>Voir les branches</Bouton>
          : <Link className="voir-branches" to={`/constellation?${new URLSearchParams({ personne: fiche.ref, lien: premier.ref })}`}>Voir les branches</Link>}
      </li>
    );
  };
  return (
    <section className="apparentes" aria-label="Parents apparentés">
      {coefficient && pere && mere ? (
        <>
          <h3>Parents apparentés : <b title="Coefficient de consanguinité, d’après les ancêtres connus. 6,25 % : enfant de cousins germains.">{pourcentage(coefficient)}</b></h3>
          <p>{`${nomCourt(pere)} est `}{minuscule(phraseDuLien(pere, { etapes: [{ lien: branches[0]?.lien ?? 'parent', personne: mere }], sang: null, branches, total }))}</p>
          <ul>{communs.slice(0, EN_VUE).map(enLigne)}</ul>
          {communs.length > EN_VUE && <details><summary>{`${communs.length - EN_VUE} autres ancêtres communs, plus lointains`}</summary><ul>{communs.slice(EN_VUE).map(enLigne)}</ul></details>}
        </>
      ) : complete && (
        <><h3>Parents apparentés</h3><Discret>{pere && mere ? 'Aucun ancêtre commun connu entre ses parents.' : 'Il faudrait connaître ses deux parents.'}</Discret></>
      )}
      {transmise && ancetres.length > 0 && (  // sans eux, ce serait son propre coefficient
        <><h3>Consanguinité transmise : <b title="Consanguinité ancestrale (Ballou) : chance qu’un de ses gènes soit passé par une personne qui en avait reçu deux fois le même.">{pourcentage(transmise)}</b></h3>
          {complete && <Discret>{`${coefficient ? 'La sienne et celle' : 'Celle'} de ses ancêtres, diluée de moitié à chaque génération.`}</Discret>}</>
      )}
      {ancetres.length > 0 && (
        <details><summary>{`${pluriel(ancetres.length, 'ancêtre')} aux parents apparentés`}</summary>
          <ul>{ancetres.map(([p, c]) => <Ligne key={p.ref} titre={`${nomComplet(p)} : ${pourcentage(c)}`} detail={vie(p)} surAppui={() => surChoix(p.ref)} />)}</ul></details>
      )}
    </section>
  );
}
