// js/core/rarity.js
// Rang de rareté (1 = la plus courante) indépendant de la langue des données.
const GROUPS = [
    ['common', 'commune', 'gewöhnlich', 'comune'],
    ['uncommon', 'inhabituelle', 'ungewöhnlich', 'non comune'],
    ['rare', 'selten', 'rara'],
    ['super rare', 'très rare', 'episch', 'super rara'],
    ['legendary', 'légendaire', 'legendär', 'leggendaria'],
    ['epic', 'épique', 'mythisch', 'epica'],
    ['enchanted', 'enchantée', 'verzaubert', 'incantata'],
    ['iconic', 'iconique', 'ikonisch', 'iconica'],
    ['special', 'spécial', 'spéciale', 'speziell', 'speciale']
];

const RANKS = new Map();
GROUPS.forEach((names, i) => names.forEach(n => RANKS.set(n, i + 1)));

export function rarityRank(card) {
    return RANKS.get(String(card?.rarity || '').toLowerCase()) || 0;
}

/** Rang pour le tri : les promos « Special » ne sont pas un palier de rareté, elles passent après les communes. */
export function raritySortRank(card) {
    const r = rarityRank(card);
    return r === 9 ? 0.5 : r;
}

/** Du plus rare au plus courant, puis extension récente, puis numéro. */
export function compareByRarityDesc(a, b, tieBreak) {
    return rarityRank(b) - rarityRank(a) || tieBreak(a, b);
}
