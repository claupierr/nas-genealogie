// Statistiques sans page (donnees/statistiques.js) : phrases, colonnes, titres, liste gardée dans l'adresse.
import assert from 'node:assert/strict';
import { enTitre } from '../../web/js/noyau/format.js';
import { CARTES, colonnes, distinguer, ecrireListe, lireListe, mesureDe, periode, phraseMoitie, titreListe, titreValeurs } from '../../web/js/donnees/statistiques.js';

Deno.test('en tête de ligne', () => {
  assert.deepEqual(['maçon', 'LEFEBVRE', 'Les Portes-en-Ré', 'épicier'].map(enTitre), ['Maçon', 'Lefebvre', 'Les Portes-en-Ré', 'Épicier']);
});

Deno.test('périodes : celle en cours n’a pas de fin, les vides sont dessinées', () => {
  assert.equal(periode(1775, 2026), '1775 – 1799');
  assert.equal(periode(2025, 2026), 'depuis 2025');
  assert.deepEqual(colonnes([[1700, [1, 2]], [1775, [3, 0]]]).map((c) => [c.tranche, c.n.length]), [[1700, 2], [1725, 0], [1750, 0], [1775, 2]]);
  assert.deepEqual(colonnes([]), []);
});

Deno.test('communes de même nom : le département les distingue', () => {
  const l = (libelle, precision) => ({ libelle, precision });
  assert.deepEqual(distinguer([l('Lyon', 'Rhône'), l('Aytré', 'Charente-Maritime'), l('Lyon', 'Yonne')]).map((x) => x.complement), ['Rhône', '', 'Yonne']);
});

Deno.test('moitié : par sexe si les deux sont connus', () => {
  const mots = { tous: 'avaient', suite: 'ans' };
  assert.equal(phraseMoitie({ F: 24, M: 26, tous: 25 }, mots), 'La moitié des femmes avaient au moins 24 ans, la moitié des hommes au moins 26 ans.');
  assert.equal(phraseMoitie({ F: 24, tous: 24 }, mots), 'La moitié avaient au moins 24 ans.');
  assert.equal(phraseMoitie({}, mots), '');
});

Deno.test('liste : relue telle qu’écrite, même avec des caractères réservés', () => {
  const criteres = { mesure: 'communes_naissance', cle: 'arras|62000|pas de calais & co|france', tranche: '1700' };
  assert.deepEqual(lireListe(ecrireListe({ ...criteres, sexe: undefined, commune: null })), criteres);
  assert.equal(lireListe(null), null);
});

Deno.test('chaque mesure des cartes a ses titres', () => {
  for (const { mesure } of CARTES.flatMap((c) => c.vues).flatMap((v) => v.blocs)) for (const nom of [mesure, mesureDe(mesure, true)]) {
    assert.ok(titreListe({ mesure: nom }).titre && titreListe({ mesure: nom, ensemble: 1 }).titre && titreValeurs(nom), nom);
    assert.equal(titreListe({ mesure: nom, cle: 'x', sexe: 'F' }, 'marie').titre, 'Marie');
  }
  assert.equal(mesureDe('noms', true), 'noms');
});
