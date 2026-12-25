// js/lab/optimize.js
// Cherche des échanges de cartes qui font gagner davantage contre les decks méta réels.
// Deux temps : un tri rapide de nombreux échanges, puis une vérification des meilleurs sur des
// parties neuves. Un échange n'est retenu que si le gain dépasse la marge d'erreur.
import { playJobs } from '../engine/simulate.js';
import { copyLimit } from '../core/deck-rules.js';
import { cardInks } from '../core/card-fields.js';
import { swapCard } from './stats.js';

/** Présence d'une carte dans les decks méta qui partagent au moins une encre avec le deck (en exemplaires). */
export function metaPresence(metaDecks, inks) {
    const count = new Map();
    for (const d of metaDecks) {
        const shared = (d.colors || []).filter(c => inks.has(c)).length;
        if (!shared) continue;
        for (const e of d.entries) count.set(e.fullName, (count.get(e.fullName) || 0) + e.quantity * shared);
    }
    return count;
}

/**
 * Échanges à essayer, noms anglais. Les cartes proposées viennent des decks méta réels (elles sont
 * jouées en compétition) ; les cartes retirées sont les moins jouées par la méta.
 * @param {Array} entries - deck { fullName, quantity }
 * @param {Array} metaDecks - meta/decks.json
 * @param {(name: string) => Object} getCard - carte anglaise
 */
export function swapCandidates(entries, metaDecks, getCard, { maxSwaps = 12 } = {}) {
    const inks = new Set(entries.flatMap(e => cardInks(getCard(e.fullName))));
    const presence = metaPresence(metaDecks, inks);
    const have = new Map(entries.map(e => [e.fullName, e.quantity]));
    const total = entries.reduce((s, e) => s + e.quantity, 0);
    const inkable = entries.reduce((s, e) => s + (getCard(e.fullName)?.inkwell ? e.quantity : 0), 0);
    const floor = Math.min(inkable, Math.floor((44 * total) / 60));

    const outs = entries.filter(e => getCard(e.fullName))
        .sort((a, b) => (presence.get(a.fullName) || 0) - (presence.get(b.fullName) || 0))
        .slice(0, 4);
    const ins = [...presence.keys()]
        .filter(name => {
            const card = getCard(name);
            return card && cardInks(card).every(i => inks.has(i)) && (have.get(name) || 0) < copyLimit(card);
        })
        .sort((a, b) => presence.get(b) - presence.get(a));

    const swaps = [];
    // On tourne sur les cartes sortantes pour ne pas tout miser sur une seule.
    for (let k = 0; k < ins.length && swaps.length < maxSwaps; k++) {
        const card = getCard(ins[k]);
        for (let t = 0; t < outs.length; t++) {
            const out = outs[(k + t) % outs.length];
            const count = Math.min(2, out.quantity, copyLimit(card) - (have.get(ins[k]) || 0));
            const lost = getCard(out.fullName).inkwell && !card.inkwell ? count : 0;
            if (out.fullName === ins[k] || count < 1 || inkable - lost < floor) continue;
            swaps.push({ out: out.fullName, in: ins[k], count });
            break;
        }
    }
    return swaps;
}

/** Écart moyen apparié (mêmes graines, mêmes adversaires) et sa marge à 95 %. */
export function pairedGain(base, variant) {
    const n = base.length;
    const diffs = base.map((b, i) => variant[i] - b);
    const mean = diffs.reduce((s, d) => s + d, 0) / n;
    const variance = diffs.reduce((s, d) => s + (d - mean) ** 2, 0) / Math.max(1, n - 1);
    return { gain: mean, margin: 1.96 * Math.sqrt(variance / n) };
}

const score = r => (r.winner === null ? 0.5 : r.winner === 0 ? 1 : 0);

/** Joue chaque variante contre chaque adversaire ; renvoie un tableau de scores par variante. */
async function measure(variants, opponents, games, seed, { play, budget, onProgress }) {
    const decks = [...variants, ...opponents];
    const jobs = [];
    variants.forEach((_, v) => opponents.forEach((__, o) => {
        for (let g = 0; g < games; g++) jobs.push({ i: v, j: variants.length + o, seed: seed + o * 1000 + g, first: g % 2 });
    }));
    const results = await play(decks, jobs, { budget, onProgress });
    const per = opponents.length * games;
    return variants.map((_, v) => results.slice(v * per, (v + 1) * per).map(score));
}

/**
 * @param {Array} entries - deck de départ { fullName, quantity }
 * @param {Array} swaps - de swapCandidates
 * @param {Array} opponents - decks moteur
 * @param {(entries) => Array} build - liste → deck moteur
 * @returns {Promise<{ winrate: number, tested: number, games: number, results: Array<{out, in, count, gain, margin, proven: boolean, entries}> }>}
 */
export async function optimizeAgainstMeta(entries, swaps, opponents, build, {
    play = playJobs, screenGames = 20, confirmGames = 80, finalists = 3, budget = 1200, seed = 1, onProgress
} = {}) {
    const lists = swaps.map(s => swapCard(entries, s.out, s.in, s.count));
    const base = build(entries);
    const progress = (from, to) => r => onProgress?.(from + r * (to - from));

    const screen = await measure([base, ...lists.map(build)], opponents, screenGames, seed * 31337, { play, budget, onProgress: progress(0, 0.6) });
    const best = swaps.map((s, i) => ({ i, ...pairedGain(screen[0], screen[i + 1]) }))
        .filter(r => r.gain > 0)
        .sort((a, b) => b.gain - a.gain)
        .slice(0, finalists);

    // Parties neuves : le tri favorise les échanges chanceux, seule cette mesure compte.
    const check = await measure([base, ...best.map(r => build(lists[r.i]))], opponents, confirmGames, seed * 31337 + 500000, { play, budget, onProgress: progress(0.6, 1) });
    const winrate = check[0].reduce((s, x) => s + x, 0) / check[0].length;
    const results = best.map((r, k) => {
        const { gain, margin } = pairedGain(check[0], check[k + 1]);
        // Plusieurs échanges sont vérifiés à la fois : on élargit la marge d'autant.
        const wide = margin * (best.length > 1 ? 2.39 / 1.96 : 1);
        return { ...swaps[r.i], gain, margin: wide, proven: gain > wide, entries: lists[r.i] };
    }).sort((a, b) => b.gain - a.gain);
    return { winrate, tested: swaps.length, games: check[0].length, results };
}
