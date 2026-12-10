// Réglage des poids d'évaluation de l'IA par auto-jeu (hill climbing).
// Usage : node scripts/tune-ai.mjs [parties-par-test=40] [tours-de-réglage=2]
// Chaque variante de poids joue contre les poids actuels, sièges échangés, sur des decks générés.
import fs from 'fs';
import { toEngineCard } from '../js/engine/cards.js';
import { buildDeckForInks } from '../js/optimizer/meta-deck.js';
import { playMatch } from '../js/engine/match.js';
import { DEFAULT_WEIGHTS } from '../js/engine/ai.js';
import { markPlayability } from '../js/core/playability.js';

const data = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url)));
const cards = markPlayability(data.cards);
const byName = new Map(cards.map(c => [c.fullName, c]));
const build = inks => {
    const deck = buildDeckForInks(cards, inks);
    return deck.entries.flatMap(e => Array(e.quantity).fill(toEngineCard(byName.get(e.fullName))));
};
const decks = [['Ruby', 'Steel'], ['Amber', 'Emerald'], ['Sapphire', 'Steel'], ['Amber', 'Ruby'], ['Amethyst', 'Emerald'], ['Amber', 'Steel']].map(build);

/** Part de victoires de A contre B (%), sur n paires de parties aux sièges échangés. */
export function duel(wA, wB, n, seedBase = 1) {
    let a = 0, b = 0;
    for (let g = 0; g < n; g++) {
        const i = g % decks.length, j = (g * 5 + 1 + Math.floor(g / decks.length)) % decks.length;
        for (const swap of [0, 1]) {
            const r = playMatch(decks[i], decks[j], { seed: seedBase + g, first: 0, players: swap ? [{ weights: wB }, { weights: wA }] : [{ weights: wA }, { weights: wB }], budget: 1200 });
            const seat = swap ? 1 : 0;
            if (r.winner === seat) a++; else if (r.winner !== null) b++;
        }
    }
    return { a, b, pct: a + b ? 100 * a / (a + b) : 50 };
}

if (process.argv[1].endsWith('tune-ai.mjs')) {
    const n = +process.argv[2] || 40, rounds = (process.argv[3] === undefined ? 2 : +process.argv[3]);
    let best = { ...DEFAULT_WEIGHTS };
    for (let round = 0; round < rounds; round++) {
        for (const key of Object.keys(best)) {
            for (const f of [0.6, 1.5]) {
                const cand = { ...best, [key]: +(best[key] * f).toFixed(3) };
                const r = duel(cand, best, n, 100 + round * 1000);
                console.log(`${key} ×${f} → ${r.pct.toFixed(0)} % (${r.a}-${r.b})`);
                if (r.pct >= 65) { best = cand; console.log('  retenu', key, best[key]); break; }
            }
        }
    }
    console.log(JSON.stringify(best));
}
