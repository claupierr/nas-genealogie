// Panneau d'une personne : résumé (sous l'arbre) et fiche complète. Chaque proche est cliquable.
import { creer } from '../noyau/dom.js';
import { initiales, nomComplet, nomCourt, prenom, vie } from '../noyau/format.js';
import { desaccords, libelle, lieuDit, metiers, ordonner, reunir, role } from '../donnees/evenements.js';
import { nomBranche, teinte } from './branches.js';

export function tete(p) {
  return creer('div', { className: 'identite', dataset: { teinte: teinte(p.branche) } },
    creer('span', { className: 'pastille', textContent: initiales(p) }),
    creer('div', {}, creer('h2', { textContent: nomComplet(p) }), creer('p', { className: 'discret', textContent: vie(p) })));
}

const liste = (elements, separateur) => elements.flatMap((e, k) => (k ? [separateur, e] : [e]));
const proche = (p, surChoix, texte = nomCourt(p)) => creer('button', { type: 'button', className: 'lien', textContent: texte, title: `${nomComplet(p)}, ${vie(p)}`,
  onclick: () => surChoix(p.ref) });

// Deux fichiers peuvent donner au même enfant un parent commun et un autre qui diffère : le parent commun n'est montré qu'une fois.
function parentsDe(fiche) {
  const tous = fiche.parents.flatMap((c) => [c.pere, c.mere].filter(Boolean).map((p) => ({ p, filiation: c.filiation })));
  return tous.filter(({ p }, k) => tous.findIndex((t) => t.p.ref === p.ref) === k);
}

export function resume(fiche, surChoix) {
  const parents = parentsDe(fiche).map(({ p }) => p);
  const conjoints = fiche.unions.map((u) => u.conjoint).filter(Boolean);
  const enfants = fiche.unions.flatMap((u) => u.enfants);
  const ligne = (titre, contenu) => [creer('dt', { textContent: titre }), creer('dd', {}, contenu)];
  return creer('dl', { className: 'resume' },
    ligne('Parents', parents.length ? liste(parents.map((p) => proche(p, surChoix)), ' et ') : 'Inconnus'),
    ligne(conjoints.length > 1 ? 'Unions' : 'Union', conjoints.length ? liste(conjoints.map((p) => proche(p, surChoix)), ', ') : 'Aucune connue'),
    ligne('Enfants', enfants.length ? liste(enfants.map((p) => proche(p, surChoix, prenom(p))), ', ') : 'Aucun connu'),
    ligne('Métier', metiers(fiche.evenements).join(', ') || 'Inconnu'));
}

const section = (titre, ...contenu) => creer('section', {}, creer('h3', { textContent: titre }), ...contenu);
const origine = (fichiers, plusieurs) => plusieurs && creer('span', { className: 'origine' },
  fichiers.map((f) => creer('span', { className: 'puce', dataset: { teinte: teinte(f) }, title: `Fichier de la branche ${nomBranche(f)}` })));

function lignePersonne(p, surChoix, precision = '') {
  return creer('li', {}, creer('button', { type: 'button', className: 'proche', dataset: { teinte: teinte(p.branche) }, onclick: () => surChoix(p.ref) },
    creer('span', { className: 'puce' }),
    creer('span', {}, creer('b', { textContent: nomComplet(p) }), creer('small', { textContent: [vie(p), precision].filter(Boolean).join(' · ') }))));
}

function evenement(e, fiche, surChoix) {
  const union = e.couple && fiche.unions.find((u) => u.id === e.couple);
  const ages = Object.entries(e.ages).map(([qui, age]) => `${qui === 'mari' ? 'époux : ' : qui === 'femme' ? 'épouse : ' : ''}${/^\d+$/.test(age) ? `${age} ans` : age}`);
  const details = [e.valeur && e.type !== 'OCCU' ? e.valeur : '', e.cause && `cause : ${e.cause}`, e.heure && `à ${e.heure}`, ages.length && ages.join(', ')].filter(Boolean);
  return creer('li', { className: 'evenement' },
    creer('p', {}, creer('b', { textContent: libelle(e) }), union?.conjoint && [' avec ', proche(union.conjoint, surChoix)], origine(e.fichiers, fiche.fiches.length > 1)),
    creer('p', { textContent: [e.date, lieuDit(e.lieu)].filter(Boolean).join(', ') || 'date et lieu inconnus' }),
    details.length > 0 && creer('p', { className: 'discret', textContent: details.join(' · ') }),
    e.temoins.length > 0 && creer('p', { className: 'discret' }, liste(e.temoins.map((t) => creer('span', {}, `${role(t.role)} : `,
      t.personne ? proche(t.personne, surChoix) : 'personne non reliée', t.note && ` (${t.note})`)), ', ')),
    e.notes.map((n) => creer('p', { className: 'note', textContent: n })),
    e.sources.length > 0 && creer('details', {}, creer('summary', { textContent: e.sources.length > 1 ? `${e.sources.length} sources` : 'Source' }),
      e.sources.map((s) => creer('p', { className: 'discret', textContent: s }))));
}

// surValeur(champ, fichier) : valeur à afficher quand les fichiers se contredisent.
export function ficheComplete(fiche, { surChoix, surValeur }) {
  const evenements = ordonner(reunir(fiche.evenements));
  const conflits = desaccords(fiche);
  const autresNoms = [...new Set(fiche.fiches.flatMap((f) => [f.surnom && `dit(e) ${f.surnom}`, ...f.autres_noms]).filter(Boolean))];
  const filiation = [...new Set(fiche.fiches.map((f) => f.filiation).filter(Boolean))];
  const notes = [...new Set(fiche.fiches.flatMap((f) => f.notes))], sources = [...new Set(fiche.fiches.flatMap((f) => f.sources))];
  const divers = fiche.fiches.flatMap((f) => f.divers);
  return creer('div', { className: 'fiche' },
    autresNoms.length > 0 && creer('p', { textContent: `Autres noms : ${autresNoms.join(', ')}` }),
    filiation.length > 0 && creer('p', { textContent: `Filiation : ${filiation.join(', ')}` }),
    conflits.length > 0 && section('Les fichiers se contredisent', conflits.map((c) => creer('div', { className: 'desaccord' },
      creer('p', { className: 'discret', textContent: c.libelle }),
      c.valeurs.map((v) => creer('label', { dataset: { teinte: teinte(v.fichier) } },
        creer('input', { type: 'radio', name: `valeur-${c.champ}`, checked: v.affichee, onchange: () => surValeur(c.champ, v.fichier) }),
        creer('span', { className: 'puce' }), creer('span', { textContent: `${v.texte} (${nomBranche(v.fichier)})` })))))),
    evenements.length > 0 && section('Événements', creer('ul', {}, evenements.filter((e) => e.type !== 'OCCU').map((e) => evenement(e, fiche, surChoix)))),
    metiers(fiche.evenements).length > 0 && section('Profession', creer('p', { textContent: metiers(fiche.evenements).join(', ') })),
    fiche.parents.length > 0 && section('Parents', creer('ul', {}, parentsDe(fiche).map(({ p, filiation: f }) => lignePersonne(p, surChoix, f && `enfant ${f}`)))),
    fiche.unions.map((u) => section(u.conjoint ? `Union avec ${nomCourt(u.conjoint)}` : 'Autre parent inconnu', creer('ul', {},
      u.conjoint && lignePersonne(u.conjoint, surChoix), u.enfants.length > 0 && creer('li', { className: 'discret', textContent: u.enfants.length > 1 ? `${u.enfants.length} enfants` : '1 enfant' }),
      u.enfants.map((e) => lignePersonne(e, surChoix, e.filiation && `enfant ${e.filiation}`))))),
    fiche.fratrie.length > 0 && section('Frères et sœurs', creer('ul', {}, fiche.fratrie.map((p) => lignePersonne(p, surChoix)))),
    notes.length > 0 && section('Notes', notes.map((n) => creer('p', { className: 'note', textContent: n }))),
    sources.length > 0 && section('Sources', sources.map((s) => creer('p', { textContent: s }))),
    section('Fichier d’origine', fiche.fiches.map((f) => creer('p', { dataset: { teinte: teinte(f.fichier) } },
      creer('span', { className: 'puce' }), ` ${nomBranche(f.fichier)}, fiche ${f.xref} : ${f.prenoms} ${f.nom}`)),
    divers.length > 0 && creer('details', {}, creer('summary', { textContent: 'Autres étiquettes du logiciel' }),
      divers.map((d) => creer('p', { className: 'discret', textContent: `${d.etiquette} : ${d.valeur}` })))));
}
