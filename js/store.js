// js/store.js
const LANG_KEY = 'lorcana-language';
const LANGS = ['fr', 'en', 'de', 'it'];

function readLanguage() {
    try {
        const saved = localStorage.getItem(LANG_KEY);
        if (LANGS.includes(saved)) return saved;
    } catch (_) { /* stockage indisponible */ }
    return 'fr';
}

class Store {
    constructor() {
        this.cardDB = null;          // Instance de CardDatabase
        this.language = readLanguage();
        this.currentDeck = null;     // Instance de Deck
        this.listeners = new Map(); // event -> Set(callback)
    }

    on(event, callback) {
        if (!this.listeners.has(event)) this.listeners.set(event, new Set());
        this.listeners.get(event).add(callback);
    }

    off(event, callback) {
        const cbs = this.listeners.get(event);
        if (cbs) cbs.delete(callback);
    }

    emit(event, data) {
        const cbs = this.listeners.get(event);
        if (cbs) cbs.forEach(cb => cb(data));
    }

    setLanguage(lang) {
        this.language = lang;
        try { localStorage.setItem(LANG_KEY, lang); } catch (_) { /* navigation privée */ }
        this.emit('language-changed', lang);
    }

    setDeck(deck) {
        this.currentDeck = deck;
        this.emit('deck-changed', deck);
    }
}

export const store = new Store();
