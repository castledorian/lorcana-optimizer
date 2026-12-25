import { MAX_COPIES, copyLimit } from './deck-rules.js';

// js/core/deck.js (inchangé)
export default class Deck {
    constructor() {
        this.cards = []; // { fullName: string, quantity: number }
    }

    /**
     * Ajoute des exemplaires sans dépasser `limit` (voir copyLimit).
     * @returns {number} exemplaires réellement ajoutés
     */
    addCard(fullName, quantity = 1, limit = MAX_COPIES) {
        const existing = this.cards.find(c => c.fullName === fullName);
        const have = existing ? existing.quantity : 0;
        const added = Math.max(0, Math.min(quantity, limit - have));
        if (added === 0) return 0;
        if (existing) existing.quantity += added;
        else this.cards.push({ fullName, quantity: added });
        return added;
    }

    getQuantity(fullName) {
        return this.cards.find(c => c.fullName === fullName)?.quantity || 0;
    }

    /** Retire un exemplaire (la carte disparaît à zéro). */
    removeOne(fullName) {
        const existing = this.cards.find(c => c.fullName === fullName);
        if (!existing) return;
        if (existing.quantity > 1) existing.quantity--;
        else this.removeCard(fullName);
    }

    removeCard(fullName) {
        this.cards = this.cards.filter(c => c.fullName !== fullName);
    }

    getTotalCards() {
        return this.cards.reduce((sum, c) => sum + c.quantity, 0);
    }

    getColorDistribution(cardDB) {
        const colors = {};
        this.cards.forEach(({ fullName, quantity }) => {
            const card = cardDB.getCardById(fullName);
            if (!card) return;
            card.color.split('-').forEach(color => {
                colors[color] = (colors[color] || 0) + quantity;
            });
        });
        return colors;
    }

    getCostCurve(cardDB) {
        const curve = Array(10).fill(0);
        this.cards.forEach(({ fullName, quantity }) => {
            const card = cardDB.getCardById(fullName);
            if (!card) return;
            const cost = Math.min(card.cost || 0, 9);
            curve[cost] += quantity;
        });
        return curve;
    }

    getInkableRatio(cardDB) {
        let total = 0;
        let inkable = 0;
        this.cards.forEach(({ fullName, quantity }) => {
            const card = cardDB.getCardById(fullName);
            if (!card) return;
            total += quantity;
            if (card.inkwell) inkable += quantity;
        });
        return total > 0 ? (inkable / total * 100).toFixed(1) : 0;
    }

    /** Problèmes du deck ; `cardDB` permet de tenir compte des limites propres à certaines cartes. */
    validate(cardDB) {
        const errors = [];
        const totalCards = this.getTotalCards();
        if (totalCards < 60) errors.push("Le deck doit contenir au moins 60 cartes.");
        this.cards.forEach(({ fullName, quantity }) => {
            const limit = copyLimit(cardDB?.getCardById(fullName));
            if (quantity > limit) errors.push(`${fullName} : maximum ${limit} exemplaires.`);
        });
        return errors;
    }
}
