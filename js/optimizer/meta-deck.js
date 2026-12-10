// js/optimizer/meta-deck.js
// Génère automatiquement un « deck méta » sans source externe : pour chacune des 15 paires
// d'encres, on construit le meilleur deck légal en Core (courbe d'encre, ratio d'encrables,
// note des cartes), puis ces decks s'affrontent dans un tournoi simulé avec le moteur de règles.
// Le deck au meilleur taux de victoire est proposé. Ce n'est pas la méta des joueurs, mais la
// méta « calculée » : elle s'améliore avec le moteur et ses règles modélisées.
import { toEngineCard } from '../engine/cards.js';
import { cardRating, cardColors, isCoreLegal, isPlayable, TARGET_CURVE } from './replacement-suggester.js';

export const INKS = ['Amber', 'Amethyst', 'Emerald', 'Ruby', 'Sapphire', 'Steel'];
export const INK_PAIRS = INKS.flatMap((a, i) => INKS.slice(i + 1).map(b => [a, b]));

const DECK_SIZE = 60;
const MIN_INKABLE = 44;
const curveIndex = cost => Math.min(Math.max(Number(cost) || 0, 0), 7);

/** Cartes jouables, légales en Core et dont les encres sont dans `inks`, une par nom complet. */
export function candidatePool(cards, inks, { onlyModelled = false } = {}) {
    const seen = new Set();
    const pool = [];
    for (const card of cards) {
        if (!isPlayable(card) || !isCoreLegal(card) || seen.has(card.fullName)) continue;
        if (onlyModelled && !toEngineCard(card).complete) continue;
        const colors = cardColors(card);
        if (!colors.every(c => inks.includes(c))) continue;
        seen.add(card.fullName);
        pool.push(card);
    }
    return pool;
}

/**
 * Construit un deck de 60 cartes pour une paire d'encres.
 * `options.onlyModelled` : n'utilise que des cartes dont tout le texte est modélisé par le moteur (résultats fiables).
 * Glouton : les cartes les mieux notées d'abord, à 4 exemplaires, en respectant une courbe
 * proche de la courbe cible (avec une marge) et un minimum de cartes encrables.
 * @returns {{ inks: string[], entries: Array<{fullName: string, quantity: number}>, score: number } | null}
 */
export function buildDeckForInks(cards, inks, getWinrate = null, options = {}) {
    const pool = candidatePool(cards, inks, options);
    if (pool.length < 15) return null;
    const rated = pool.map(card => ({ card, rating: cardRating(card, getWinrate) })).sort((a, b) => b.rating - a.rating);

    const curve = new Array(8).fill(0);
    const cap = TARGET_CURVE.map(t => Math.ceil(t * 1.35));
    const chosen = new Map();
    let total = 0, inkable = 0;

    const add = (entry, qty) => {
        const q = Math.min(qty, DECK_SIZE - total);
        if (q <= 0) return 0;
        chosen.set(entry.card.fullName, (chosen.get(entry.card.fullName) || 0) + q);
        curve[curveIndex(entry.card.cost)] += q;
        total += q;
        if (entry.card.inkwell) inkable += q;
        return q;
    };

    // Passe 1 : les meilleures cartes à 4 exemplaires dans la limite de la courbe
    for (const entry of rated) {
        if (total >= DECK_SIZE) break;
        const idx = curveIndex(entry.card.cost);
        const room = cap[idx] - curve[idx];
        if (room <= 0) continue;
        // Les cartes non encrables ne dépassent pas ce qu'il faut pour garder assez d'encre
        if (!entry.card.inkwell && (DECK_SIZE - inkable - 0) - (DECK_SIZE - total) >= DECK_SIZE - MIN_INKABLE) continue;
        add(entry, Math.min(4, room));
    }
    // Passe 2 : compléter sans plafond de courbe
    for (const entry of rated) {
        if (total >= DECK_SIZE) break;
        const have = chosen.get(entry.card.fullName) || 0;
        if (have >= 4) continue;
        if (!entry.card.inkwell && inkable + (DECK_SIZE - total - 1) < MIN_INKABLE) continue;
        add(entry, 4 - have);
    }
    if (total < DECK_SIZE) return null;
    const entries = [...chosen].map(([fullName, quantity]) => ({ fullName, quantity }));
    const score = entries.reduce((s, e) => {
        const r = rated.find(x => x.card.fullName === e.fullName);
        return s + (r ? r.rating * e.quantity : 0);
    }, 0);
    return { inks, entries, score };
}

/** Un deck candidat par paire d'encres possible. */
export function buildCandidateDecks(cards, getWinrate = null, options = {}) {
    return INK_PAIRS.map(inks => buildDeckForInks(cards, inks, getWinrate, options)).filter(Boolean);
}

/** Cartes moteur (60) d'un deck candidat. */
export function toEngineCards(deck, cardDB) {
    const out = [];
    for (const { fullName, quantity } of deck.entries) {
        const card = toEngineCard(cardDB.byLanguage.get('en')?.byName.get(fullName));
        if (!card) throw new Error(`Carte introuvable : ${fullName}`);
        for (let i = 0; i < quantity; i++) out.push(card);
    }
    return out;
}

/**
 * Classe les decks d'après la matrice des résultats du tournoi.
 * @param {Array} names - noms des decks
 * @param {number[][]} wins - wins[i][j] = victoires de i contre j
 * @param {number[][]} games - games[i][j] = parties jouées entre i et j
 */
export function standings(names, wins, games) {
    return names.map((name, i) => {
        let w = 0, g = 0;
        names.forEach((_, j) => { if (i !== j) { w += wins[i][j]; g += games[i][j]; } });
        return { name, index: i, winrate: g ? w / g : 0, games: g };
    }).sort((a, b) => b.winrate - a.winrate);
}
