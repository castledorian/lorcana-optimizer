import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { analyzeSynergies } from '../js/lab/synergies.js';

const K = (fullName, props = {}) => ({ card: { fullName, name: fullName.split(' - ')[0], type: 'Character', cost: 3, subtypes: [], fullText: '', ...props.card }, quantity: props.q ?? 4 });

test('classifications partagées (≥ 6) et chaîne de Shift', () => {
    const r = analyzeSynergies([
        K('Elsa - Base', { card: { subtypes: ['Princess'], cost: 3 } }),
        K('Elsa - Queen', { card: { subtypes: ['Princess'], cost: 6, fullText: 'Shift 4 (You may pay 4 ink)' } }),
        K('Ariel - Hero', { card: { subtypes: ['Princess'], cost: 2 }, q: 2 })
    ]);
    assert.equal(r.groups[0].trait, 'princess');
    assert.equal(r.groups[0].count, 10);
    assert.equal(r.chains.length, 1);
    assert.equal(r.chains[0].bases, 4);
    assert.equal(r.chains[0].ok, true);
});

test('Shift sans carte de base : chaîne signalée', () => {
    const r = analyzeSynergies([K('Elsa - Queen', { card: { cost: 6, fullText: 'Shift 4' } })]);
    assert.equal(r.chains[0].ok, false);
});

test('chansons sans chanteurs, personnage nommé absent, récompense sans partenaires', () => {
    const r = analyzeSynergies([
        K('Chant - A', { card: { type: 'Action', subtypes: ['Action', 'Song'] } }),
        K('Hymne - B', { card: { type: 'Action', subtypes: ['Action', 'Song'] } }),
        K('Capitaine - C', { card: { fullText: 'Whenever you play another Pirate character, gain 1 lore. If you have a character named Hook in play, draw.' }, q: 4 })
    ]);
    assert.ok(r.orphans.some(o => o.card === 'Chansons'));
    assert.ok(r.orphans.some(o => /Hook/.test(o.reason)));
    assert.ok(r.orphans.some(o => /pirate/.test(o.reason)));
});

test('sur un vrai deck méta : s’exécute et renvoie des listes', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const by = new Map(en.cards.map(c => [c.fullName, c]));
    const d = JSON.parse(fs.readFileSync(new URL('../meta/decks.json', import.meta.url), 'utf8')).decks[0];
    const r = analyzeSynergies(d.entries.map(e => ({ card: by.get(e.fullName), quantity: e.quantity })));
    assert.ok(Array.isArray(r.groups) && Array.isArray(r.chains) && Array.isArray(r.orphans));
    assert.ok(r.chains.every(c => typeof c.name === 'string'));
});
