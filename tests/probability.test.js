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

// ---- Vérification contre un calcul exact en entiers (BigInt) et des valeurs connues ----
function C(n, k) {
    n = BigInt(n); k = BigInt(k);
    if (k < 0n || k > n) return 0n;
    let r = 1n;
    for (let i = 1n; i <= k; i++) r = r * (n - k + i) / i;
    return r;
}
function exactAtLeast(N, K, n, k) {
    let num = 0n;
    for (let i = k; i <= Math.min(K, n); i++) num += C(K, i) * C(N - K, n - i);
    const den = C(N, n);
    return Number(num * 10n ** 30n / den) / 1e30;
}

test('concorde avec le calcul exact sur une grille (decks de 40 à 80, mains de 1 à 20)', () => {
    let checked = 0;
    for (const N of [40, 50, 60, 61, 70, 80]) {
        for (const K of [1, 2, 4, 8, 12, 20, 30]) {
            for (const n of [1, 5, 7, 8, 12, 20]) {
                for (const k of [1, 2, 3, 4]) {
                    const got = hypergeometricAtLeast(N, K, n, k);
                    const want = exactAtLeast(N, K, n, k);
                    assert.ok(Math.abs(got - want) < 1e-12, `N=${N} K=${K} n=${n} k=${k} : ${got} ≠ ${want}`);
                    checked++;
                }
            }
        }
    }
    assert.ok(checked > 1000);
});

test('valeurs de référence connues', () => {
    // 1 - C(56,7)/C(60,7) = 0,3995 : au moins un des 4 exemplaires dans la main de 7
    assert.ok(Math.abs(hypergeometricAtLeast(60, 4, 7, 1) - 0.39949) < 1e-4);
    // Pile ou face tiré parmi 2 cartes dont 1 succès, 1 tirage : 1/2
    assert.equal(hypergeometricAtLeast(2, 1, 1, 1), 0.5);
    // 60 cartes, 1 exemplaire, 7 cartes : 7/60
    assert.ok(Math.abs(hypergeometricAtLeast(60, 1, 7, 1) - 7 / 60) < 1e-12);
    // Tout piocher : certitude
    assert.equal(hypergeometricAtLeast(60, 1, 60, 1), 1);
});

test('croît avec le nombre de cartes piochées et avec le nombre d\'exemplaires', () => {
    for (let n = 1; n < 30; n++) {
        assert.ok(hypergeometricAtLeast(60, 4, n + 1, 1) >= hypergeometricAtLeast(60, 4, n, 1));
    }
    for (let K = 1; K < 30; K++) {
        assert.ok(hypergeometricAtLeast(60, K + 1, 7, 1) >= hypergeometricAtLeast(60, K, 7, 1));
    }
});

test('concorde avec une simulation de tirages (graine fixe, 200 000 mains)', () => {
    let seed = 12345;
    const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    const N = 60, K = 12, n = 7, trials = 200000;
    for (const k of [1, 2, 3]) {
        let hit = 0;
        for (let t = 0; t < trials; t++) {
            const deck = Array.from({ length: N }, (_, i) => i < K);
            let found = 0;
            for (let i = 0; i < n; i++) { // mélange partiel de Fisher-Yates
                const j = i + Math.floor(rnd() * (N - i));
                [deck[i], deck[j]] = [deck[j], deck[i]];
                if (deck[i]) found++;
            }
            if (found >= k) hit++;
        }
        const observed = hit / trials;
        const expected = hypergeometricAtLeast(N, K, n, k);
        // écart-type max d'une proportion sur 200 000 essais : ~0,0011 ; on tolère 5 sigma
        assert.ok(Math.abs(observed - expected) < 0.0055, `k=${k} : simulé ${observed}, calculé ${expected}`);
    }
});
