// js/core/deck-rules.js
// Règles de construction d'un deck, au même endroit pour toutes les vues et tous les calculs.

export const DECK_SIZE = 60;
export const MAX_COPIES = 4;

/**
 * Exemplaires autorisés d'une carte. La base ne renseigne `maxCopiesInDeck` que pour les
 * exceptions : un nombre (Pantoufle de verre : 2, Chiot dalmatien : 99) ou null (sans limite, Microbots).
 */
export function copyLimit(card) {
    if (!card || !('maxCopiesInDeck' in card)) return MAX_COPIES;
    return card.maxCopiesInDeck ?? 99;
}
