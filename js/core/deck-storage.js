// js/core/deck-storage.js
// Garde le deck en cours dans le navigateur (localStorage) pour le retrouver
// après un rechargement ou à la réouverture de l'appli installée.
// Chaque carte est enregistrée avec son identifiant d'impression, indépendant de la langue.
import Deck from './deck.js';
import { copyLimit } from './deck-rules.js';

const KEY = 'lorcana-current-deck';

export function saveDeck(deck, cardDB) {
    try {
        const cards = deck.cards.map(({ fullName, quantity }) => {
            const card = cardDB.getCardById(fullName);
            return { fullName, quantity, print: card ? String(card.id) : null };
        });
        localStorage.setItem(KEY, JSON.stringify({ v: 1, cards }));
    } catch (_) { /* stockage plein ou indisponible : on ignore */ }
}

export function loadDeck(cardDB) {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (_) { return null; }
    if (!saved || !Array.isArray(saved.cards) || saved.cards.length === 0) return null;
    const deck = new Deck();
    saved.cards.forEach(({ fullName, quantity, print }) => {
        const card = (print && cardDB.getCardByPrint && cardDB.getCardByPrint(print)) || cardDB.getCardById(fullName);
        const qty = Math.max(1, Number(quantity) || 1);
        deck.addCard(card ? card.fullName : fullName, qty, copyLimit(card));
    });
    return deck;
}
