import { simulateGameFromList, normalizeCard, createRng } from '../simulation/game-simulator.js';
import { DECK_SIZE, MAX_COPIES, copyLimit } from '../core/deck-rules.js';



function resolveCard(fullName, cardDB) {
    const card = cardDB.getCardById(fullName);
    if (!card) throw new Error(`Carte introuvable : ${fullName}`);
    return normalizeCard(card);
}

/**
 * Construit une variante du deck où `targetFullName` a `quantity` exemplaires.
 * Pour garder 60 cartes sans introduire de carte artificielle, les autres cartes
 * du deck absorbent la différence (on en ajoute ou on en retire, les plus
 * nombreuses d'abord). Exporté pour les tests.
 */
export function buildVariantDeck(originalDeck, targetFullName, quantity, cardDB, deckSize = DECK_SIZE) {
    const others = originalDeck.cards
        .filter(c => c.fullName !== targetFullName && c.quantity > 0)
        .map(c => ({ card: resolveCard(c.fullName, cardDB), quantity: c.quantity }));

    let total = others.reduce((s, c) => s + c.quantity, 0) + quantity;
    const target = Math.max(deckSize, originalDeck.cards.reduce((s, c) => s + c.quantity, 0));

    if (others.length > 0) {
        let guard = 1000;
        while (total !== target && guard-- > 0) {
            if (total < target) {
                others.sort((a, b) => a.quantity - b.quantity); // on complète les moins nombreuses
                others[0].quantity++;
                total++;
            } else {
                others.sort((a, b) => b.quantity - a.quantity); // on retire aux plus nombreuses
                if (others[0].quantity <= 0) break;
                others[0].quantity--;
                total--;
            }
        }
    }

    const list = others.filter(c => c.quantity > 0);
    if (quantity > 0) list.push({ card: resolveCard(targetFullName, cardDB), quantity });
    return list;
}

const MAX_TURNS = 10;

/**
 * Évalue une liste de cartes sur `simulations` parties.
 * Avec `seed`, chaque variante voit la même suite aléatoire de parties,
 * ce qui réduit fortement le bruit quand on compare des variantes.
 */
export function evaluateVariant(cardList, simulations = 500, seed = 1) {
    let totalLore = 0;
    let totalStableInk = 0;
    let totalBoardSize = 0;
    let totalLoreT6 = 0;
    let totalTurns = 0;

    for (let i = 0; i < simulations; i++) {
        const rng = createRng(seed * 100003 + i);
        const result = simulateGameFromList(cardList, { maxTurns: MAX_TURNS, rng });
        totalLore += result.lore;
        // Une partie qui n'atteint pas 20 lore compte pour le dernier tour simulé.
        totalTurns += result.lore >= 20 ? result.turn : MAX_TURNS + 1;
        totalBoardSize += result.boardSize;
        const cum = result.metrics.cumulativeLoreByTurn;
        totalLoreT6 += cum[Math.min(5, cum.length - 1)] || 0;

        const inkByTurn = result.metrics.inkByTurn;
        let stable = true;
        for (let t = 0; t < Math.min(4, inkByTurn.length); t++) {
            if (inkByTurn[t] < t + 1) { stable = false; break; }
        }
        if (stable) totalStableInk++;
    }

    const avgLore = totalLore / simulations;
    const inkStability = totalStableInk / simulations;
    const avgLoreT6 = totalLoreT6 / simulations;
    const avgTurns = totalTurns / simulations;
    return {
        avgLore,
        avgLoreT6,
        avgTurns,
        inkStability,
        avgBoardSize: totalBoardSize / simulations,
        // Lore total, avec un bonus pour la vitesse (les parties s'arrêtent à 20 lore : sans lui,
        // deux decks rapides seraient à égalité), un départ rapide et une encre régulière.
        score: avgLore + 2 * (MAX_TURNS + 1 - avgTurns) + 0.5 * avgLoreT6 + 4 * inkStability
    };
}

/**
 * Optimise la quantité de chaque carte d'un deck.
 * @param {Deck} deck
 * @param {CardDatabase} cardDB
 * @param {number} [simulations=500]
 * @returns {Array<{ fullName: string, currentQuantity: number, bestQuantity: number, results: Array }>}
 */
export function optimizeCopies(deck, cardDB, simulations = 500, onProgress) {
    const optimizationResults = [];

    deck.cards.forEach(({ fullName, quantity: currentQuantity }, cardIndex) => {
        const variantResults = [];
        // Uniquement des quantités légales (certaines cartes sont limitées à 2 exemplaires).
        const max = Math.min(MAX_COPIES, copyLimit(cardDB.getCardById(fullName)));
        const quantities = Array.from({ length: max }, (_, i) => i + 1);
        if (currentQuantity > max) quantities.push(currentQuantity);
        for (const qty of quantities) {
            try {
                const cardList = buildVariantDeck(deck, fullName, qty, cardDB);
                const perf = evaluateVariant(cardList, simulations, cardIndex + 1);
                variantResults.push({ quantity: qty, ...perf });
            } catch (e) {
                console.error(`Erreur pour ${fullName} x${qty}`, e);
            }
        }
        if (variantResults.length === 0) return;

        // On ne recommande un changement que s'il apporte un gain net (> 1 %).
        const current = variantResults.find(r => r.quantity === currentQuantity) || variantResults[0];
        const top = variantResults.reduce((a, b) => (b.score > a.score ? b : a));
        const best = top.score > current.score * 1.01 ? top : current;

        optimizationResults.push({
            fullName,
            currentQuantity,
            bestQuantity: best.quantity,
            results: variantResults
        });
        onProgress?.((cardIndex + 1) / deck.cards.length);
    });

    return optimizationResults;
}
