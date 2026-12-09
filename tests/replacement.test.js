import test from 'node:test';
import assert from 'node:assert/strict';
import { suggestReplacements, curveDelta, cardRating, deckInks } from '../js/optimizer/replacement-suggester.js';
import { card, makeDeck } from './helpers.js';

function setup() {
    const pool = [];
    const entries = [];
    for (let i = 0; i < 14; i++) {
        pool.push(card(`Ambre${i}`, { color: 'Amber', cost: 1 + (i % 5), lore: 1 + (i % 2) }));
        entries.push([`Ambre${i}`, 4]);
    }
    const weak = card('Faible', { color: 'Amber', cost: 6, lore: 0, strength: 1, willpower: 1, inkwell: false });
    const strong = card('Fort', { color: 'Amber', cost: 2, lore: 3, strength: 3, willpower: 3 });
    const strong2 = card('Fort2', { color: 'Amber', cost: 5, lore: 3, strength: 5, willpower: 5 });
    const otherInk = card('Rubis', { color: 'Ruby', cost: 1, lore: 4 });
    const banned = card('Bannie', { color: 'Amber', cost: 1, lore: 4, allowedInFormats: { Core: { allowed: false } } });
    const villain = card('Méchant', { color: '', cost: 1, lore: 5 });
    pool.push(weak, strong, strong2, otherInk, banned, villain);
    entries.push(['Faible', 4]);
    const byName = new Map(pool.map(c => [c.fullName, c]));
    return { db: { cards: pool, getCardById: id => byName.get(id) }, deck: makeDeck(entries) };
}

test('propose de remplacer la carte faible par une carte forte des mêmes encres', () => {
    const { db, deck } = setup();
    const s = suggestReplacements(deck, db, { simulations: 100 });
    const swap = s.find(x => x.out === 'Faible');
    assert.ok(swap, JSON.stringify(s.map(x => [x.out, x.in])));
    assert.ok(['Fort', 'Fort2'].includes(swap.in));
    assert.equal(swap.copies, 4);
    assert.ok(swap.simGain > 0);
});

test('ne propose ni autre encre, ni carte bannie, ni carte sans encre', () => {
    const { db, deck } = setup();
    const ins = suggestReplacements(deck, db, { simulations: 0, maxSuggestions: 10 }).map(s => s.in);
    ['Rubis', 'Bannie', 'Méchant'].forEach(n => assert.ok(!ins.includes(n), n));
});

test('les winrates méta influencent la note', () => {
    const c = card('X', { color: 'Amber' });
    assert.ok(cardRating(c, () => 60) > cardRating(c, () => 45));
});

test('la courbe : passer un 7 en 2 améliore un deck trop lourd', () => {
    const heavy = [0, 4, 4, 8, 8, 8, 8, 20];
    assert.ok(curveDelta(heavy, 7, 2) > 0);
    assert.ok(curveDelta(heavy, 2, 7) < 0);
});

test('encres du deck', () => {
    const { db, deck } = setup();
    assert.deepEqual(deckInks(deck, db), ['Amber']);
});
