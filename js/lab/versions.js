// js/lab/versions.js
// Versions nommées d'un deck (localStorage), noms de cartes en anglais pour rester indépendantes de la langue.
const KEY = 'lorcana-deck-versions';
const MAX = 30;

const defaultStorage = () => (typeof localStorage !== 'undefined' ? localStorage : null);

export function listVersions(storage = defaultStorage()) {
    try {
        const v = JSON.parse(storage?.getItem(KEY) || '[]');
        return Array.isArray(v) ? v : [];
    } catch (_) { return []; }
}

function write(list, storage) {
    try { storage?.setItem(KEY, JSON.stringify(list.slice(0, MAX))); return true; } catch (_) { return false; }
}

/** Enregistre une version (la plus récente en premier). `cards` = [{ fullName (en), quantity }]. */
export function saveVersion(name, cards, storage = defaultStorage(), now = Date.now()) {
    const clean = cards.filter(c => c.quantity > 0).map(c => ({ fullName: c.fullName, quantity: c.quantity }));
    const list = listVersions(storage);
    const v = { id: `v${now}-${list.length}`, name: String(name || '').trim() || `Version ${list.length + 1}`, date: now, cards: clean };
    write([v, ...list], storage);
    return v;
}

export function deleteVersion(id, storage = defaultStorage()) {
    return write(listVersions(storage).filter(v => v.id !== id), storage);
}

/** Différences entre deux listes de cartes : ajouts, retraits et changements de quantité de B par rapport à A. */
export function diffCards(a, b) {
    const ma = new Map(a.map(c => [c.fullName, c.quantity])), mb = new Map(b.map(c => [c.fullName, c.quantity]));
    const added = [], removed = [], changed = [];
    for (const [n, q] of mb) {
        if (!ma.has(n)) added.push({ fullName: n, quantity: q });
        else if (ma.get(n) !== q) changed.push({ fullName: n, from: ma.get(n), to: q });
    }
    for (const [n, q] of ma) if (!mb.has(n)) removed.push({ fullName: n, quantity: q });
    return { added, removed, changed };
}
