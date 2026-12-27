// Blocs Personnes communes (fusions, rien sans validation) et Choix à vérifier (export renuméroté).
import { $, creer } from '../../noyau/dom.js';
import { envoyer, lire } from '../../noyau/api.js';
import { nomPropre, pluriel } from '../../noyau/format.js';
import { signaler } from '../../noyau/message.js';
import { nomBranche, teinte } from '../../rendu/branches.js';

const fait = (titre, f) => f && (f.date || f.lieu) && [creer('dt', { textContent: titre }), creer('dd', { textContent: [f.date, f.lieu].filter(Boolean).join(', ') })];
const proches = (titre, noms) => noms.length > 0 && [creer('dt', { textContent: titre }), creer('dd', { textContent: noms.map(nomPropre).join(', ') })];

function cote(p) {
  return creer('div', { className: 'cote', dataset: { teinte: teinte(p.fichier) } },
    creer('p', {}, creer('span', { className: 'puce' }), creer('span', { className: 'discret', textContent: nomBranche(p.fichier) })),
    creer('a', { href: `./?personne=${encodeURIComponent(p.ref)}&fiche=1`, textContent: `${p.prenoms} ${nomPropre(p.nom)}` }),
    creer('dl', {}, [fait('Naissance', p.naissance), fait('Décès', p.deces), proches('Parents', p.parents), proches('Conjoints', p.conjoints)].flat().filter(Boolean)));
}

export async function afficherCommuns(etat, actualiser) {
  const { paires, orphelins } = await lire('/api/rapprochements');
  const decider = async (decisions) => {
    try { await envoyer('POST', '/api/rapprochements', { decisions }); } catch (erreur) { signaler(erreur.message, true); }
    await actualiser();
  };
  const attente = paires.filter((p) => p.meme === null), validees = paires.filter((p) => p.meme);
  $('#communs').hidden = false;
  $('#resume-communs').textContent = paires.length
    ? `${pluriel(attente.length, 'proposition')} à examiner, ${pluriel(validees.length, 'personne')} réunie${validees.length > 1 ? 's' : ''}. Rien n’est réuni sans votre accord.`
    : etat.branches.length > 1 ? 'Aucune personne commune trouvée : les branches ne se rejoignent pas dans les données.' : 'Il faut au moins deux fichiers.';
  $('#tout-valider').hidden = !attente.length;
  $('#tout-valider').onclick = () => decider(attente.map((p) => ({ a: p.a.individu, b: p.b.individu, meme: true })));
  $('#appliquer').hidden = !etat.a_appliquer;
  $('#appliquer').onclick = async () => {
    try { await envoyer('POST', '/api/rapprochements/appliquer'); } catch (erreur) { signaler(erreur.message, true); }
    await actualiser();
  };
  $('#liste-communs').replaceChildren(...[...attente, ...paires.filter((p) => p.meme !== null)].map((p) => {
    const bouton = (texte, meme, classe = 'contour') => creer('button', { type: 'button', className: classe, textContent: texte,
      onclick: () => decider([{ a: p.a.individu, b: p.b.individu, meme }]) });
    return creer('li', { className: 'paire' }, creer('div', { className: 'cotes' }, cote(p.a), cote(p.b)),
      p.motifs.length > 0 && creer('p', { className: 'discret', textContent: `En commun : ${p.motifs.join(', ')}` }),
      creer('div', { className: 'actions' }, p.meme === null ? [bouton('Même personne', true), bouton('Personnes différentes', false)]
        : [creer('span', { className: `jeton ${p.meme ? 'inchange' : ''}`, textContent: p.meme ? 'Même personne' : 'Personnes différentes' }), bouton(p.meme ? 'Annuler la fusion' : 'Annuler', null)]));
  }));
  afficherOrphelins(orphelins, actualiser);
}

function afficherOrphelins(orphelins, actualiser) {
  $('#orphelins').hidden = !orphelins.length;
  const trancher = async (id, individu) => {
    if (individu === null && !confirm('Abandonner les choix faits sur cette personne (fusion, valeurs retenues) ?')) return;
    try { await envoyer('POST', `/api/orphelins/${id}`, { individu }); } catch (erreur) { signaler(erreur.message, true); }
    await actualiser();
  };
  $('#liste-orphelins').replaceChildren(...orphelins.map((o) => creer('li', { className: 'paire' },
    creer('p', {}, creer('b', { textContent: `${o.identite.prenoms} ${o.identite.nom}`.replace(/(^|[\s-])\p{L}/gu, (c) => c.toUpperCase()) }),
      ` ${[o.identite.naissance?.filter(Boolean)[0]?.slice(0, 4), o.identite.commune].filter(Boolean).join(', ')}`),
    o.candidats.map((c) => creer('div', { className: 'candidat' }, cote(c), creer('button', { type: 'button', className: 'contour', textContent: 'C’est cette personne', onclick: () => trancher(o.id, c.individu) }))),
    !o.candidats.length && creer('p', { className: 'discret', textContent: 'Aucune fiche ressemblante dans le nouvel export.' }),
    creer('button', { type: 'button', className: 'contour', textContent: 'Abandonner ce choix', onclick: () => trancher(o.id, null) }))));
}
