// js/optimizer/replacement-suggester.js
// Propose des remplacements de cartes : quelles cartes retirer, et quelles cartes
// des mêmes encres ajouter, en tenant compte de la courbe d'encre, de l'efficacité
// de la carte et (si disponibles) des winrates de la méta. Les meilleures paires
// sont ensuite validées par simulation (parties appariées).

import { normalizeCard } from '../simulation/game-simulator.js';
import { evaluateVariant } from './copy-optimizer.js';
import { copyLimit } from '../core/deck-rules.js';

/** Courbe cible pour 60 cartes (index = coût, 7 = 7 et plus). */
export const TARGET_CURVE = [0, 7, 12, 12, 10, 8, 5, 6];

const curveIndex = cost => Math.min(Math.max(Number(cost) || 0, 0), 7);

export function cardColors(card) {
    return String(card?.color || '').split('-').filter(Boolean);
}

export function isCoreLegal(card) {
    const core = card?.allowedInFormats?.Core;
    return core ? core.allowed === true : true;
}

export function isPlayable(card) {
    return card && card.playable !== false && cardColors(card).length > 0;
}

/** Les deux encres principales du deck. */
export function deckInks(deck, cardDB) {
    const counts = new Map();
    deck.cards.forEach(({ fullName, quantity }) => {
        const card = cardDB.getCardById(fullName);
        cardColors(card).forEach(c => counts.set(c, (counts.get(c) || 0) + quantity));
    });
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([c]) => c);
}

export function deckCurve(deck, cardDB) {
    const curve = new Array(8).fill(0);
    deck.cards.forEach(({ fullName, quantity }) => {
        const card = cardDB.getCardById(fullName);
        if (card) curve[curveIndex(card.cost)] += quantity;
    });
    return curve;
}

/**
 * Note intrinsèque d'une carte (≈ 0 à 10), indépendante du deck.
 * @param {Object} card - carte de la base
 * @param {Function} [getWinrate] - (card) => winrate en % ou null
 */
export function cardRating(card, getWinrate) {
    const c = normalizeCard(card);
    const cost = Math.max(1, c.cost);
    let rating = 0;

    if (c.type === 'Character') {
        rating += (c.lore / cost) * 6;                          // lore par point d'encre
        rating += ((c.strength + c.willpower) / cost) * 0.8;    // corps
        if (c.singer) rating += 0.5;
    } else if (c.type === 'Location') {
        rating += (c.lore / cost) * 5 + (c.willpower / cost) * 0.3;
    } else {
        rating += 3;                                            // actions/objets : effet non modélisé
        if (c.isSong) rating += 0.5;                            // chantable gratuitement
    }
    rating += c.draws * 1.2;
    if (c.inkwell) rating += 1;
    // Les capacités textuelles ont une valeur qu'on ne simule pas : petit bonus.
    const text = card.fullText || '';
    if (text.length > 0) rating += Math.min(1.5, text.length / 120);

    const wr = getWinrate ? getWinrate(card) : null;
    if (wr !== null && wr !== undefined && Number.isFinite(wr)) rating += (wr - 50) * 0.25;

    return rating;
}

/** Gain de courbe à retirer une carte de coût `outCost` et ajouter une de coût `inCost`. */
export function curveDelta(curve, outCost, inCost) {
    const total = curve.reduce((a, b) => a + b, 0) || 60;
    const target = TARGET_CURVE.map(t => (t * total) / 60);
    const dist = cv => cv.reduce((s, n, i) => s + Math.abs(n - target[i]), 0);
    const after = curve.slice();
    after[curveIndex(outCost)]--;
    after[curveIndex(inCost)]++;
    return dist(curve) - dist(after); // positif = la courbe se rapproche de la cible
}

function defaultWinrate(metaStore) {
    if (!metaStore || typeof metaStore.getCardWinrate !== 'function') return null;
    return card => {
        const wr = metaStore.getCardWinrate(card.fullName, card.id);
        return typeof wr === 'number' ? wr : null;
    };
}

/**
 * Suggère des remplacements.
 * @param {Deck} deck
 * @param {CardDatabase} cardDB - doit exposer `cards` et `getCardById`
 * @param {Object} [options]
 * @param {Object} [options.metaStore]
 * @param {number} [options.maxSuggestions=5]
 * @param {number} [options.simulations=300] - 0 pour ne pas valider par simulation
 * @param {boolean} [options.coreOnly=true] - uniquement les cartes légales en format Core
 * @returns {Array<{out: string, in: string, copies: number, ratingGain: number, curveGain: number, simGain: number|null, reasons: string[]}>}
 */
export function suggestReplacements(deck, cardDB, options = {}) {
    const maxSuggestions = options.maxSuggestions ?? 5;
    const simulations = options.simulations ?? 300;
    const coreOnly = options.coreOnly ?? true;
    const getWinrate = options.getWinrate ?? defaultWinrate(options.metaStore);

    const inks = deckInks(deck, cardDB);
    if (inks.length === 0) return [];
    const curve = deckCurve(deck, cardDB);
    const inDeck = new Set(deck.cards.map(c => c.fullName));

    // Candidats : cartes jouables, des encres du deck, absentes du deck, une par nom complet.
    const seen = new Set();
    const candidates = [];
    for (const card of cardDB.cards || []) {
        if (!isPlayable(card) || inDeck.has(card.fullName) || seen.has(card.fullName)) continue;
        if (coreOnly && !isCoreLegal(card)) continue;
        if (!cardColors(card).every(c => inks.includes(c))) continue;
        seen.add(card.fullName);
        candidates.push({ card, rating: cardRating(card, getWinrate) });
    }
    candidates.sort((a, b) => b.rating - a.rating);
    const pool = candidates.slice(0, 150);

    // Cartes du deck les plus faibles.
    const deckEntries = deck.cards
        .map(e => ({ ...e, card: cardDB.getCardById(e.fullName) }))
        .filter(e => e.card && e.quantity > 0)
        .map(e => ({ ...e, rating: cardRating(e.card, getWinrate) }))
        .sort((a, b) => a.rating - b.rating);
    const weakest = deckEntries.slice(0, Math.max(3, Math.ceil(deckEntries.length / 3)));

    // Plancher d'encrables : un échange ne doit pas faire passer le deck sous 44 sur 60
    // (ou sous son niveau actuel s'il est déjà plus bas).
    const inkableCount = deckEntries.reduce((s, e) => s + (e.card.inkwell ? e.quantity : 0), 0);
    const totalCount = deckEntries.reduce((s, e) => s + e.quantity, 0);
    const inkFloor = Math.min(inkableCount, Math.floor((44 * totalCount) / 60));

    // Paires (sortante, entrante) classées par gain de note + gain de courbe.
    const pairs = [];
    const isEffectCard = card => ['Action', 'Item'].includes(normalizeCard(card).type);
    for (const out of weakest) {
        for (const cand of pool) {
            // Le simulateur ne modélise pas les effets : une action ou un objet n'est
            // remplacé que par une autre action ou un autre objet.
            if (isEffectCard(out.card) !== isEffectCard(cand.card)) continue;
            if (copyLimit(cand.card) < out.quantity) continue;
            if (out.card.inkwell && !cand.card.inkwell && inkableCount - out.quantity < inkFloor) continue;
            const ratingGain = cand.rating - out.rating;
            const curveGain = curveDelta(curve, out.card.cost, cand.card.cost) * out.quantity;
            const total = ratingGain + curveGain * 0.15;
            if (total <= 0.5) continue;
            pairs.push({ out, cand, ratingGain, curveGain, total });
        }
    }
    pairs.sort((a, b) => b.total - a.total);

    // Les cartes les plus faibles choisissent en premier leur meilleur remplaçant ;
    // une seule suggestion par carte sortante et par carte entrante.
    const usedIn = new Set();
    const shortlist = [];
    for (const out of weakest) {
        const best = pairs.find(p => p.out === out && !usedIn.has(p.cand.card.fullName));
        if (!best) continue;
        usedIn.add(best.cand.card.fullName);
        shortlist.push(best);
        if (shortlist.length >= maxSuggestions * 2) break;
    }

    // Validation par simulation : même graine pour le deck de base et chaque variante.
    let baseScore = null;
    const baseList = deckEntries.map(e => ({ card: e.card, quantity: e.quantity }));
    if (simulations > 0 && shortlist.length > 0) {
        baseScore = evaluateVariant(baseList, simulations, 7).score;
    }

    const results = shortlist.map(p => {
        let simGain = null;
        if (baseScore !== null && !isEffectCard(p.out.card)) {
            const variant = baseList
                .filter(e => e.card.fullName !== p.out.fullName)
                .concat([{ card: p.cand.card, quantity: p.out.quantity }]);
            simGain = evaluateVariant(variant, simulations, 7).score - baseScore;
        }
        const reasons = [];
        if (p.ratingGain > 0.5) {
            reasons.push(isEffectCard(p.out.card) ? 'meilleure note (pioche, coût, encre, méta)' : 'meilleur rapport lore / coût et statistiques');
        }
        if (p.curveGain > 0) reasons.push(`rééquilibre la courbe (coût ${p.out.card.cost} → ${p.cand.card.cost})`);
        if (!p.out.card.inkwell && p.cand.card.inkwell) reasons.push('encrable');
        const wr = getWinrate ? getWinrate(p.cand.card) : null;
        if (wr !== null && wr > 50) reasons.push(`winrate méta ${wr.toFixed(1)} %`);
        if (isEffectCard(p.out.card)) reasons.push('effet non simulé : à juger selon votre plan de jeu');
        if (simGain !== null && simGain > 0) reasons.push(`+${simGain.toFixed(1)} au score de simulation`);
        return {
            out: p.out.fullName,
            in: p.cand.card.fullName,
            copies: p.out.quantity,
            ratingGain: p.ratingGain,
            curveGain: p.curveGain,
            simGain,
            score: p.total + (simGain ?? 0),
            reasons
        };
    });

    return results
        .filter(r => r.simGain === null || r.simGain > -0.5) // on écarte ce que la simulation contredit
        .sort((a, b) => b.score - a.score)
        .slice(0, maxSuggestions);
}
