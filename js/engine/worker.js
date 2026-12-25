// js/engine/worker.js
// Exécute les parties simulées hors du fil principal pour garder l'interface fluide.
import { playMatch } from './match.js';

/** Lot de parties d'un groupe de workers : { id, i, j, seed, first } → [{ id, i, j, result }]. */
function batch({ decks, jobs, budget }) {
    for (const job of jobs) {
        const r = playMatch(decks[job.i], decks[job.j], { seed: job.seed, budget, first: job.first });
        self.postMessage({ type: 'result', id: job.id, result: { winner: r.winner, first: r.first, turns: r.turns, lore: r.lore, truncatedTurns: r.truncatedTurns, reason: r.reason } });
    }
    self.postMessage({ type: 'batch-done' });
}

self.onmessage = ({ data }) => {
    if (data.type === 'batch') batch(data);
};
