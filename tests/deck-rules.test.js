import test from 'node:test';
import assert from 'node:assert/strict';
import { copyLimit } from '../js/core/deck-rules.js';
import { cardInks, cardType } from '../js/core/card-fields.js';
import { filterPool } from '../js/core/pool-filter.js';
import Deck from '../js/core/deck.js';
import { buildDeckForInks, rankWithFinal, standings } from '../js/optimizer/meta-deck.js';
import { optimizeCopies } from '../js/optimizer/copy-optimizer.js';
import { suggestReplacements } from '../js/optimizer/replacement-suggester.js';
import { analyzeDeck } from '../js/analyzers/deck-analyzer.js';
import { buildPayload } from '../js/analyzers/run.js';
import { runTask } from '../js/analyzers/tasks.js';
import { playJobs, runTournament, simulateMatches, summarize } from '../js/engine/simulate.js';
import { playMatch } from '../js/engine/match.js';
import { toEngineCard } from '../js/engine/cards.js';
import { card, makeDB, makeDeck } from './helpers.js';

test('limite d\'exemplaires : 4 par défaut, exceptions de la base respectées', () => {
    assert.equal(copyLimit(card('a')), 4);
    assert.equal(copyLimit(card('a', { maxCopiesInDeck: 2 })), 2);
    assert.equal(copyLimit(card('a', { maxCopiesInDeck: 99 })), 99);
    assert.equal(copyLimit(card('a', { maxCopiesInDeck: null })), 99);
});

test('le deck ne dépasse jamais la limite, même en un seul ajout', () => {
    const d = new Deck();
    assert.equal(d.addCard('a', 10), 4);
    assert.equal(d.addCard('a'), 0);
    assert.equal(d.addCard('pantoufle', 4, 2), 2);
    assert.equal(d.getQuantity('pantoufle'), 2);
    d.removeOne('pantoufle'); d.removeOne('pantoufle');
    assert.equal(d.getQuantity('pantoufle'), 0);
    assert.equal(d.cards.length, 1);
});

test('types et encres reconnus dans les quatre langues', () => {
    for (const t of ['Character', 'Personnage', 'Charakter', 'Personaggio']) assert.equal(cardType({ type: t }), 'Character');
    for (const t of ['Action', 'Aktion', 'Azione', 'Action - Chanson']) assert.equal(cardType({ type: t }), 'Action');
    assert.deepEqual(cardInks({ color: 'Ambre-Acier' }), ['Amber', 'Steel']);
    assert.deepEqual(cardInks({ color: 'Bernstein-Stahl' }), ['Amber', 'Steel']);
    assert.deepEqual(cardInks({ color: 'Ametista' }), ['Amethyst']);
});

test('l\'analyse compte les personnages en allemand et en italien', () => {
    for (const type of ['Charakter', 'Personaggio']) {
        const db = makeDB([card('a', { type })]);
        assert.equal(analyzeDeck(makeDeck([['a', 4]]), db).types.Personnage, 4);
    }
});

test('filtres du Deck Builder : encres, coût, encrables, recherche sans accents', () => {
    const cards = [
        card('Libérée', { color: 'Ambre', cost: 2, inkwell: true }),
        card('Bicolore', { color: 'Ambre-Rubis', cost: 9, inkwell: false }),
        card('Rubis', { color: 'Rubis', cost: 7, inkwell: true })
    ].map(c => ({ ...c, searchText: c.fullName.toLowerCase() }));
    const names = f => filterPool(cards, f).map(c => c.fullName);
    assert.deepEqual(names({ query: 'liberee' }), ['Libérée']);
    assert.deepEqual(names({ inks: new Set(['Amber']) }), ['Libérée']);
    assert.deepEqual(names({ inks: new Set(['Amber', 'Ruby']) }), ['Libérée', 'Bicolore', 'Rubis']);
    assert.deepEqual(names({ costs: new Set([7]) }), ['Bicolore', 'Rubis']);
    assert.deepEqual(names({ inkableOnly: true }), ['Libérée', 'Rubis']);
});

test('deck automatique : au moins 44 encrables même si les meilleures cartes ne le sont pas', () => {
    const cards = [];
    for (let i = 0; i < 20; i++) {
        // Les non encrables sont bien meilleures ; leurs quantités ne tombent pas juste sur 16 (limite 3).
        cards.push(card(`N${i}`, { cost: 1 + (i % 6), lore: 4, inkwell: false, maxCopiesInDeck: 3, color: 'Amber' }));
        cards.push(card(`I${i}`, { cost: 1 + (i % 6), lore: 1, inkwell: true, color: 'Amber' }));
    }
    const deck = buildDeckForInks(cards, ['Amber', 'Steel']);
    const byName = new Map(cards.map(c => [c.fullName, c]));
    const inkable = deck.entries.reduce((s, e) => s + (byName.get(e.fullName).inkwell ? e.quantity : 0), 0);
    assert.ok(inkable >= 44, `encrables : ${inkable}`);
    assert.ok(deck.entries.every(e => e.quantity <= copyLimit(byName.get(e.fullName))));
});

function sample(extra = []) {
    const cards = Array.from({ length: 15 }, (_, i) => card(`C${i}`, { cost: 1 + (i % 6), lore: 1 + (i % 3) }));
    const all = [...cards, ...extra].map(c => ({ color: 'Amber', ...c }));
    return { db: { ...makeDB(all), cards: all }, deck: makeDeck(cards.map(c => [c.fullName, 4])) };
}

test('l\'optimiseur ne propose pas plus d\'exemplaires que la carte n\'en permet', () => {
    const slipper = card('Pantoufle', { cost: 1, lore: 3, maxCopiesInDeck: 2 });
    const { db, deck } = sample([slipper]);
    deck.cards[0] = { fullName: 'Pantoufle', quantity: 2 };
    const r = optimizeCopies(deck, db, 100).find(x => x.fullName === 'Pantoufle');
    assert.deepEqual(r.results.map(v => v.quantity), [1, 2]);
});

test('les remplacements ne vident pas l\'encrier et respectent les limites', () => {
    const better = [
        card('NonEncrable', { cost: 2, lore: 4, inkwell: false }),
        card('Limitée', { cost: 2, lore: 4, maxCopiesInDeck: 2 })
    ];
    const { db, deck } = sample(better);
    // 44 encrables sur 60 : retirer 4 encrables pour des non encrables est refusé.
    ['C0', 'C1', 'C2', 'C3'].forEach(n => { db.getCardById(n).inkwell = false; });
    const list = suggestReplacements(deck, db, { simulations: 0 });
    assert.ok(list.every(s => !['NonEncrable', 'Limitée'].includes(s.in) || db.getCardById(s.out).inkwell === false));
    assert.ok(list.every(s => s.in !== 'Limitée'));
});

test('les calculs d\'analyse passent par une copie réduite des cartes (worker)', () => {
    const { db, deck } = sample([card('Mieux', { cost: 2, lore: 4 }), card('Autre encre', { color: 'Ruby', lore: 4 })]);
    const payload = buildPayload('replace', deck, db, { metaStore: { getCardWinrate: n => (n === 'Mieux' ? 60 : null) } });
    assert.ok(!payload.cards.some(c => c.fullName === 'Autre encre'));
    assert.deepEqual(payload.winrates, { Mieux: 60 });
    const copy = structuredClone(payload);
    assert.ok(runTask('replace', copy).some(s => s.in === 'Mieux'));
    assert.equal(runTask('performance', copy).size, 15);
    assert.equal(runTask('optimize', copy).length, 15);
});

test('même calcul de performance d\'un lancement à l\'autre', () => {
    const { db, deck } = sample();
    const payload = buildPayload('performance', deck, db);
    assert.deepEqual([...runTask('performance', payload)], [...runTask('performance', payload)]);
});

test('la finale départage les premiers sans toucher aux autres', () => {
    const names = ['a', 'b', 'c'];
    const rounds = { wins: [[0, 2, 2], [0, 0, 2], [0, 0, 0]], games: [[0, 2, 2], [2, 0, 2], [2, 2, 0]] };
    const final = { wins: [[0, 5], [35, 0]], games: [[0, 40], [40, 0]] };
    const r = rankWithFinal(standings(names, rounds.wins, rounds.games), rounds, [0, 1], final);
    assert.deepEqual(r.map(x => x.name), ['b', 'a', 'c']);
    assert.equal(r[0].final.games, 42);
    assert.ok(r[0].final.margin > 0 && r[0].final.margin < 0.2);
});

// Worker simulé : exécute le vrai js/engine/worker.js, avec des réponses asynchrones.
test('les parties réparties sur plusieurs workers donnent les mêmes résultats qu\'en une seule file', async () => {
    const deckOf = lore => Array.from({ length: 60 }, (_, i) => toEngineCard(card(`D${lore}-${i % 15}`, { cost: 1 + (i % 4), lore, strength: 1, willpower: 3 })));
    const decks = [deckOf(1), deckOf(2)];
    const jobs = Array.from({ length: 30 }, (_, i) => ({ i: 0, j: 1, seed: 100 + i, first: i % 2 }));
    const expected = jobs.map(j => playMatch(decks[0], decks[1], { seed: j.seed, budget: 300, first: j.first }).lore);

    let handler = null, spawned = 0;
    globalThis.self = { postMessage: null, set onmessage(f) { handler = f; } };
    await import('../js/engine/worker.js');
    globalThis.Worker = class {
        constructor() { spawned++; this.alive = true; }
        postMessage(data) {
            const copy = structuredClone(data);
            setTimeout(() => {
                if (!this.alive) return;
                const out = [];
                globalThis.self.postMessage = m => out.push(m);
                handler({ data: copy });
                out.forEach(m => setTimeout(() => this.alive && this.onmessage({ data: m }), 0));
            }, Math.random() * 5);
        }
        terminate() { this.alive = false; }
    };
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    Object.defineProperty(globalThis, 'navigator', { value: { hardwareConcurrency: 4 }, configurable: true });
    try {
        const results = await playJobs(decks, jobs, { budget: 300 });
        assert.equal(spawned, 3);
        assert.deepEqual(results.map(r => r.lore), expected);
        const stats = await simulateMatches(decks[0], decks[1], { games: 10, budget: 300 });
        assert.equal(stats.games, 10);
        const t = await runTournament(decks, { gamesPerPair: 4, budget: 300 });
        assert.equal(t.games[0][1], 4);
        assert.equal(t.wins[0][1] + t.wins[1][0], 4);
    } finally {
        delete globalThis.Worker;
        delete globalThis.self;
        Object.defineProperty(globalThis, 'navigator', descriptor);
    }
    assert.equal(summarize(await playJobs(decks, jobs.slice(0, 4), { budget: 300 })).games, 4);
});
