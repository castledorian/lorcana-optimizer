import test from 'node:test';
import assert from 'node:assert/strict';
import { isGoodHand, mulligan, simulateHands, cardsSeen, drawByTurn, drawTable } from '../js/lab/hands.js';

const c = (cost, inkwell = true) => ({ cost, inkwell });

test('isGoodHand : 2 encrables et 2 cartes de coût ≤ 3', () => {
    assert.equal(isGoodHand([c(1), c(2), c(6, false), c(7, false), c(8, false), c(9, false), c(9, false)]), true);
    assert.equal(isGoodHand([c(6), c(7), c(8), c(9), c(9), c(9), c(9)]), false);       // pas de carte bon marché
    assert.equal(isGoodHand([c(1, false), c(2, false), c(1, false), c(5), c(5, false), c(6, false), c(7, false)]), false);   // 1 seule encrable
});

test('mulligan remet les cartes chères et garde la taille de la main', () => {
    const hand = [c(1), c(2), c(3), c(8), c(9), c(2), c(1)];
    const rest = Array.from({ length: 20 }, () => c(2));
    const r = mulligan(hand, rest, () => 0.5);
    assert.equal(r.hand.length, 7);
    assert.ok(r.hand.every(x => x.cost < 5));
    assert.equal(r.deck.length, 20);
});

test('simulateHands : un paquet idéal donne toujours une bonne main, un paquet de cartes chères jamais', () => {
    const ideal = simulateHands(Array.from({ length: 60 }, () => c(2)), { trials: 200 });
    assert.equal(ideal.good, 1);
    const bad = simulateHands(Array.from({ length: 60 }, () => c(8, false)), { trials: 200 });
    assert.equal(bad.good, 0);
});

test('le mulligan améliore (ou conserve) le taux de bonnes mains', () => {
    const cards = [...Array.from({ length: 30 }, () => c(2)), ...Array.from({ length: 30 }, () => c(7, false))];
    const withM = simulateHands(cards, { trials: 4000, useMulligan: true });
    const without = simulateHands(cards, { trials: 4000, useMulligan: false });
    assert.ok(withM.good >= without.good - 0.02);
    assert.ok(withM.mulliganRate > 0);
});

test('drawByTurn : plus de cartes vues avec la pioche et croissance par tour', () => {
    assert.equal(cardsSeen(1, true), 7); assert.equal(cardsSeen(1, false), 8);
    const a = drawByTurn(60, 4, 1), b = drawByTurn(60, 4, 5);
    assert.ok(b > a);
    assert.ok(drawByTurn(60, 4, 3, { onPlay: false }) > drawByTurn(60, 4, 3, { onPlay: true }));
    assert.ok(Math.abs(a - 0.3996) < 0.01);   // 1 − C(56,7)/C(60,7) ≈ 0,40
});

test('drawTable', () => {
    const t = drawTable([{ fullName: 'A', quantity: 4 }, { fullName: 'B', quantity: 56 }], { maxTurn: 3 });
    assert.equal(t[0].byTurn.length, 3);
    assert.ok(t[0].byTurn[2] > t[0].byTurn[0]);
    assert.equal(t[1].byTurn[0], 1);
});
