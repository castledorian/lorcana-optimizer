// js/analyzers/tasks.js
// Calculs lourds de la page Analyse : mêmes fonctions dans le worker et en repli sur le fil principal.
import { evaluateCardPerformance } from './card-performance-evaluator.js';
import { optimizeCopies } from '../optimizer/copy-optimizer.js';
import { suggestReplacements } from '../optimizer/replacement-suggester.js';
import Deck from '../core/deck.js';

/**
 * @param {'performance'|'optimize'|'replace'} task
 * @param {{ deck: Array, cards: Object[], winrates: Object }} payload - `cards` : la première carte de chaque nom fait foi
 */
export function runTask(task, { deck: entries, cards, winrates = {} }, onProgress) {
    const byName = new Map();
    cards.forEach(c => { if (!byName.has(c.fullName)) byName.set(c.fullName, c); });
    const db = { cards, getCardById: name => byName.get(name) };
    const deck = new Deck();
    deck.cards = entries.map(e => ({ ...e }));
    if (task === 'performance') return evaluateCardPerformance(deck, db, 2000);
    if (task === 'optimize') return optimizeCopies(deck, db, 1500, onProgress);
    if (task === 'replace') {
        return suggestReplacements(deck, db, { maxSuggestions: 5, simulations: 1000, getWinrate: c => winrates[c.fullName] ?? null });
    }
    throw new Error(`Tâche inconnue : ${task}`);
}
