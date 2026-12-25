// js/core/pool-filter.js
// Filtres de la liste du Deck Builder (fonction pure, testée).
import { cardInks, foldText } from './card-fields.js';

/** Coût « 7 » regroupe 7 et plus. */
export const costBucket = cost => Math.min(Number(cost) || 0, 7);

const folded = new WeakMap();
function searchable(card) {
    let t = folded.get(card);
    if (t === undefined) folded.set(card, t = foldText(card.searchText));
    return t;
}

/**
 * @param {Object[]} cards
 * @param {Object} f { query, inks: Set, costs: Set, inkableOnly }
 * Avec des encres choisies, seules restent les cartes jouables dans ces encres
 * (une carte bicolore demande ses deux encres).
 */
export function filterPool(cards, { query = '', inks, costs, inkableOnly = false } = {}) {
    const words = foldText(query).split(/\s+/).filter(Boolean);
    return cards.filter(card => {
        if (inkableOnly && !card.inkwell) return false;
        if (costs?.size && !costs.has(costBucket(card.cost))) return false;
        if (inks?.size && !cardInks(card).every(i => inks.has(i))) return false;
        if (!words.length) return true;
        const text = searchable(card);
        return words.every(w => text.includes(w));
    });
}
