// Statistiques sans page (donnees/statistiques.ts) : phrases, colonnes, titres, liste gardée dans l'adresse.
import assert from 'node:assert/strict';
import { enTitre } from '../../page/src/noyau/format.ts';
import { CARTES, colonnes, distinguer, ecrireListe, expliquer, lireListe, mesureDe, periode, phraseMoitie, titreListe, titreValeurs } from '../../page/src/donnees/statistiques.ts';

Deno.test('en tête de ligne', () => {
  assert.deepEqual(['maçon', 'LEFEBVRE', 'Les Portes-en-Ré', 'épicier'].map(enTitre), ['Maçon', 'Lefebvre', 'Les Portes-en-Ré', 'Épicier']);
});

Deno.test('périodes : celle en cours n’a pas de fin, les vides sont dessinées', () => {
  assert.equal(periode(1750, 2026), '1750 – 1799');
  assert.equal(periode(2000, 2026), 'depuis 2000');
  assert.deepEqual(colonnes([[1700, 3], [1850, 2]]).map((c) => [c.tranche, c.n]), [[1700, 3], [1750, 0], [1800, 0], [1850, 2]]);
  assert.deepEqual(colonnes([]), []);
});

Deno.test('communes de même nom : le département les distingue', () => {
  const l = (libelle, precision) => ({ libelle, precision });
  assert.deepEqual(distinguer([l('Lyon', 'Rhône'), l('Aytré', 'Charente-Maritime'), l('Lyon', 'Yonne')]).map((x) => x.complement), ['Rhône', '', 'Yonne']);
});

Deno.test('explication : les signes du graphe, puis ce que la carte compte', () => {
  const de = (titre, population = 'base') => expliquer(CARTES.find((c) => c.titre === titre), population), signes = (titre) => de(titre).reperes.map(([s]) => s);
  assert.deepEqual(['Enfants par couple', 'Mortalité avant 5 ans', 'Domaines d’activité', 'Professions'].map(signes), [['trait', 'etendue', 'tirets'], ['trait', 'tirets'], ['voile'], []]);
  assert.equal(de('Enfants par couple').reperes[2][1], 'Moins de 5 couples');
  assert.deepEqual(['base', 'lignee'].map((p) => de('Mortalité avant 5 ans', p).lignes.length), [2, 3]);
  assert.deepEqual(de('Prénoms'), { reperes: [], lignes: [] });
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
