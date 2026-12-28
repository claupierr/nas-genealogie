// Frise de la période (donnees/periode.ts).
import assert from 'node:assert/strict';
import { choixBarre, deplacer, ecrire, etendue, libelle, lireEchelle, part, premiereRonde, restreindre, viser } from '../../page/src/donnees/periode.ts';

const ANNEES = { ancienne: 1550, derniere: 2026 }, LIBRE = { de: null, a: null };
const TOUT = lireEchelle(LIBRE, ANNEES), SIECLES = lireEchelle({ de: 1700, a: 1850 }, ANNEES);

Deno.test('barre : deux menus de 50 en 50 ans, chacun arrêté par l’autre', () => {
  assert.deepEqual([premiereRonde(1587, 2026), premiereRonde(1550, 2026), premiereRonde(2026, 2026)], [1550, 1550, 2000]);
  const { de, a } = choixBarre({ de: 1700, a: 1850 }, ANNEES);
  assert.deepEqual([de[0], de.at(-1), a[0], a.at(-1)], [[null, '1550 (tout)'], [1800, '1800'], [1750, '1750'], [null, 'Aujourd’hui']]);
  assert.deepEqual([TOUT.min, TOUT.max, SIECLES.min, SIECLES.max], [1550, 2026, 1700, 1850]);
});

Deno.test('étendue : bouts de la piste, adresse écrite à la main', () => {
  assert.deepEqual(etendue(LIBRE, TOUT), [1550, 2026]);
  assert.deepEqual(etendue({ de: 1500, a: 3000 }, TOUT), [1550, 2026]);
  assert.deepEqual(etendue({ de: 1900, a: 1800 }, TOUT), [1900, 1900]);
  assert.deepEqual([part(1550, TOUT), part(1500, TOUT), part(2026, TOUT)], [0, 0, 1]);
});

Deno.test('restreindre : la période garde ce qui tient dans la barre, sinon toute la barre', () => {
  assert.deepEqual(restreindre({ de: 1750, a: 1900 }, SIECLES), { de: 1750, a: 1850 });
  assert.deepEqual(restreindre(LIBRE, SIECLES), { de: 1700, a: 1850 });
  assert.deepEqual(restreindre({ de: 1900, a: null }, SIECLES), { de: 1700, a: 1850 });
  assert.deepEqual(restreindre({ de: 1500, a: 1600 }, TOUT), { de: 1500, a: 1600 });  // sans limite, plus ancien que la piste convient
  assert.deepEqual(restreindre({ de: 1600, a: 1650 }, lireEchelle({ de: 1700, a: null }, ANNEES)), { de: 1700, a: null });
});

Deno.test('déplacer : une borne s’arrête à l’autre, la plage garde sa durée ; au bout, une barre sans limite n’en met pas', () => {
  const p = { de: 1750, a: 1850 };
  assert.deepEqual(deplacer('de', p, 20, TOUT), { de: 1770, a: 1850 });
  assert.deepEqual(deplacer('de', p, 500, TOUT), { de: 1850, a: 1850 });
  assert.deepEqual(deplacer('de', p, -Infinity, TOUT), { de: null, a: 1850 });
  assert.deepEqual(deplacer('de', p, -Infinity, SIECLES), { de: 1700, a: 1850 });
  assert.deepEqual(deplacer('a', p, -500, TOUT), { de: 1750, a: 1750 });
  assert.deepEqual(deplacer('a', LIBRE, -26, TOUT), { de: null, a: 2000 });
  assert.deepEqual(deplacer('plage', p, -30, TOUT), { de: 1720, a: 1820 });
  assert.deepEqual(deplacer('plage', p, Infinity, TOUT), { de: 1926, a: null });
  assert.deepEqual(deplacer('plage', LIBRE, 50, TOUT), LIBRE);
});

Deno.test('écrire une année : ramenée dans la barre ; si les bornes se croisent, l’autre suit', () => {
  const p = { de: 1750, a: 1850 };
  assert.deepEqual(ecrire('de', 1900, p, TOUT), { de: 1900, a: 1900 });
  assert.deepEqual(ecrire('a', 1700, p, TOUT), { de: 1700, a: 1700 });
  assert.deepEqual(ecrire('de', null, p, TOUT), { de: null, a: 1850 });
  assert.deepEqual([ecrire('de', null, p, SIECLES), ecrire('de', 1500, p, SIECLES)], [{ de: 1700, a: 1850 }, { de: 1700, a: 1850 }]);
});

Deno.test('viser : poignées à l’extérieur, une plage courte se saisit toujours', () => {
  assert.deepEqual([50, 105, 150, 195, 250].map((x) => viser(x, 100, 200, 14)), ['de', 'de', 'plage', 'a', 'a']);
  assert.deepEqual([99, 106, 113].map((x) => viser(x, 100, 112, 14)), ['de', 'plage', 'a']);
  assert.deepEqual([99, 101].map((x) => viser(x, 100, 100, 14)), ['de', 'a']);
});

Deno.test('libellé de la période', () => {
  assert.deepEqual([LIBRE, { de: 1750, a: null }, { de: null, a: 1850 }, { de: 1750, a: 1850 }, { de: 1850, a: 1850 }].map(libelle),
    ['Toutes les années', 'Depuis 1750', 'Jusqu’à 1850', '1750 – 1850', '1850']);
});
