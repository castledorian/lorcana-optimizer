// js/engine/worker.js
// Exécute les parties simulées hors du fil principal pour garder l'interface fluide.
import { playMatch } from './match.js';

self.onmessage = ({ data }) => {
    const { deckA, deckB, games, budget, seed = 1 } = data;
    const stats = { games: 0, wins: [0, 0], draws: 0, byFirst: [0, 0], turns: 0, lore: [0, 0], truncated: 0, reasons: {} };
    let lastPost = Date.now();
    for (let i = 0; i < games; i++) {
        // Alternance du premier joueur pour ne pas fausser la comparaison
        const first = i % 2;
        const r = playMatch(deckA, deckB, { seed: seed * 7919 + i, budget, first });
        stats.games++;
        if (r.winner === null) stats.draws++;
        else {
            stats.wins[r.winner]++;
            if (r.winner === r.first) stats.byFirst[0]++; else stats.byFirst[1]++;
        }
        stats.turns += r.turns;
        stats.lore[0] += r.lore[0];
        stats.lore[1] += r.lore[1];
        stats.truncated += r.truncatedTurns;
        stats.reasons[r.reason] = (stats.reasons[r.reason] || 0) + 1;
        if (Date.now() - lastPost > 200) { self.postMessage({ type: 'progress', done: i + 1, games }); lastPost = Date.now(); }
    }
    self.postMessage({ type: 'done', stats });
};
