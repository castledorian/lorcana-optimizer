// js/lab/collection.js
// Collection du joueur (localStorage, noms anglais) : cartes manquantes pour finir un deck, classement des decks méta.
const KEY = 'lorcana-collection';
const defaultStorage = () => (typeof localStorage !== 'undefined' ? localStorage : null);

/** { fullName: quantité } */
export function loadCollection(storage = defaultStorage()) {
    try {
        const o = JSON.parse(storage?.getItem(KEY) || '{}');
        const out = {};
        for (const [k, v] of Object.entries(o || {})) if (Number.isFinite(v) && v > 0) out[k] = Math.min(4, Math.floor(v));
        return out;
    } catch (_) { return {}; }
}

export function saveCollection(owned, storage = defaultStorage()) {
    try { storage?.setItem(KEY, JSON.stringify(owned)); return true; } catch (_) { return false; }
}

/** Ajoute des exemplaires (plafonnés à 4 par carte) ; `replace` repart d'une collection vide. */
export function mergeCollection(owned, entries, { replace = false } = {}) {
    const out = replace ? {} : { ...owned };
    for (const { fullName, quantity } of entries) out[fullName] = Math.min(4, (out[fullName] || 0) + quantity);
    return out;
}

/** Cartes manquantes pour jouer `entries` avec la collection `owned`. */
export function missingFor(entries, owned) {
    const missing = [];
    let need = 0, have = 0;
    for (const { fullName, quantity } of entries) {
        const got = Math.min(quantity, owned[fullName] || 0);
        need += quantity; have += got;
        if (got < quantity) missing.push({ fullName, quantity: quantity - got });
    }
    return { missing, missingTotal: need - have, owned: have, total: need, ratio: need ? have / need : 1 };
}

/** Decks classés du plus complet au moins complet (à égalité, plus fort taux de victoire d'abord). */
export function rankDecks(decks, owned) {
    return decks.map(d => ({ deck: d, ...missingFor(d.entries, owned) }))
        .sort((a, b) => a.missingTotal - b.missingTotal || (b.deck.winrate ?? -1) - (a.deck.winrate ?? -1));
}
