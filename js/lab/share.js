// js/lab/share.js
// Partage d'un deck par lien : « ?d=123.4,456.2 » (identifiant d'impression . quantité), indépendant de la langue.
const MAX_ENTRIES = 100;

/** entries : [{ print, quantity }] → « id.quantité,id.quantité » (trié pour des liens stables). */
export function encodeDeck(entries) {
    return entries
        .filter(e => e.print != null && /^\d+$/.test(String(e.print)) && e.quantity > 0)
        .map(e => `${e.print}.${Math.min(99, Math.round(e.quantity))}`)
        .sort((a, b) => Number(a.split('.')[0]) - Number(b.split('.')[0]))
        .join(',');
}

/** Lit un code de partage ; renvoie null s'il est invalide. */
export function decodeDeck(code) {
    if (typeof code !== 'string' || !/^\d+\.[1-9]\d?(,\d+\.[1-9]\d?)*$/.test(code)) return null;
    const parts = code.split(',');
    if (parts.length > MAX_ENTRIES) return null;
    const seen = new Set(), out = [];
    for (const p of parts) {
        const [print, q] = p.split('.');
        if (seen.has(print)) return null;
        seen.add(print);
        out.push({ print, quantity: Number(q) });
    }
    return out;
}

/** Lien complet vers le deck builder pour la page `base` (URL actuelle sans paramètre ni ancre). */
export function shareUrl(base, entries) {
    return `${String(base).split('#')[0].split('?')[0]}?d=${encodeDeck(entries)}#deck`;
}
