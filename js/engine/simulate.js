// js/engine/simulate.js
// Lance des parties dans des Web Workers, répartis sur les cœurs disponibles
// (avec repli sur le fil principal si les workers sont indisponibles).
// Chaque partie a sa graine : le résultat ne dépend ni du nombre de cœurs ni de l'ordre d'exécution.
import { playMatch } from './match.js';

/** Nombre de workers : un cœur reste libre pour l'interface. */
export function workerCount(jobs) {
    const cores = (typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 2;
    return Math.max(1, Math.min(8, cores - 1, jobs));
}

/** Joue chaque « job » { i, j, seed, first } et renvoie les résultats dans le même ordre. */
export function playJobs(decks, jobs, { budget = 1500, onProgress } = {}) {
    if (!jobs.length) return Promise.resolve([]);
    const list = jobs.map((job, id) => ({ ...job, id }));
    const results = new Array(list.length);
    let done = 0;
    let lastReport = 0;
    const report = () => {
        const now = Date.now();
        if (now - lastReport < 150 && done < list.length) return;
        lastReport = now;
        onProgress?.(done / list.length);
    };

    const workers = [];
    if (typeof Worker !== 'undefined') {
        try {
            for (let w = 0, n = workerCount(list.length); w < n; w++) {
                workers.push(new Worker(new URL('./worker.js', import.meta.url), { type: 'module' }));
            }
        } catch (_) { /* on garde ceux qui ont démarré, sinon repli */ }
    }

    if (!workers.length) {
        // Repli : par petits paquets pour ne pas figer la page
        return new Promise(resolve => {
            const step = () => {
                const end = Date.now() + 30;
                while (done < list.length && Date.now() < end) {
                    const job = list[done];
                    results[done] = playMatch(decks[job.i], decks[job.j], { seed: job.seed, budget, first: job.first });
                    done++;
                }
                report();
                if (done < list.length) setTimeout(step, 0); else resolve(results);
            };
            step();
        });
    }

    return new Promise((resolve, reject) => {
        // File d'attente : chaque worker reprend un petit lot dès qu'il a fini (cœurs de vitesses inégales).
        const size = Math.max(1, Math.ceil(list.length / (workers.length * 8)));
        let next = 0;
        const stop = () => workers.forEach(w => w.terminate());
        const feed = worker => {
            if (next >= list.length) return;
            worker.postMessage({ type: 'batch', decks, jobs: list.slice(next, next + size), budget });
            next += size;
        };
        workers.forEach(worker => {
            worker.onmessage = ({ data }) => {
                if (data.type === 'batch-done') { feed(worker); return; }
                results[data.id] = data.result;
                done++;
                report();
                if (done === list.length) { stop(); resolve(results); }
            };
            worker.onerror = e => { stop(); reject(new Error(e.message || 'Erreur du simulateur')); };
            feed(worker);
        });
    });
}

/** Résumé d'une série de parties entre deux decks. */
export function summarize(results) {
    const stats = { games: 0, wins: [0, 0], draws: 0, byFirst: [0, 0], turns: 0, lore: [0, 0], truncated: 0, reasons: {} };
    for (const r of results) {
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
    }
    return stats;
}

export async function simulateMatches(deckA, deckB, { games = 100, budget = 2500, seed = 1, onProgress } = {}) {
    // Alternance du premier joueur pour ne pas fausser la comparaison
    const jobs = Array.from({ length: games }, (_, i) => ({ i: 0, j: 1, seed: seed * 7919 + i, first: i % 2 }));
    return summarize(await playJobs([deckA, deckB], jobs, { budget, onProgress }));
}

/** Tournoi toutes rondes : { wins, games } (matrices n×n, un nul vaut une demi-victoire). */
export async function runTournament(decks, { gamesPerPair = 20, budget = 1500, seed = 1, onProgress } = {}) {
    const n = decks.length;
    const jobs = [];
    for (let i = 0; i < n; i++) {
        for (let j = i + 1; j < n; j++) {
            for (let g = 0; g < gamesPerPair; g++) jobs.push({ i, j, seed: seed * 104729 + i * 1009 + j * 31 + g, first: g % 2 });
        }
    }
    const results = await playJobs(decks, jobs, { budget, onProgress });
    const wins = Array.from({ length: n }, () => new Array(n).fill(0));
    const games = Array.from({ length: n }, () => new Array(n).fill(0));
    results.forEach((r, k) => {
        const { i, j } = jobs[k];
        games[i][j]++; games[j][i]++;
        if (r.winner === 0) wins[i][j]++;
        else if (r.winner === 1) wins[j][i]++;
        else { wins[i][j] += 0.5; wins[j][i] += 0.5; }
    });
    return { wins, games };
}
