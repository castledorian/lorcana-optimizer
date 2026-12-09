import test from 'node:test';
import assert from 'node:assert/strict';
import { simulateGame, simulateGameFromList, createRng, chooseInkCard, normalizeCard } from '../js/simulation/game-simulator.js';
import { card, makeDB, makeDeck } from './helpers.js';

const avgLore = (list, n = 300, seed = 7) => {
    let total = 0;
    for (let i = 0; i < n; i++) total += simulateGameFromList(list, { rng: createRng(seed + i) }).lore;
    return total / n;
};

test('le lore vient de la carte (régression entry.lore)', () => {
    const lore0 = [{ card: card('A', { lore: 0 }), quantity: 60 }];
    const lore3 = [{ card: card('B', { lore: 3 }), quantity: 60 }];
    assert.equal(avgLore(lore0, 50), 0);
    assert.ok(avgLore(lore3, 50) > 10);
});

test('même graine, même partie', () => {
    const list = [{ card: card('A'), quantity: 30 }, { card: card('B', { cost: 4, lore: 2 }), quantity: 30 }];
    const a = simulateGameFromList(list, { rng: createRng(42) });
    const b = simulateGameFromList(list, { rng: createRng(42) });
    assert.deepEqual(a.metrics.loreByTurn, b.metrics.loreByTurn);
});

test("l'encre augmente d'au plus 1 par tour", () => {
    const list = [{ card: card('A', { cost: 3 }), quantity: 60 }];
    const r = simulateGameFromList(list, { rng: createRng(1), maxTurns: 8 });
    r.metrics.inkByTurn.forEach((ink, t) => assert.ok(ink <= t + 1));
    r.metrics.inkSpentByTurn.forEach((spent, t) => assert.ok(spent <= r.metrics.inkByTurn[t]));
});

test('un deck sans carte encrable ne joue rien', () => {
    const list = [{ card: card('A', { inkwell: false }), quantity: 60 }];
    const r = simulateGameFromList(list, { rng: createRng(3) });
    assert.equal(r.inkwell, 0);
    assert.equal(r.lore, 0);
});

test('actions, objets et lieux sont joués', () => {
    const list = [
        { card: card('Perso'), quantity: 30 },
        { card: card('Action', { type: 'Action', lore: undefined }), quantity: 10 },
        { card: card('Objet', { type: 'Item', lore: undefined }), quantity: 10 },
        { card: card('Lieu', { type: 'Location', lore: 1 }), quantity: 10 }
    ];
    const played = new Map();
    for (let i = 0; i < 100; i++) {
        const r = simulateGameFromList(list, { rng: createRng(i) });
        r.metrics.cardsPlayed.forEach((n, k) => played.set(k, (played.get(k) || 0) + n));
    }
    ['Action', 'Objet', 'Lieu'].forEach(name => assert.ok(played.get(name) > 0, `${name} jamais jouée`));
});

test('les chansons sont chantées gratuitement', () => {
    const song = card('Chanson', { type: 'Action', subtypes: ['Song'], cost: 2, lore: undefined, inkwell: false });
    const list = [{ card: card('Perso', { cost: 2, lore: 1 }), quantity: 50 }, { card: song, quantity: 10 }];
    let sung = 0;
    for (let i = 0; i < 100; i++) {
        sung += simulateGameFromList(list, { rng: createRng(i) }).metrics.songsSung.get('Chanson') || 0;
    }
    assert.ok(sung > 0);
});

test('les pioches des actions sont lues', () => {
    assert.equal(normalizeCard(card('X', { type: 'Action', fullText: 'Draw 2 cards.' })).draws, 2);
    assert.equal(normalizeCard(card('Y', { type: 'Item', fullText: 'Piochez une carte.' })).draws, 1);
});

test("choix de l'encre : garde le personnage jouable, encre le doublon cher", () => {
    const cheap = normalizeCard(card('Petit', { cost: 2, lore: 2 }));
    const big1 = normalizeCard(card('Gros', { cost: 8, lore: 3 }));
    const big2 = normalizeCard(card('Gros', { cost: 8, lore: 3 }));
    assert.equal(chooseInkCard([cheap, big1, big2], 1).fullName, 'Gros');
});

test('simulateGame ignore les cartes inconnues', () => {
    const db = makeDB([card('A')]);
    const deck = makeDeck([['A', 4], ['Inconnue', 4]]);
    assert.doesNotThrow(() => simulateGame(deck, db, { rng: createRng(1) }));
});

import { analyzeDeck } from '../js/analyzers/deck-analyzer.js';
test("l'analyse ne compte pas le séparateur « • » comme une synergie", () => {
    const cards = [];
    for (let i = 0; i < 15; i++) cards.push(card(`S${i}`, { color: 'Amber', subtypesText: 'Storyborn • Héros • Prince', subtypes: undefined }));
    const db = makeDB(cards);
    const deck = makeDeck(cards.map(c => [c.fullName, 4]));
    const a = analyzeDeck(deck, db);
    const types = a.synergies.map(s => s.type);
    assert.ok(!types.includes('•'));
    assert.ok(types.includes('Héros') && types.includes('Prince'));
    assert.ok(Number.isFinite(a.probInkable) && Number.isFinite(a.probEarlyPlay));
});
