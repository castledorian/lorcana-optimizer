import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
globalThis.fetch = async url => {
    const file = path.join(root, String(url));
    return { ok: fs.existsSync(file), status: 404, json: async () => JSON.parse(fs.readFileSync(file, 'utf8')) };
};
const { default: cardDB } = await import('../js/core/card-database.js');
const { buildCandidateDecks, toEngineCards } = await import('../js/optimizer/meta-deck.js');
const { markPlayability } = await import('../js/core/playability.js');
const { playMatch } = await import('../js/engine/match.js');

let decks;
before(async () => {
    await cardDB.load('en');
    const cards = markPlayability(cardDB.byLanguage.get('en').cards);
    decks = buildCandidateDecks(cards, null, { onlyModelled: true }).map(d => toEngineCards(d, cardDB));
});

test('régression : le tournoi « Deck méta auto » ne plante plus (main simulée ≠ main réelle après un effet aléatoire)', () => {
    // Avant : TypeError « reading 'type' » dans applyAction, car une suite planifiée visait un index de main périmé.
    const r = playMatch(decks[1], decks[9], { seed: 104729 + 1 * 1009 + 9 * 31 + 1, budget: 1500, first: 1 });
    assert.ok([0, 1, null].includes(r.winner));
});

test('plusieurs parties entre decks générés se terminent sans erreur', () => {
    let n = 0;
    for (let i = 0; i < decks.length; i += 2) {
        for (let j = 1; j < decks.length; j += 3) {
            if (i === j) continue;
            const r = playMatch(decks[i], decks[j], { seed: 104729 + i * 1009 + j * 31 + 1, budget: 300, first: (i + j) % 2 });
            assert.ok([0, 1, null].includes(r.winner), `deck ${i} contre ${j}`);
            n++;
        }
    }
    assert.ok(n >= 10);
});
