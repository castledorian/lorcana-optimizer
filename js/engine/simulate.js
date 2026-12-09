// js/engine/simulate.js
// Lance des parties dans un Web Worker (avec repli sur le fil principal si indisponible).
import { playMatch } from './match.js';

export function simulateMatches(deckA, deckB, { games = 100, budget = 2500, seed = 1, onProgress } = {}) {
    return new Promise((resolve, reject) => {
        let worker = null;
        try {
            worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
        } catch (_) { worker = null; }

        if (worker) {
            worker.onmessage = ({ data }) => {
                if (data.type === 'progress') onProgress?.(data.done / data.games);
                else { worker.terminate(); resolve(data.stats); }
            };
            worker.onerror = e => { worker.terminate(); reject(new Error(e.message || 'Erreur du simulateur')); };
            worker.postMessage({ deckA, deckB, games, budget, seed });
            return;
        }
        // Repli : par petits paquets pour ne pas figer la page
        const stats = { games: 0, wins: [0, 0], draws: 0, byFirst: [0, 0], turns: 0, lore: [0, 0], truncated: 0, reasons: {} };
        let i = 0;
        const step = () => {
            const end = Date.now() + 30;
            while (i < games && Date.now() < end) {
                const r = playMatch(deckA, deckB, { seed: seed * 7919 + i, budget, first: i % 2 });
                stats.games++;
                if (r.winner === null) stats.draws++;
                else { stats.wins[r.winner]++; if (r.winner === r.first) stats.byFirst[0]++; else stats.byFirst[1]++; }
                stats.turns += r.turns; stats.lore[0] += r.lore[0]; stats.lore[1] += r.lore[1];
                stats.truncated += r.truncatedTurns; stats.reasons[r.reason] = (stats.reasons[r.reason] || 0) + 1;
                i++;
            }
            onProgress?.(i / games);
            if (i < games) setTimeout(step, 0); else resolve(stats);
        };
        step();
    });
}

/** Tournoi toutes rondes dans un Web Worker : { wins, games } (matrices n×n). */
export function runTournament(decks, { gamesPerPair = 20, budget = 1500, seed = 1, onProgress } = {}) {
    return new Promise((resolve, reject) => {
        let worker;
        try { worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' }); }
        catch (err) { reject(err); return; }
        worker.onmessage = ({ data }) => {
            if (data.type === 'progress') onProgress?.(data.done / data.games);
            else if (data.type === 'tournament-done') { worker.terminate(); resolve({ wins: data.wins, games: data.games }); }
        };
        worker.onerror = e => { worker.terminate(); reject(new Error(e.message || 'Erreur du simulateur')); };
        worker.postMessage({ type: 'tournament', decks, gamesPerPair, budget, seed });
    });
}
