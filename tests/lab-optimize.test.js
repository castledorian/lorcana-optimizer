import test from 'node:test';
import assert from 'node:assert/strict';
import { swapCandidates, optimizeAgainstMeta, pairedGain } from '../js/lab/optimize.js';
import { card } from './helpers.js';

const cards = new Map([
    card('Faible', { color: 'Amber' }), card('Commune', { color: 'Amber' }), card('Forte', { color: 'Amber' }),
    card('Chance', { color: 'Amber' }), card('Non encrable', { color: 'Amber', inkwell: false }), card('Autre encre', { color: 'Ruby' })
].map(c => [c.fullName, c]));
const get = n => cards.get(n);
const meta = [{ colors: ['Amber', 'Steel'], entries: ['Commune', 'Forte', 'Chance', 'Autre encre'].map(fullName => ({ fullName, quantity: 4 })) }];
const deck = [{ fullName: 'Faible', quantity: 4 }, { fullName: 'Commune', quantity: 4 }];

test('les échanges proposés viennent de la méta, dans les encres du deck, sans dépasser 4', () => {
    const swaps = swapCandidates(deck, meta, get);
    assert.deepEqual(swaps.map(s => s.in).sort(), ['Chance', 'Forte']);
    assert.ok(swaps.every(s => s.count === 2 && s.out !== s.in));
});

test('un échange ne fait pas passer le deck sous le seuil d\'encrables', () => {
    const list = [{ fullName: 'Faible', quantity: 44 }, { fullName: 'Non encrable', quantity: 16 }];
    const m = [{ colors: ['Amber'], entries: [{ fullName: 'Non encrable', quantity: 4 }] }];
    cards.set('Autre non encrable', card('Autre non encrable', { color: 'Amber', inkwell: false }));
    m[0].entries.push({ fullName: 'Autre non encrable', quantity: 4 });
    assert.ok(swapCandidates(list, m, get).every(s => s.out === 'Non encrable'));
});

test('écart apparié et sa marge', () => {
    assert.deepEqual(pairedGain([0, 1, 0, 1], [0, 1, 0, 1]), { gain: 0, margin: 0 });
    assert.equal(pairedGain([0, 0], [1, 1]).gain, 1);
});

test('un échange chanceux au tri n\'est pas confirmé, un vrai gain l\'est', async () => {
    const build = list => list;
    const has = (d, n) => d.some(e => e.fullName === n);
    // Simulateur truqué : « Forte » fait gagner 2 parties sur 3 ; « Chance » seulement pendant le tri.
    const play = async (decks, jobs) => jobs.map(j => {
        const d = decks[j.i];
        const screening = j.seed < 500000;
        const wins = has(d, 'Forte') || (has(d, 'Chance') && screening) ? j.seed % 3 !== 0 : j.seed % 3 === 0;
        return { winner: wins ? 0 : 1 };
    });
    const r = await optimizeAgainstMeta(deck, swapCandidates(deck, meta, get), [[], []], build, { play, seed: 1 });
    const forte = r.results.find(x => x.in === 'Forte'), chance = r.results.find(x => x.in === 'Chance');
    assert.ok(forte.proven && forte.gain > 0.2);
    assert.ok(!chance.proven);
    assert.equal(r.games, 160);
});
