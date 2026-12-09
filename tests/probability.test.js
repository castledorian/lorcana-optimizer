import test from 'node:test';
import assert from 'node:assert/strict';
import { hypergeometricAtLeast, startingHandProbability } from '../js/core/probability.js';

const close = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} ≉ ${b}`);

test('4 exemplaires dans 60 cartes : ~39,95 % en main de départ', () => {
    close(hypergeometricAtLeast(60, 4, 7, 1), 0.399499626);
});

test('au moins 0 succès vaut toujours 1', () => {
    assert.equal(hypergeometricAtLeast(60, 10, 7, 0), 1);
});

test('aucune carte du groupe donne 0 (et non 100 %)', () => {
    assert.equal(startingHandProbability(60, 0), 0);
});

test('deck de moins de 7 cartes : pas de NaN', () => {
    assert.equal(startingHandProbability(4, 4), 1);
    assert.equal(startingHandProbability(4, 2), 1);
    assert.ok(Number.isFinite(startingHandProbability(3, 1)));
    assert.equal(startingHandProbability(0, 0), 0);
});

test('les probabilités sommées font 1', () => {
    let total = 0;
    for (let k = 0; k <= 7; k++) total += hypergeometricAtLeast(60, 20, 7, k) - hypergeometricAtLeast(60, 20, 7, k + 1);
    close(total, 1);
});

test('toutes les cartes du groupe : probabilité 1', () => {
    close(startingHandProbability(60, 60), 1);
});
