import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDeckForInks, buildCandidateDecks, candidatePool, standings, INK_PAIRS } from '../js/optimizer/meta-deck.js';
import { card } from './helpers.js';

function pool() {
    const cards = [];
    for (const [ink, tag] of [['Amber', 'A'], ['Steel', 'S'], ['Ruby', 'R']]) {
        for (let i = 0; i < 20; i++) {
            cards.push(card(`${tag}${i}`, { color: ink, cost: 1 + (i % 7), lore: 1 + (i % 3), strength: 1 + (i % 5), willpower: 1 + (i % 4), inkwell: i % 5 !== 0 }));
        }
    }
    cards.push(card('Bannie', { color: 'Amber', cost: 1, lore: 4, allowedInFormats: { Core: { allowed: false } } }));
    cards.push(card('Rubis seul', { color: 'Ruby', cost: 1, lore: 4 }));
    return cards;
}

test('15 paires d\'encres', () => assert.equal(INK_PAIRS.length, 15));

test('le pool exclut les cartes hors encres et hors Core', () => {
    const names = candidatePool(pool(), ['Amber', 'Steel']).map(c => c.fullName);
    assert.ok(!names.includes('Bannie'));
    assert.ok(!names.includes('Rubis seul'));
    assert.ok(names.includes('A0') && names.includes('S0'));
});

test('un deck candidat a 60 cartes, 4 exemplaires max et assez de cartes encrables', () => {
    const cards = pool();
    const deck = buildDeckForInks(cards, ['Amber', 'Steel']);
    assert.ok(deck);
    const total = deck.entries.reduce((s, e) => s + e.quantity, 0);
    assert.equal(total, 60);
    assert.ok(deck.entries.every(e => e.quantity >= 1 && e.quantity <= 4));
    const byName = new Map(cards.map(c => [c.fullName, c]));
    const inkable = deck.entries.reduce((s, e) => s + (byName.get(e.fullName).inkwell ? e.quantity : 0), 0);
    assert.ok(inkable >= 44, `encrables : ${inkable}`);
    assert.ok(deck.entries.every(e => ['Amber', 'Steel'].includes(byName.get(e.fullName).color)));
});

test('aucun deck si trop peu de cartes pour la paire', () => {
    assert.equal(buildDeckForInks(pool(), ['Emerald', 'Sapphire']), null);
});

test('buildCandidateDecks ne renvoie que des decks complets', () => {
    for (const d of buildCandidateDecks(pool())) assert.equal(d.entries.reduce((s, e) => s + e.quantity, 0), 60);
});

test('standings classe par taux de victoire', () => {
    const wins = [[0, 1, 0], [5, 0, 2], [6, 4, 0]];
    const games = [[0, 6, 6], [6, 0, 6], [6, 6, 0]];
    const r = standings(['a', 'b', 'c'], wins, games);
    assert.deepEqual(r.map(x => x.name), ['c', 'b', 'a']);
    assert.equal(r[0].winrate, 10 / 12);
});

test('mode « modélisées seulement » : aucune carte au texte non modélisé', async () => {
    const { toEngineCard } = await import('../js/engine/cards.js');
    const cards = pool();
    cards.push(card('Texte exotique', { color: 'Amber', cost: 1, lore: 4, fullText: 'Whenever you feel like it, do something unusual.' }));
    const names = candidatePool(cards, ['Amber', 'Steel'], { onlyModelled: true }).map(c => c.fullName);
    assert.ok(!names.includes('Texte exotique'));
    assert.ok(names.includes('A0'));
    const all = candidatePool(cards, ['Amber', 'Steel']).map(c => c.fullName);
    assert.ok(all.includes('Texte exotique'));
    assert.equal(toEngineCard(cards.find(c => c.fullName === 'Texte exotique')).complete, false);
});
