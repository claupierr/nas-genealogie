// Frise de la période (donnees/periode.js).
import assert from 'node:assert/strict';
import { deplacer, ecrire, etendue, libelle, part, viser } from '../../web/js/donnees/periode.js';

const ECHELLE = [1580, 2026], LIBRE = { de: null, a: null };

Deno.test('étendue : bouts de la piste sans limite, adresse écrite à la main', () => {
  assert.deepEqual(etendue(LIBRE, ECHELLE), [1580, 2026]);
  assert.deepEqual(etendue({ de: 1500, a: 3000 }, ECHELLE), [1580, 2026]);
  assert.deepEqual(etendue({ de: 1900, a: 1800 }, ECHELLE), [1900, 1900]);
  assert.deepEqual([part(1580, ECHELLE), part(1500, ECHELLE), part(2026, ECHELLE)], [0, 0, 1]);
});

Deno.test('déplacer : une borne s’arrête à l’autre, la plage garde sa durée', () => {
  const p = { de: 1750, a: 1850 };
  assert.deepEqual(deplacer('de', p, 20, ECHELLE), { de: 1770, a: 1850 });
  assert.deepEqual(deplacer('de', p, 500, ECHELLE), { de: 1850, a: 1850 });
  assert.deepEqual(deplacer('de', p, -Infinity, ECHELLE), { de: null, a: 1850 });
  assert.deepEqual(deplacer('a', p, -500, ECHELLE), { de: 1750, a: 1750 });
  assert.deepEqual(deplacer('a', LIBRE, -26, ECHELLE), { de: null, a: 2000 });
  assert.deepEqual(deplacer('plage', p, -30, ECHELLE), { de: 1720, a: 1820 });
  assert.deepEqual(deplacer('plage', p, Infinity, ECHELLE), { de: 1926, a: null });
  assert.deepEqual(deplacer('plage', LIBRE, 50, ECHELLE), LIBRE);
});

Deno.test('écrire une année : si les bornes se croisent, l’autre suit', () => {
  assert.deepEqual(ecrire('de', 1900, { de: 1750, a: 1850 }), { de: 1900, a: 1900 });
  assert.deepEqual(ecrire('a', 1700, { de: 1750, a: 1850 }), { de: 1700, a: 1700 });
  assert.deepEqual(ecrire('de', null, { de: 1750, a: 1850 }), { de: null, a: 1850 });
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
