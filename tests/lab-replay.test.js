import test from 'node:test';
import assert from 'node:assert/strict';
import { toEngineCard } from '../js/engine/cards.js';
import { replayMatch, keyMoments } from '../js/lab/replay.js';
import { playMatch } from '../js/engine/match.js';

const C = (name, props = {}) => toEngineCard({ fullName: name, name, type: 'Character', cost: 2, inkwell: true, lore: 1, strength: 2, willpower: 3, ...props });
const deck = () => Array.from({ length: 60 }, (_, i) => C(`Carte ${i % 6}`, { cost: 1 + (i % 4) }));

test('replayMatch : journal cohérent et même résultat que playMatch', () => {
    const a = deck(), b = deck();
    const { result, log } = replayMatch(a, b, { seed: 5, budget: 200, first: 0 });
    const plain = playMatch(a, b, { seed: 5, budget: 200, first: 0 });
    assert.equal(result.winner, plain.winner);
    assert.equal(result.turns, plain.turns);
    assert.ok(log.length > 10);
    assert.ok(log.every(e => typeof e.text === 'string' && e.text.length > 0 && !e.text.includes('undefined')));
    assert.ok(log.some(e => /^encre /.test(e.text)));
    assert.ok(log.some(e => /^joue /.test(e.text)));
    assert.ok(log.some(e => e.text === 'termine son tour'));
    // le lore ne diminue jamais d'une action à l'autre
    for (let i = 1; i < log.length; i++) for (const w of [0, 1]) assert.ok(log[i].lore[w] >= log[i - 1].lore[w] - 0);
});

test('keyMoments repère les gains de lore', () => {
    const log = [{ lore: [0, 0] }, { lore: [3, 0] }, { lore: [3, 1] }];
    const k = keyMoments(log);
    assert.equal(k.length, 1);
    assert.match(k[0].text, /\+3 lore pour le joueur 1/);
});
