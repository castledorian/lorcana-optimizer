// js/lab/hands.js
// Mains de départ : tirage, mulligan simple, taux de « bonne main » et probabilité de piocher une carte clé.
import { hypergeometricAtLeast } from '../core/probability.js';
import { createRng } from '../simulation/game-simulator.js';

export const HAND = 7;

/** Une main est bonne si elle contient au moins 2 cartes encrables et au moins 2 cartes de coût ≤ 3. */
export function isGoodHand(hand) {
    return hand.filter(c => c.inkwell).length >= 2 && hand.filter(c => c.cost <= 3).length >= 2;
}

function shuffle(a, rng) {
    const r = a.slice();
    for (let i = r.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [r[i], r[j]] = [r[j], r[i]]; }
    return r;
}

/**
 * Mulligan : on remet les cartes chères (coût ≥ 5) et les encrables au-delà de 3, puis on pioche autant de cartes
 * (les cartes remises sont mélangées dans le paquet après la pioche, comme dans les règles de Lorcana).
 */
export function mulligan(hand, deckRest, rng) {
    const keep = [], back = [];
    let inkable = 0;
    for (const c of hand) {
        if (c.cost >= 5) back.push(c);
        else if (c.inkwell && ++inkable > 3) back.push(c);
        else keep.push(c);
    }
    const rest = deckRest.slice();
    const draws = rest.splice(0, back.length);
    return { hand: keep.concat(draws), deck: shuffle(rest.concat(back), rng) };
}

/** Simule `trials` mains (avec ou sans mulligan) : taux de bonnes mains et nombre moyen de cartes encrables / jouables tôt. */
export function simulateHands(cards, { trials = 5000, seed = 1, useMulligan = true } = {}) {
    const rng = createRng(seed);
    let good = 0, goodBefore = 0, mulls = 0, ink = 0, cheap = 0;
    for (let t = 0; t < trials; t++) {
        const d = shuffle(cards, rng);
        let hand = d.slice(0, HAND), rest = d.slice(HAND);
        if (isGoodHand(hand)) goodBefore++;
        if (useMulligan && !isGoodHand(hand)) { mulls++; ({ hand, deck: rest } = mulligan(hand, rest, rng)); }
        if (isGoodHand(hand)) good++;
        ink += hand.filter(c => c.inkwell).length;
        cheap += hand.filter(c => c.cost <= 3).length;
    }
    return { trials, good: good / trials, goodBefore: goodBefore / trials, mulliganRate: mulls / trials, avgInkable: ink / trials, avgCheap: cheap / trials };
}

/** Cartes vues au tour `turn` (1 = premier tour) : 7 + pioches ; le premier joueur ne pioche pas au tour 1. */
export function cardsSeen(turn, onPlay = true) {
    return HAND + (onPlay ? turn - 1 : turn);
}

/** Probabilité d'avoir vu au moins `copies` exemplaires d'une carte (qui en compte K dans un paquet de N) au tour donné. */
export function drawByTurn(N, K, turn, { onPlay = true, copies = 1 } = {}) {
    return hypergeometricAtLeast(N, K, cardsSeen(turn, onPlay), copies);
}

/** Tableau pour chaque carte : probabilité de l'avoir vue aux tours 1 à `maxTurn`. */
export function drawTable(entries, { maxTurn = 6, onPlay = true } = {}) {
    const N = entries.reduce((s, e) => s + e.quantity, 0);
    return entries.map(e => ({ fullName: e.fullName, quantity: e.quantity, byTurn: Array.from({ length: maxTurn }, (_, i) => drawByTurn(N, e.quantity, i + 1, { onPlay })) }));
}
