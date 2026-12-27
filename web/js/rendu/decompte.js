// Panneau ouvert par un nombre : personnes comptées (avec leur évolution), ou toutes les valeurs d'une mesure. Le reste se charge à la demande.
import { $, creer } from '../noyau/dom.js';
import { lire } from '../noyau/api.js';
import { signaler } from '../noyau/message.js';
import { court, enTitre, nombre, nomComplet, pluriel, vie } from '../noyau/format.js';
import { periode, somme, titreListe, titreValeurs } from '../donnees/statistiques.js';
import { histogramme, ligneBarre } from './barres.js';
import { nomBranche } from './branches.js';
import { ligne } from './liste.js';

const requete = (filtres, criteres) => new URLSearchParams({ ...filtres, ...criteres });

// Lignes déjà reçues, puis un bouton pour la suite. suite(debut) rend la réponse suivante.
function paginer(ul, reponse, enLigne, suite) {
  ul.append(...reponse.lignes.map(enLigne));
  if (ul.childElementCount >= reponse.total) return [];
  const bouton = creer('button', { type: 'button', className: 'contour suite-liste' });
  const dire = () => { bouton.textContent = `Afficher la suite (${nombre(ul.childElementCount)} sur ${nombre(reponse.total)})`; };
  bouton.onclick = async () => {
    bouton.disabled = true;
    try {
      ul.append(...(await suite(ul.childElementCount)).lignes.map(enLigne));
      if (ul.childElementCount >= reponse.total) bouton.remove(); else dire();
    } catch (erreur) { signaler(erreur.message, true); } finally { bouton.disabled = false; }
  };
  dire();
  return [bouton];
}

function montrer(titre, sousTitre, ...contenu) {
  $('#liste').hidden = false;
  $('#liste h2').textContent = titre;
  $('#sous-titre').textContent = sousTitre;
  $('#liste-contenu').replaceChildren(...contenu.flat().filter(Boolean));
  $('#liste-contenu').scrollTop = 0;
}

// changer(criteres) : la même liste, resserrée ou élargie.
export async function montrerPersonnes(criteres, filtres, { changer, surPersonne }) {
  const chemin = (plus) => lire(`/api/statistiques/liste?${requete(filtres, { ...criteres, ...plus })}`), reponse = await chemin({});
  return () => {
    const personne = (valeurs) => Object.fromEntries(reponse.champs_personne.map((c, k) => [c, valeurs[k]]));
    const enLigne = (membres) => creer('li', { className: membres.length > 1 ? 'couple' : '' }, membres.map(personne).map((p) => ligne(p.branche, nomComplet(p), vie(p), () => surPersonne(p.ref)).firstChild));
    const tranche = criteres.tranche === undefined ? null : Number(criteres.tranche), auDeces = /deces|distances/.test(criteres.mesure), unite = criteres.mesure === 'enfants' ? 'couple' : 'personne';
    const { titre, sousTitre } = titreListe(criteres, reponse.libelle), datees = somme(reponse.evolution.map(([, n]) => somme(n))), ul = creer('ul', { className: 'comptees' });
    const restriction = (texte, cle) => creer('button', { type: 'button', className: 'jeton', title: 'Retirer cette restriction', onclick: () => changer({ [cle]: undefined }) }, texte, ' ×');
    const maximum = Math.max(...(reponse.communes ?? []).map((c) => somme(c.n)));
    montrer(titre, [pluriel(reponse.total, unite), sousTitre, criteres.branche && nomBranche(Number(criteres.branche)), reponse.precision].filter(Boolean).join(' · '),
      (tranche !== null || criteres.commune) && creer('p', { className: 'restrictions' }, tranche !== null && restriction(periode(tranche), 'tranche'), criteres.commune && restriction(reponse.commune, 'commune')),
      reponse.variantes?.length > 0 && creer('p', { className: 'discret', textContent: `Avec ${reponse.variantes.map(enTitre).join(', ')}.` }),
      reponse.evolution.length > 0 && [creer('h3', { textContent: auDeces ? 'Par année de décès' : unite === 'couple' ? 'Par année de naissance du père, à défaut de la mère' : 'Par année de naissance' }), histogramme(reponse.evolution, reponse.branches, tranche, (t) => changer({ tranche: t ?? undefined })),
        creer('p', { className: 'discret', textContent: `Une colonne pour 25 ans. ${pluriel(datees, unite)} avec une date connue.` })],
      reponse.communes?.length > 0 && !criteres.commune && [creer('h3', { textContent: 'Communes de naissance' }),
        creer('ul', {}, reponse.communes.map((c) => ligneBarre(c, reponse.branches, maximum, '', () => changer({ commune: c.cle }))))],
      creer('h3', { textContent: enTitre(`${unite}s`) }), ul, paginer(ul, reponse, enLigne, (debut) => chemin({ debut })));
  };
}

export async function montrerValeurs({ valeurs: mesure, tri = 'nombre' }, filtres, { ouvrir }) {
  let q = '', attente;
  const chemin = (debut) => lire(`/api/statistiques/valeurs?${requete(filtres, { mesure, tri, q, debut })}`), premiere = await chemin(0);
  return (branches) => {
    const ul = creer('ul', {}), suite = creer('div', {}), champ = creer('input', { type: 'search', placeholder: 'Chercher', ariaLabel: 'Chercher dans la liste', autocomplete: 'off', maxLength: 60 });
    const remplir = (reponse) => {
      const maximum = Math.max(...reponse.lignes.map((l) => somme(l.n)), 1);
      ul.replaceChildren();
      $('#sous-titre').textContent = nombre(reponse.total) + (reponse.total > 1 ? ' différents' : ' seul');
      suite.replaceChildren(...paginer(ul, reponse, (l) => ligneBarre(l, branches, maximum, [l.precision, l.depuis && `dès ${court(...l.depuis)}`].filter(Boolean).join(', '), () => ouvrir({ mesure, cle: l.cle })), chemin));
    };
    champ.oninput = () => {
      clearTimeout(attente);
      attente = setTimeout(async () => {
        q = champ.value.trim();
        try {
          const reponse = await chemin(0);
          if (q === champ.value.trim()) remplir(reponse);  // sinon, une frappe plus récente
        } catch (erreur) { signaler(erreur.message, true); }
      }, 150);
    };
    montrer(titreValeurs(mesure), '', champ, ul, suite);
    remplir(premiere);
  };
}
