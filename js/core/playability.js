// js/core/playability.js
// Classe les cartes jouables / injouables. Les cartes injouables sont les méchants
// des boîtes de jeu « Illumineer's Quest » (extensions Q1, Q2, Q3…) : elles n'ont pas
// d'encre (couleur vide) et ne sont autorisées dans aucun format.
// Module partagé par le site et par scripts/update-cards.mjs.

export function isQuestSet(setCode) {
    return /^Q\d*/i.test(String(setCode || ''));
}

export function isPlayableCard(card) {
    if (!card) return false;
    if (!card.color) return false;
    if (isQuestSet(card.setCode)) return false;
    return true;
}

/** Pourquoi une carte est injouable (texte court, en français), ou null. */
export function unplayableReason(card) {
    if (isPlayableCard(card)) return null;
    if (isQuestSet(card?.setCode)) return "Carte de boîte de jeu (Illumineer's Quest), non jouable en deck";
    return 'Carte sans encre, non jouable en deck';
}

/** Ajoute `playable` à chaque carte (sur place) et renvoie le tableau. */
export function markPlayability(cards) {
    cards.forEach(card => { card.playable = isPlayableCard(card); });
    return cards;
}

/** Extensions principales triées de la plus récente à la plus ancienne (les quêtes à la fin). */
export function compareSetCodesDesc(a, b) {
    const qa = isQuestSet(a), qb = isQuestSet(b);
    if (qa !== qb) return qa ? 1 : -1;
    const na = parseInt(String(a).replace(/\D/g, ''), 10) || 0;
    const nb = parseInt(String(b).replace(/\D/g, ''), 10) || 0;
    return nb - na;
}

/** Cartes : extension la plus récente d'abord, puis numéro croissant dans l'extension. */
export function compareCardsBySetDesc(a, b) {
    return compareSetCodesDesc(a.setCode, b.setCode) || (Number(a.number) || 0) - (Number(b.number) || 0);
}
