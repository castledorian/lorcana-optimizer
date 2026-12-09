// Petites fabriques de cartes et de decks pour les tests.
export function card(fullName, props = {}) {
    return { fullName, name: fullName, cost: 2, inkwell: true, type: 'Character', lore: 1, ...props };
}

export function makeDB(cards) {
    const byName = new Map(cards.map(c => [c.fullName, c]));
    return { getCardById: id => byName.get(id) };
}

export function makeDeck(entries) {
    return {
        cards: entries.map(([fullName, quantity]) => ({ fullName, quantity })),
        getTotalCards() { return this.cards.reduce((s, c) => s + c.quantity, 0); }
    };
}
