// Bloc Compte rendu : ce qui a été lu dans chaque fichier, jonction des branches, incohérences à corriger dans le logiciel.
import { $, creer } from '../../noyau/dom.js';
import { lire } from '../../noyau/api.js';
import { dateHeure, nombre, nomComplet, pluriel } from '../../noyau/format.js';

const versFiche = (p) => creer('a', { href: `./?personne=${encodeURIComponent(p.ref)}&fiche=1`, textContent: nomComplet(p) });

export async function afficherRapport() {
  const donnees = await lire('/api/donnees');
  $('#rapport').hidden = false;
  $('#revenir').hidden = !donnees.precedente;
  $('#date').textContent = `Dernier rafraîchissement : ${dateHeure(donnees.date)}`;
  const types = Map.groupBy(donnees.anomalies, (a) => a.type);
  $('#contenu-rapport').replaceChildren(
    creer('p', {}, creer('b', { textContent: pluriel(donnees.personnes, 'personne') }), ' une fois les fusions appliquées. ',
      ...(donnees.jonction ? ['Les branches se rejoignent par ', versFiche(donnees.jonction[0]), ' et ', versFiche(donnees.jonction[1]), '.']
        : donnees.fichiers.length > 1 ? ['Les branches ne sont pas encore réunies par un couple commun.'] : [])),
    ...donnees.fichiers.map((f) => creer('div', { className: 'compte-rendu' },
      creer('p', {}, creer('b', { textContent: f.nom })),
      creer('p', { textContent: `${pluriel(f.personnes, 'personne')}, ${pluriel(f.unions, 'union')}` }),
      creer('p', { className: 'discret', textContent: `${f.logiciel || 'logiciel inconnu'}, GEDCOM ${f.version || 'sans version'}, ${f.encodage}` }),
      f.avertissements.map((a) => creer('p', { className: 'avis', textContent: a })),
      f.etiquettes.length > 0 && creer('details', {}, creer('summary', { textContent: `${pluriel(f.etiquettes.length, 'étiquette')} sans usage, gardée${f.etiquettes.length > 1 ? 's' : ''} telle${f.etiquettes.length > 1 ? 's' : ''} quelle${f.etiquettes.length > 1 ? 's' : ''}` }),
        creer('ul', { className: 'etiquettes' }, f.etiquettes.map(([nom, n]) => creer('li', { textContent: `${nom} : ${nombre(n)}` })))))),
    ...[...types].map(([type, liste]) => creer('details', {}, creer('summary', { textContent: `${type} : ${nombre(liste.length)}` }),
      creer('ul', {}, liste.map((a) => creer('li', {}, versFiche(a), ` (${a.detail})`))))));
}
