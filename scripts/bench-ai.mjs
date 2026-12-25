// Banc de mesure du bot sur les vrais decks méta (meta/decks.json), réparti sur tous les cœurs.
// Usage :
//   node scripts/bench-ai.mjs miroir [parties]            biais du premier joueur, durée, défis
//   node scripts/bench-ai.mjs duel a.json b.json [paires] bot A contre bot B, sièges et ordre échangés
// Un fichier de bot est un objet d'options de planTurn ({ "weights": …, "budget": … }) ; « - » = bot actuel.
import fs from 'node:fs';
import os from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { toEngineCard } from '../js/engine/cards.js';
import { playMatch } from '../js/engine/match.js';
import { markPlayability } from '../js/core/playability.js';

export function metaDecks() {
    const data = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url)));
    const byName = new Map();
    markPlayability(data.cards).forEach(c => byName.set(c.fullName, c));
    const meta = JSON.parse(fs.readFileSync(new URL('../meta/decks.json', import.meta.url)));
    return meta.decks
        .map(d => d.entries.flatMap(e => (byName.has(e.fullName) ? Array(e.quantity).fill(toEngineCard(byName.get(e.fullName))) : [])))
        .filter(d => d.length >= 55);
}

function play(decks, job, budget) {
    let challenges = 0, quests = 0;
    const r = playMatch(decks[job.i], decks[job.j], {
        seed: job.seed, first: job.first, budget, players: job.players,
        onAction: (_, a) => { if (a.t === 'challenge') challenges++; else if (a.t === 'quest') quests++; }
    });
    return { winner: r.winner, first: r.first, turns: r.turns, challenges, quests };
}

if (!isMainThread) {
    const decks = metaDecks();
    parentPort.on('message', ({ id, job, budget }) => parentPort.postMessage({ id, result: play(decks, job, budget) }));
}

export function createPool(size = os.cpus().length) {
    const workers = Array.from({ length: size }, () => new Worker(new URL(import.meta.url), { workerData: 'bench' }));
    return {
        run(jobs, budget = 1200) {
            return new Promise((resolve, reject) => {
                const out = new Array(jobs.length);
                let next = 0, done = 0;
                const feed = w => { if (next < jobs.length) w.postMessage({ id: next, job: jobs[next++], budget }); };
                workers.forEach(w => {
                    w.removeAllListeners('message');
                    w.on('message', ({ id, result }) => {
                        out[id] = result;
                        if (++done === jobs.length) resolve(out); else feed(w);
                    });
                    w.once('error', reject);
                    feed(w);
                });
            });
        },
        close: () => workers.forEach(w => w.terminate())
    };
}

/** Parties miroir : chaque deck contre lui-même. */
export async function mirror(pool, nDecks, games, options = {}) {
    const jobs = Array.from({ length: games }, (_, g) => ({ i: g % nDecks, j: g % nDecks, seed: 5000 + g, first: Math.floor(g / nDecks) % 2, players: [options, options] }));
    const r = await pool.run(jobs);
    const decided = r.filter(x => x.winner !== null);
    const sum = f => r.reduce((s, x) => s + f(x), 0) / r.length;
    return {
        games,
        firstWins: decided.filter(x => x.winner === x.first).length / decided.length,
        turns: sum(x => x.turns) / 2,
        challenges: sum(x => x.challenges),
        quests: sum(x => x.quests)
    };
}

/**
 * Part de victoires du bot A contre le bot B. Chaque paire de parties utilise les mêmes decks et la
 * même graine avec les sièges échangés, pour annuler l'avantage du deck et du premier joueur.
 */
export async function duel(pool, deckIds, a, b, pairs, seed = 1) {
    const jobs = [];
    for (let g = 0; g < pairs; g++) {
        const i = deckIds[g % deckIds.length];
        const j = deckIds[(g * 7 + 3 + Math.floor(g / deckIds.length)) % deckIds.length];
        const base = { i, j, seed: seed * 1000 + g, first: g % 2 };
        jobs.push({ ...base, players: [a, b] }, { ...base, players: [b, a] });
    }
    const r = await pool.run(jobs);
    let wins = 0;
    r.forEach((x, k) => { const seat = k % 2; wins += x.winner === null ? 0.5 : x.winner === seat ? 1 : 0; });
    const p = wins / jobs.length;
    return { p, games: jobs.length, margin: 1.96 * Math.sqrt(p * (1 - p) / jobs.length) };
}

if (isMainThread && process.argv[1]?.endsWith('bench-ai.mjs')) {
    const [mode, ...args] = process.argv.slice(2);
    const bot = f => (f && f !== '-' ? JSON.parse(fs.readFileSync(f)) : {});
    const n = metaDecks().length;
    const pool = createPool();
    if (mode === 'duel') console.log(await duel(pool, [...Array(n).keys()], bot(args[0]), bot(args[1]), Number(args[2]) || 200));
    else console.log(await mirror(pool, n, Number(args[0]) || 310));
    pool.close();
}
