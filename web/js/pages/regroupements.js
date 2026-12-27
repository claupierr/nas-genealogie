// Écran Regroupements : variantes proposées d'un prénom, d'un nom ou d'un métier. Rien n'est réuni sans accord ; tout se retire.
import { $, $$, creer } from '../noyau/dom.js';
import { envoyer, lire } from '../noyau/api.js';
import { signaler } from '../noyau/message.js';
import { activerOndulations } from '../noyau/mouvement.js';
import { poserPictos } from '../noyau/pictos.js';
import { changerAdresse, lireAdresse, suivreRetour } from '../noyau/adresse.js';
import { enTitre, nombre, pluriel } from '../noyau/format.js';
import { activerReplis } from '../rendu/animation.js';

const MONTREES = 100;
const DOMAINES = ['prenoms', 'noms', 'metiers'];
let lignes = [], decidees = false, montrees = MONTREES, numero = 0;

const domaine = () => { const demande = lireAdresse().get('domaine'); return DOMAINES.includes(demande) ? demande : DOMAINES[0]; };
const visibles = () => lignes.filter((l) => (l.decision !== null) === decidees);
const bouton = (texte, classe, onclick, titre = '') => creer('button', { type: 'button', className: classe, textContent: texte, title: titre, onclick });
const dite = ({ libelle, n }) => [creer('b', { textContent: enTitre(libelle) }), ` (${nombre(n)})`];

function ligne(l) {
  const { variante, vers, decision } = l, decider = (message, d) => envoyerDecisions([d], message);
  if (decision) {
    return creer('li', { className: 'ecriture' }, creer('p', {}, dite(variante), decision === 'reunie' ? [' comptée avec ', ...dite(vers)] : ' gardée séparée'),
      bouton('Retirer', 'contour', () => decider('Décision retirée', { variante: variante.cle })));
  }
  return creer('li', { className: 'ecriture' }, creer('p', {}, dite(variante), ' avec ', dite(vers)),
    bouton('Regrouper', 'plein', () => decider(`${enTitre(variante.libelle)} est comptée avec ${enTitre(vers.libelle)}`, { variante: variante.cle, vers: vers.cle }), `Compter ensemble, sous « ${enTitre(vers.libelle)} »`),
    bouton('Séparer', 'contour', () => decider('Écritures gardées séparées', { variante: variante.cle, vers: null }), 'Ne plus proposer'));
}

function montrer() {
  const liste = visibles(), propositions = lignes.filter((l) => l.decision === null);
  for (const b of $$('[data-domaine]')) b.setAttribute('aria-pressed', b.dataset.domaine === domaine());
  for (const b of $$('[data-decides]')) b.setAttribute('aria-pressed', (b.dataset.decides === '1') === decidees);
  $('#etat').textContent = `${nombre(propositions.length)} à décider`;
  $('#tout-regrouper').hidden = decidees || !propositions.length;
  $('#tout-regrouper').textContent = `Tout regrouper (${nombre(propositions.length)})`;
  $('#ecritures').replaceChildren(...liste.slice(0, montrees).map(ligne));
  if (!liste.length) $('#ecritures').append(creer('li', { className: 'discret', textContent: decidees ? 'Aucune décision.' : 'Plus rien à décider.' }));
  $('#suite').hidden = liste.length <= montrees;
  $('#suite').textContent = `Afficher la suite (${nombre(Math.min(montrees, liste.length))} sur ${nombre(liste.length)})`;
}

async function relire() {
  const n = ++numero, recues = await lire(`/api/regroupements?domaine=${domaine()}`);
  if (n !== numero) return;  // un autre domaine a été choisi entre-temps
  lignes = recues;
  montrer();
}

async function envoyerDecisions(decisions, message) {
  for (const b of $$('#ecritures-carte button')) b.disabled = true;
  try {
    await envoyer('PUT', '/api/regroupements', { domaine: domaine(), decisions });
    await relire();
    signaler(message);
  } catch (erreur) { signaler(erreur.message, true); } finally { for (const b of $$('#ecritures-carte button')) b.disabled = false; }
}

async function changerDomaine() {
  montrees = MONTREES;
  try { await relire(); } catch (erreur) { signaler(erreur.message, true); }
}

for (const b of $$('[data-domaine]')) b.onclick = () => { changerAdresse({ domaine: b.dataset.domaine }); changerDomaine(); };
for (const b of $$('[data-decides]')) b.onclick = () => { decidees = b.dataset.decides === '1'; montrees = MONTREES; montrer(); };
$('#suite').onclick = () => { montrees += MONTREES; montrer(); };
$('#tout-regrouper').onclick = () => {
  const decisions = lignes.filter((l) => l.decision === null).map((l) => ({ variante: l.variante.cle, vers: l.vers.cle }));
  envoyerDecisions(decisions, `${pluriel(decisions.length, 'écriture')} regroupées : elles sont dans « Décidées »`);
};

poserPictos();
activerOndulations();
activerReplis();
suivreRetour(changerDomaine);
changerDomaine();
