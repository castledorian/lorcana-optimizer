// js/lab/stats.js
// Statistiques du laboratoire : intervalles de confiance, matrice de matchups, comparaison A/B de decks.
import { simulateMatches } from '../engine/simulate.js';

/** Intervalle de Wilson à 95 % pour une proportion k/n. */
export function wilson(k, n, z = 1.96) {
    if (!n) return { p: 0, lo: 0, hi: 1 };
    const p = k / n, z2 = z * z;
    const denom = 1 + z2 / n;
    const centre = (p + z2 / (2 * n)) / denom;
    const half = (z * Math.sqrt(p * (1 - p) / n + z2 / (4 * n * n))) / denom;
    return { p, lo: Math.max(0, centre - half), hi: Math.min(1, centre + half) };
}

/** Victoires du joueur A (un match nul compte pour une demi-victoire). */
export function scoreOf(stats) {
    return stats.wins[0] + (stats.draws || 0) / 2;
}

/**
 * Taux de victoire de `mine` contre chaque adversaire.
 * `simulate` est injectable pour les tests ; par défaut le simulateur du moteur (qui alterne qui joue en premier).
 */
export async function matchupMatrix(mine, opponents, { games = 40, budget = 1200, seed = 1, simulate = simulateMatches, onProgress } = {}) {
    const rows = [];
    for (let i = 0; i < opponents.length; i++) {
        const opp = opponents[i];
        const stats = await simulate(mine, opp.deck, { games, budget, seed: seed + i * 101 });
        const k = scoreOf(stats), n = stats.games;
        rows.push({ name: opp.name, games: n, score: k, ...wilson(k, n) });
        onProgress?.((i + 1) / opponents.length, rows[rows.length - 1]);
    }
    return rows;
}

/** Moyenne pondérée des lignes de matchups. */
export function overall(rows) {
    const n = rows.reduce((s, r) => s + r.games, 0), k = rows.reduce((s, r) => s + r.score, 0);
    return { games: n, score: k, ...wilson(k, n) };
}

/**
 * Compare deux versions d'un deck contre la même galerie d'adversaires, avec les mêmes graines.
 * Retourne le taux de chaque version et l'écart (A − B) avec son intervalle à 95 %.
 */
export async function compareVersions(deckA, deckB, opponents, opts = {}) {
    const a = await matchupMatrix(deckA, opponents, opts);
    const b = await matchupMatrix(deckB, opponents, opts);
    const ra = overall(a), rb = overall(b);
    const diff = ra.p - rb.p;
    const se = Math.sqrt(ra.p * (1 - ra.p) / Math.max(1, ra.games) + rb.p * (1 - rb.p) / Math.max(1, rb.games));
    return { a: ra, b: rb, rowsA: a, rowsB: b, diff, lo: diff - 1.96 * se, hi: diff + 1.96 * se, significant: Math.abs(diff) > 1.96 * se };
}

/** Remplace `count` exemplaires de `out` par `inn` dans une liste { fullName, quantity }. */
export function swapCard(entries, out, inn, count = 1) {
    const list = entries.map(e => ({ ...e }));
    const o = list.find(e => e.fullName === out);
    if (!o || o.quantity < count) return null;
    o.quantity -= count;
    const i = list.find(e => e.fullName === inn);
    if (i) i.quantity += count; else list.push({ fullName: inn, quantity: count });
    return list.filter(e => e.quantity > 0);
}

/**
 * Contribution de chaque carte : taux de victoire du deck complet moins celui du deck privé d'un exemplaire de la carte
 * (mêmes graines et mêmes adversaires). Une valeur positive = la carte aide ; proche de 0 = elle ne se voit pas.
 * `build(entries)` convertit une liste { fullName, quantity } en deck moteur.
 */
export async function cardContributions(entries, build, opponents, { onProgress, ...opts } = {}) {
    const base = overall(await matchupMatrix(build(entries), opponents, opts));
    const out = [];
    for (let i = 0; i < entries.length; i++) {
        const e = entries[i];
        const reduced = entries.map(x => x === e ? { ...x, quantity: x.quantity - 1 } : x).filter(x => x.quantity > 0);
        const r = overall(await matchupMatrix(build(reduced), opponents, opts));
        const delta = base.p - r.p;
        const se = Math.sqrt(base.p * (1 - base.p) / Math.max(1, base.games) + r.p * (1 - r.p) / Math.max(1, r.games));
        out.push({ fullName: e.fullName, quantity: e.quantity, delta, se, significant: Math.abs(delta) > 1.96 * se });
        onProgress?.((i + 1) / entries.length, out[out.length - 1]);
    }
    return { base, cards: out.sort((a, b) => b.delta - a.delta) };
}
