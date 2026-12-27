// Panneau de l'écran Carte : derniers déplacements, personnes d'un lieu, parcours d'une personne.
import { $, creer } from '../noyau/dom.js';
import { court, nombre, nomComplet, nomCourt, pluriel, vie } from '../noyau/format.js';
import { teinte } from './branches.js';

const LIGNES_MAX = 100;
const FAITS = { naissance: 'naissance', deces: 'décès', union: 'mariage', enfant: 'naissance d’un enfant', autre: 'autre événement' };

export const ligne = (branche, titre, detail, action) => creer('li', {}, creer('button', { type: 'button', className: 'proche', dataset: { teinte: teinte(branche) }, onclick: action },
  creer('span', { className: 'puce' }), creer('span', {}, creer('b', { textContent: titre }), creer('small', { textContent: detail }))));

// ouvert : demandé par l'utilisateur, donc montré aussi sur téléphone et refermable.
function montrer(titre, sousTitre, lignes, ouvert, plus = null) {
  $('#liste').classList.toggle('ouvert', ouvert);
  $('#fermer-liste').hidden = !ouvert;
  $('#liste h2').textContent = titre;
  $('#sous-titre').textContent = sousTitre;
  $('#liste-contenu').replaceChildren(creer('ul', {}, lignes), ...(plus ? [plus] : []));
}

const enTete = (t, sites) => `${sites[t.de].commune} → ${sites[t.a].commune}, ${court(t.annee, t.signe)}`;

export function montrerTrajets(passes, sites, surPersonne) {
  montrer('Déplacements', `${nombre(passes.length)} retracé${passes.length > 1 ? 's' : ''}, les derniers d’abord`,
    passes.slice(-LIGNES_MAX).reverse().map((t) => ligne(t.personne.branche, nomCourt(t.personne), enTete(t, sites), () => surPersonne(t.personne.ref))), false);
}

// Plusieurs lieux réunis à ce zoom : on choisit d'abord lequel. totaux : événements retenus de chaque lieu (donnees/migrations.js, parLieu).
export function montrerGroupe(groupe, totaux, surLieu) {
  const total = (s) => totaux.get(s.k) ?? 0, sites = groupe.sites.filter(total).sort((a, b) => total(b) - total(a));
  montrer(`${groupe.nom} et alentours`, pluriel(sites.length, 'lieu').replace('lieus', 'lieux'), sites.map((s) => creer('li', {}, creer('button', { type: 'button', className: 'proche', onclick: () => surLieu(s.cle) },
    creer('span', {}, creer('b', { textContent: s.commune }), creer('small', { textContent: [s.departement, pluriel(total(s), 'événement')].filter(Boolean).join(', ') }))))), true);
}

// faits : [{ personne, type, annee, signe }], déjà filtrés.
export function montrerLieu(nom, faits, surPersonne) {
  const parPersonne = [...Map.groupBy(faits, (f) => f.personne)].sort((a, b) => (b[1][0].annee ?? 0) - (a[1][0].annee ?? 0));
  montrer(nom, pluriel(parPersonne.length, 'personne'), parPersonne.slice(0, LIGNES_MAX).map(([p, siens]) => ligne(p.branche, nomComplet(p),
    siens.map((f) => `${FAITS[f.type]} ${court(f.annee, f.signe)}`).join(', '), () => surPersonne(p.ref))), true,
  parPersonne.length > LIGNES_MAX && creer('p', { className: 'discret', textContent: `Et ${nombre(parPersonne.length - LIGNES_MAX)} autres : resserrer la période ou la branche.` }));
}

// La date du départ est inconnue : on ne dit que ce qui est attesté.
export function montrerParcours(personne, etapes, surFiche) {
  montrer(nomComplet(personne), vie(personne), etapes.map((e) => creer('li', { className: 'evenement' }, creer('p', {}, 'Attesté à ', creer('b', { textContent: e.commune })),
    creer('small', { textContent: e.faits.map((f) => `${FAITS[f.type]} ${court(f.annee, f.signe)}`).join(', ') }))), true,
  creer('p', { className: 'actions' }, !etapes.length && creer('span', { className: 'discret', textContent: 'Aucun lieu daté et situé.' }),
    creer('button', { type: 'button', className: 'contour', textContent: 'Voir la fiche', onclick: surFiche })));
}
