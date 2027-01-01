// Statistiques sans page (donnees/statistiques.ts et decompte.ts) : phrases, colonnes, titres, liste gardée dans l'adresse.
import assert from 'node:assert/strict';
import { enTitre } from '../../page/src/noyau/format.ts';
import { colonnes, ecrireListe, lireListe, titreListe, titreValeurs } from '../../page/src/donnees/decompte.ts';
import { periode } from '../../page/src/donnees/evolution.ts';
import { CARTES, distinguer, expliquer, mesureDe, vueDuGroupe } from '../../page/src/donnees/statistiques.ts';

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
  const de = (titre, nom, population = 'base') => { const c = CARTES.find((x) => x.titre === titre); return expliquer(c, c.vues.find((v) => v.nom === nom) ?? c.vues[0], population); };
  const signes = (titre) => de(titre).reperes.map(([s]) => s);
  assert.deepEqual(['Nombre d’enfants', 'Mortalité avant 5 ans', 'Domaines d’activité', 'Professions'].map(signes), [['trait', 'etendue', 'tirets'], ['trait', 'tirets'], ['voile'], []]);
  assert.deepEqual(['Par couple', 'Fratrie'].map((nom) => [de('Nombre d’enfants', nom).reperes[2][1], de('Nombre d’enfants', nom).lignes.length]), [['Moins de 5 couples', 2], ['Moins de 5 personnes', 3]]);
  assert.deepEqual(['base', 'lignee'].map((p) => de('Mortalité avant 5 ans', '', p).lignes.length), [2, 3]);
  assert.equal(de('Professions').lignes.length, 1);
  assert.deepEqual(de('Prénoms'), { reperes: [], lignes: [] });
});

Deno.test('deux menus : changer de lieu garde le regroupement, s’il existe', () => {
  const { vues } = CARTES.find((c) => c.vues[0].groupe), dire = (...choix) => vueDuGroupe(vues, ...choix).blocs[0].mesure;
  assert.deepEqual([dire('Lieu de décès', 'Départements'), dire('Lieu de naissance', 'Départements'), dire('Lieu de naissance', 'Distance')], ['departements_deces', 'departements_naissance', 'communes_naissance']);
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
  assert.deepEqual([{ cle: 'x' }, {}, { ensemble: 1 }].map((plus) => titreListe({ mesure: 'prenoms', sexe: 'F', ...plus }, 'x').sousTitre), ['Prénom, femmes', 'femmes', 'femmes']);
  assert.equal(mesureDe('noms', true), 'noms');
});
