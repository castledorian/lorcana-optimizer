import test from 'node:test';
import assert from 'node:assert/strict';
import { buildVariantDeck, optimizeCopies } from '../js/optimizer/copy-optimizer.js';
import { card, makeDB, makeDeck } from './helpers.js';

function sampleDeck() {
    const cards = [];
    const entries = [];
    for (let i = 0; i < 15; i++) {
        const name = `C${i}`;
        cards.push(card(name, { cost: 1 + (i % 6), lore: 1 + (i % 3) }));
        entries.push([name, 4]);
    }
    return { db: makeDB(cards), deck: makeDeck(entries) };
}

test('les variantes gardent 60 cartes sans carte artificielle', () => {
    const { db, deck } = sampleDeck();
    for (let q = 1; q <= 4; q++) {
        const list = buildVariantDeck(deck, 'C0', q, db);
        assert.equal(list.reduce((s, c) => s + c.quantity, 0), 60);
        assert.equal(list.find(c => c.card.fullName === 'C0').quantity, q);
        assert.ok(list.every(c => c.card.fullName.startsWith('C')));
    }
});

test("l'optimiseur ne recommande pas toujours 1 exemplaire", () => {
    const { db, deck } = sampleDeck();
    const results = optimizeCopies(deck, db, 100);
    assert.equal(results.length, 15);
    assert.ok(results.some(r => r.bestQuantity !== 1));
});

test('une carte à 0 lore et coût 7 non encrable est réduite', () => {
    const { db, deck } = sampleDeck();
    const brick = card('Brique', { cost: 7, lore: 0, inkwell: false });
    const db2 = makeDB([...deck.cards.map(c => db.getCardById(c.fullName)), brick]);
    const deck2 = makeDeck([...deck.cards.slice(1).map(c => [c.fullName, c.quantity]), ['Brique', 4]]);
    const r = optimizeCopies(deck2, db2, 200).find(x => x.fullName === 'Brique');
    assert.ok(r.bestQuantity < 4, `attendu < 4, obtenu ${r.bestQuantity}`);
});
