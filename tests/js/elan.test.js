// Élan de l'arbre (gestes/elan.ts) : vitesse au lâcher, course et arrêt.
import assert from 'node:assert/strict';
import { course, vitesse } from '../../page/src/gestes/elan.ts';

const glisse = (pas, n = 10) => Array.from({ length: n }, (_, k) => [k * 16, k * pas, 0]);  // un point toutes les 16 ms

Deno.test('vitesse : celle de la fin du geste, plafonnée', () => {
  assert.ok(Math.abs(vitesse(glisse(16), 144)[0] - 1) < 1e-9);
  assert.equal(Math.hypot(...vitesse(glisse(1600), 144)), 3);
});

Deno.test('vitesse nulle : doigt arrêté avant de se lever, geste lent, ou trop court pour être mesuré', () => {
  assert.deepEqual(vitesse(glisse(16), 144 + 150), [0, 0]);
  assert.deepEqual(vitesse(glisse(1), 144), [0, 0]);
  assert.deepEqual(vitesse([[0, 0, 0], [1, 500, 0]], 1), [0, 0]);
});

Deno.test('course : part à la vitesse du doigt et ralentit, même raccourcie', () => {
  for (const [limite, attendu] of [[1000, 325], [100, 97.5]]) {
    const { dx, dy, a } = course([1, 0], (x) => x < limite), x = (ms) => dx * a(ms);
    assert.ok(Math.abs(dx - attendu) < 1e-6 && dy === 0);
    assert.equal(x(0), 0);
    assert.ok(Math.abs(x(1) - 1) < 0.02);
    assert.ok(x(200) - x(100) < x(100) - x(0));
    assert.ok(dx - x(5000) < 0.01);
  }
});

Deno.test('pas de course : vitesse nulle, ou nulle part où s’arrêter', () => {
  assert.equal(course([0, 0], () => true), null);
  assert.equal(course([1, 1], () => false), null);
});
