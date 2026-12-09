// js/engine/worker.js
// Exécute les parties simulées hors du fil principal pour garder l'interface fluide.
import { playMatch } from './match.js';

/** Tournoi toutes rondes : chaque deck affronte chacun des autres. */
function tournament({ decks, gamesPerPair, budget, seed = 1 }) {
    const n = decks.length;
    const wins = Array.from({ length: n }, () => new Array(n).fill(0));
    const games = Array.from({ length: n }, () => new Array(n).fill(0));
    const total = (n * (n - 1) / 2) * gamesPerPair;
    let done = 0, lastPost = Date.now();
    for (let i = 0; i < n; i++) {
        for (let j = i + 1; j < n; j++) {
            for (let g = 0; g < gamesPerPair; g++) {
                const r = playMatch(decks[i], decks[j], { seed: seed * 104729 + i * 1009 + j * 31 + g, budget, first: g % 2 });
                games[i][j]++; games[j][i]++;
                if (r.winner === 0) wins[i][j]++;
                else if (r.winner === 1) wins[j][i]++;
                else { wins[i][j] += 0.5; wins[j][i] += 0.5; }
                done++;
                if (Date.now() - lastPost > 250) { self.postMessage({ type: 'progress', done, games: total }); lastPost = Date.now(); }
            }
        }
    }
    self.postMessage({ type: 'tournament-done', wins, games });
}

self.onmessage = ({ data }) => {
    if (data.type === 'tournament') { tournament(data); return; }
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
