// js/core/meta-decks.js
// Decks méta réels, collés à la main depuis un site de statistiques (duels.ink…).
// Format du texte collé : plusieurs decks, chacun précédé d'une ligne d'en-tête « === … » :
//     === Amber/Steel Steelsong | WR 54.2 % | 1200 parties
//     4 Nom de carte - Version
//     …
// L'en-tête donne le nom de l'archétype, puis (facultatif) le taux de victoire et le nombre de
// parties, séparés par « | ». Les cartes passent par l'import de deck du site : un nom non
// reconnu n'est jamais deviné, il est signalé.
import { importDeckFromText } from './deck-io.js';

const HEADER = /^\s*={2,}\s*(.*?)\s*=*\s*$/;
const num = s => parseFloat(String(s).replace(',', '.'));

/** Lit une ligne d'en-tête : nom, taux de victoire (%) et nombre de parties s'ils sont donnés. */
export function parseHeader(text) {
    const parts = String(text).split('|').map(p => p.trim()).filter(Boolean);
    const out = { archetype: parts[0] || '', winrate: null, games: null };
    for (const part of parts.slice(1)) {
        let m;
        if ((m = part.match(/(\d+(?:[.,]\d+)?)\s*%/)) || (m = part.match(/^(?:wr|win\s*rate|winrate|taux(?: de victoire)?|victoires?)\s*:?\s*(\d+(?:[.,]\d+)?)/i))) {
            out.winrate = num(m[1]);
        } else if ((m = part.match(/(\d[\d\s.,]*)\s*(?:parties|games|matchs?|matches|jeux)\b/i)) || (m = part.match(/^(?:parties|games|matchs?|matches)\s*:?\s*(\d[\d\s.,]*)/i))) {
            out.games = parseInt(m[1].replace(/[\s.,]/g, ''), 10);
        }
    }
    return out;
}

/** Découpe le texte collé en blocs { archetype, winrate, games, text }. */
export function splitMetaPaste(text) {
    const blocks = [];
    let current = null;
    for (const line of String(text ?? '').split(/\r?\n/)) {
        const m = line.match(HEADER);
        if (m && m[1]) {
            current = { ...parseHeader(m[1]), text: '' };
            blocks.push(current);
        } else if (current) {
            current.text += line + '\n';
        }
    }
    return blocks;
}

/**
 * Importe tous les decks collés. Les noms de cartes sont rendus en anglais (identifiants du moteur).
 * @returns {Promise<{ decks: Array, problems: Array<{archetype: string, kind: string, detail: string}> }>}
 */
export async function importMetaDecks(text, cardDB) {
    const decks = [];
    const problems = [];
    const en = await cardDB.fetchLanguage('en');
    for (const block of splitMetaPaste(text)) {
        const name = block.archetype;
        const r = await importDeckFromText(block.text, cardDB);
        r.unknown.forEach(l => problems.push({ archetype: name, kind: 'inconnue', detail: l }));
        r.ambiguous.forEach(a => problems.push({ archetype: name, kind: 'ambiguë', detail: `${a.line} → ${a.candidates.join(' ; ')}` }));
        r.corrected.forEach(c => problems.push({ archetype: name, kind: 'corrigée', detail: `${c.line} → ${c.to}` }));
        r.warnings.forEach(w => problems.push({ archetype: name, kind: 'avertissement', detail: w }));
        const entries = r.deck.cards.map(({ fullName, quantity }) => ({
            fullName: cardDB.translateFullName(fullName, cardDB.language, 'en'),
            quantity
        }));
        const colors = [...new Set(entries.flatMap(e => String(en.byName.get(e.fullName)?.color || '').split('-')).filter(Boolean))].sort();
        decks.push({ archetype: name, colors, winrate: block.winrate, games: block.games, total: r.total, entries });
    }
    return { decks, problems };
}

/** Problèmes qui empêchent l'enregistrement (une carte corrigée est seulement signalée). */
export const isBlocking = p => p.kind === 'inconnue' || p.kind === 'ambiguë' || /contient \d+ cartes/.test(p.detail);

/** Part de cartes communes entre deux listes { fullName, quantity } (0 à 1, sur 60). */
export function deckSimilarity(a, b) {
    const qty = new Map(b.map(e => [e.fullName, e.quantity]));
    const shared = a.reduce((s, e) => s + Math.min(e.quantity, qty.get(e.fullName) || 0), 0);
    const size = Math.max(60, a.reduce((s, e) => s + e.quantity, 0), b.reduce((s, e) => s + e.quantity, 0));
    return shared / size;
}

/**
 * Decks méta les plus proches d'une liste (noms anglais), du plus proche au moins proche,
 * avec les cartes de la liste méta qui manquent et celles en trop.
 */
export function closestMetaDecks(entries, metaDecks, count = 3) {
    return metaDecks
        .map(meta => {
            const mine = new Map(entries.map(e => [e.fullName, e.quantity]));
            const theirs = new Map(meta.entries.map(e => [e.fullName, e.quantity]));
            const missing = meta.entries.filter(e => (mine.get(e.fullName) || 0) < e.quantity)
                .map(e => ({ fullName: e.fullName, quantity: e.quantity - (mine.get(e.fullName) || 0) }));
            const extra = entries.filter(e => (theirs.get(e.fullName) || 0) < e.quantity)
                .map(e => ({ fullName: e.fullName, quantity: e.quantity - (theirs.get(e.fullName) || 0) }));
            return { deck: meta, similarity: deckSimilarity(entries, meta.entries), missing, extra };
        })
        .sort((x, y) => y.similarity - x.similarity)
        .slice(0, count);
}

/** « duels.ink · Infinity BO1 · collecté le 10/12/2026 » */
export function sourceLabel(info) {
    if (!info) return '';
    const date = /^\d{4}-\d{2}-\d{2}$/.test(info.collected || '') ? info.collected.split('-').reverse().join('/') : info.collected;
    return [info.source, info.format, date && `collecté le ${date}`].filter(Boolean).join(' · ');
}
