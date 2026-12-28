// Bloc Fichiers : branches, rafraîchissement, questions et résumé.
import { $, creer } from '../../noyau/dom.js';
import { envoyer, lire } from '../../noyau/api.js';
import { nombre, pluriel } from '../../noyau/format.js';
import { signaler } from '../../noyau/message.js';

const ETATS = { inchange: 'inchangé', modifie: 'modifié depuis la lecture', nouveau: 'nouveau', disparu: 'disparu du dossier', absent: 'absent du dossier',
  a_importer: 'pas encore lu', ignore: 'non chargé', ignore_a_retirer: 'retiré au prochain rafraîchissement' };
const NOMS_TEINTES = { bleu: 'Bleu', orange: 'Orange', violet: 'Violet', rose: 'Rose', sarcelle: 'Sarcelle' };

async function agir(action, actualiser) {
  try { await action(); } catch (erreur) { signaler(erreur.message, true); }
  await actualiser();
}

export async function afficherFichiers(etat, actualiser) {
  const releve = await lire('/api/donnees/fichiers');
  const modifier = (f, champs) => agir(() => envoyer('PATCH', `/api/donnees/fichiers/${f.id}`, champs), actualiser);
  $('#dossier').textContent = releve.dossier;
  $('#liste-fichiers').replaceChildren(...releve.fichiers.map((f) => creer('li', { className: 'fichier', dataset: { teinte: f.teinte ?? 'gris' } },
    creer('p', {}, creer('span', { className: 'puce' }), creer('b', { textContent: f.nom }), creer('span', { className: `jeton ${f.etat}`, textContent: ETATS[f.etat] })),
    f.id && creer('div', { className: 'champs' },
      creer('label', {}, 'Branche ', creer('input', { type: 'text', value: f.branche, maxLength: 30, onchange: (e) => modifier(f, { branche: e.target.value }) })),
      creer('label', {}, 'Couleur ', creer('select', { onchange: (e) => modifier(f, { teinte: e.target.value }) },
        releve.teintes.map((t) => creer('option', { value: t, textContent: NOMS_TEINTES[t], selected: t === f.teinte })))),
      creer('label', {}, creer('input', { type: 'checkbox', checked: !f.ignore, onchange: (e) => modifier(f, { ignore: !e.target.checked }) }), ' Charger')))));
  if (!releve.fichiers.length) $('#liste-fichiers').append(creer('li', { textContent: 'Aucun fichier .ged dans ce dossier : copiez-y vos exports GEDCOM, puis rechargez la page.' }));
  $('#rafraichir').disabled = etat.tache.phase === 'confirmation';
  $('#rafraichir').onclick = () => rafraichir(null, actualiser);
  $('#revenir').onclick = () => {
    if (confirm('Remettre en service la base précédente ? La base actuelle est gardée : vous pourrez y revenir.')) agir(() => envoyer('POST', '/api/donnees/revenir'), actualiser);
  };
}

async function rafraichir(decisions, actualiser) {
  try {
    const reponse = await envoyer('POST', '/api/donnees/rafraichir', decisions);
    if (reponse.resultat === 'questions') { demander(reponse, decisions ?? {}, actualiser); return; }
    if (reponse.resultat === 'inchange') signaler('Aucun fichier n’a changé : rien à mettre à jour');
  } catch (erreur) { signaler(erreur.message, true); }
  await actualiser();
}

// Fichiers nouveaux ou disparus : rien n'est lu avant la réponse.
function demander({ nouveaux, disparus }, decisions, actualiser) {
  const choix = nouveaux.map((nom) => {
    const liste = creer('select', {}, creer('option', { value: 'branche', textContent: 'une nouvelle branche' }),
      disparus.map((d) => creer('option', { value: d.id, textContent: `la nouvelle version de ${d.nom}` })), creer('option', { value: 'ignorer', textContent: 'à ne pas charger' }));
    if (disparus.length) liste.selectedIndex = 1;
    return { nom, liste };
  });
  const valider = () => {
    const tranches = Object.fromEntries(choix.map(({ nom, liste }) => [nom, Number(liste.value) || liste.value]));
    const remplaces = new Set(Object.values(tranches));
    const retires = disparus.filter((d) => !remplaces.has(d.id));
    if (retires.length && !confirm(`${retires.map((d) => d.nom).join(', ')} : ce fichier n’est plus dans le dossier. Retirer la branche ${
      retires.map((d) => d.branche).join(', ')} de l’arbre ? Vos choix sont gardés pour son retour.`)) return;
    rafraichir({ nouveaux: { ...decisions.nouveaux, ...tranches }, retirer: retires.map((d) => d.id) }, actualiser);
  };
  $('#suivi').replaceChildren(creer('div', { className: 'question' },
    disparus.map((d) => creer('p', { textContent: `${d.nom} (branche ${d.branche}) n’est plus dans le dossier.` })),
    choix.map(({ nom, liste }) => creer('label', {}, `${nom} est `, liste)),
    creer('div', { className: 'actions' }, creer('button', { type: 'button', className: 'plein', textContent: 'Continuer', onclick: valider }),
      creer('button', { type: 'button', className: 'contour', textContent: 'Annuler', onclick: actualiser }))));
}

const bilan = (liste) => creer('ul', {}, liste.map((f) => creer('li', {}, creer('b', { textContent: f.nom }), ` : ${pluriel(f.ajoutees, 'ajoutée')}, ${
  pluriel(f.modifiees, 'modifiée')}, ${pluriel(f.disparues, 'disparue')} (${nombre(f.avant)} → ${pluriel(f.apres, 'personne')})`)));

export function afficherSuivi(etat, actualiser) {
  const { tache } = etat, suivi = $('#suivi');
  const occupe = tache.phase === 'construction';
  for (const id of ['rafraichir', 'revenir', 'appliquer', 'tout-valider']) $(`#${id}`).disabled = occupe;
  if (occupe) {
    const jauge = creer('progress', { max: 1 });
    if (tache.part !== null) jauge.value = tache.part;
    suivi.replaceChildren(creer('p', { textContent: `${tache.etape}…` }), jauge,
      creer('p', { className: 'discret', textContent: 'L’arbre reste consultable pendant ce temps.' }));
  } else if (tache.phase === 'confirmation') {
    const trancher = (accepter) => agir(() => envoyer('POST', '/api/donnees/confirmer', { accepter }), actualiser);
    suivi.replaceChildren(creer('div', { className: 'question' },
      creer('p', { textContent: 'Plus de 10 % des personnes d’une branche disparaissent : l’export est peut-être incomplet.' }), bilan(tache.bilan),
      creer('div', { className: 'actions' }, creer('button', { type: 'button', className: 'contour', textContent: 'Garder la base actuelle', onclick: () => trancher(false) }),
        creer('button', { type: 'button', className: 'contour', textContent: 'Mettre à jour quand même', onclick: () => trancher(true) }))));
  } else if (tache.phase === 'echec') {
    suivi.replaceChildren(creer('p', { className: 'erreur', textContent: `Mise à jour impossible. ${tache.erreur}. La base en service n’a pas changé.` }));
  } else if (tache.termine) {
    const { action, bilan: lignes, orphelins } = tache.termine;
    suivi.replaceChildren(creer('p', { className: 'reussite', textContent: action === 'construire' ? 'Mise à jour terminée.' : 'Choix appliqués.' }),
      ...(lignes?.length ? [bilan(lignes)] : []), ...(orphelins ? [creer('p', { textContent: `${nombre(orphelins)} choix à vérifier ci-dessous.` })] : []));
  } else suivi.replaceChildren(...(etat.source_erreur ? [creer('p', { className: 'erreur', textContent: etat.source_erreur })] : []));
}
