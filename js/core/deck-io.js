// js/core/deck-io.js
// Import / export de decks au format texte de duels.ink / dreamborn.ink :
//     4 Winnie l'Ourson - Archimage mellifique
//     4 LIBÉRÉE, DÉLIVRÉE
// La reconnaissance des cartes ne dépend ni des accents, ni de la casse, ni des apostrophes
// ou tirets typographiques, ni de « & » / « &amp; ». Une carte n'est jamais devinée : en cas
// de doute elle est signalée (inconnue, ambiguë ou corrigée) au lieu d'être remplacée en silence.
import { store } from '../store.js';
import Deck from './deck.js';
import { copyLimit } from './deck-rules.js';

const LANGS = ['fr', 'en', 'de', 'it'];

/** Clé de comparaison : sans accents, sans ponctuation, en minuscules. */
export function normalizeName(text) {
    return String(text ?? '')
        .replace(/&amp;/gi, '&')
        .normalize('NFD').replace(/[̀-ͯ]/g, '')
        .toLowerCase()
        .replace(/œ/g, 'oe').replace(/æ/g, 'ae').replace(/ß/g, 'ss')
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();
}

/**
 * Découpe le texte en lignes de cartes. Accepte « 4 Nom », « 4x Nom », « Nom x4 »,
 * un suffixe d'extension « (13-5) » / « [13/5] », et ignore titres, commentaires et lignes vides.
 */
export function parseDeckLines(text) {
    const lines = String(text ?? '').replace(/&amp;/gi, '&').split(/\r?\n/);
    const out = [];
    for (const original of lines) {
        const line = original.trim();
        if (!line || /^(\/\/|#|--)/.test(line) || /^(deck|name|nom)\s*:/i.test(line)) continue;
        let m = line.match(/^(\d+)\s*[x×]?\s+(.+)$/i);
        let qty, rest;
        if (m) { qty = +m[1]; rest = m[2]; }
        else if ((m = line.match(/^(.+?)\s+[x×]\s*(\d+)$/i))) { qty = +m[2]; rest = m[1]; }
        else continue; // titre de section (« Characters (20) », « Actions »…)
        let print = null;
        const pm = rest.match(/\s*[(\[]\s*([A-Za-z]?\d+)\s*[-\/#]\s*(\d+)\s*[)\]]\s*$/);
        if (pm) { print = `${pm[1].toUpperCase()}#${+pm[2]}`; rest = rest.slice(0, pm.index); }
        rest = rest.trim();
        if (rest) out.push({ qty, name: rest, print, line });
    }
    return out;
}

/** Index de recherche d'une langue, mis en cache sur l'entrée de langue. */
function indexFor(entry) {
    if (entry._deckIndex) return entry._deckIndex;
    const full = new Map();   // nom complet normalisé → fullName[]
    const bare = new Map();   // nom sans version normalisé → fullName[]
    const push = (map, key, fullName) => {
        if (!key) return;
        const list = map.get(key);
        if (!list) map.set(key, [fullName]);
        else if (!list.includes(fullName)) list.push(fullName);
    };
    for (const card of entry.cards) {
        push(full, normalizeName(card.fullName), card.fullName);
        push(bare, normalizeName(card.name), card.fullName);
    }
    entry._deckIndex = { full, bare };
    return entry._deckIndex;
}

/**
 * Plusieurs noms complets peuvent se normaliser pareil (réimpressions écrites différemment :
 * « Libérée, délivrée » en extension 1, « Libérée, Délivrée » en extension 11). On garde celui
 * écrit à l'identique, sinon la réimpression la plus récente.
 */
function pickPrinting(entry, names, typed) {
    if (names.length === 1) return names[0];
    const wanted = String(typed).replace(/&amp;/gi, '&').trim();
    const identical = names.find(n => n === wanted);
    if (identical) return identical;
    const order = n => { const c = entry.byName.get(n); return /^\d+$/.test(c?.setCode) ? parseInt(c.setCode, 10) : -1; };
    return names.slice().sort((a, b) => order(b) - order(a))[0];
}

function levenshtein(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
        const cur = [i];
        let rowMin = i;
        for (let j = 1; j <= b.length; j++) {
            cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
            if (cur[j] < rowMin) rowMin = cur[j];
        }
        if (rowMin > max) return max + 1;
        prev = cur;
    }
    return prev[b.length];
}

/**
 * Cherche une carte dans une langue : par impression (extension + numéro), puis nom complet,
 * puis nom sans version (si unique), puis correction orthographique (distance ≤ 2, unique).
 * @returns {{ status: 'ok'|'ambiguous'|'corrected'|'unknown', fullName?: string, candidates?: string[] }}
 */
function lookup(entry, { name, print }) {
    if (print) {
        const byPrint = entry.bySetNumber.get(print);
        if (byPrint) return { status: 'ok', fullName: byPrint.fullName };
    }
    const { full, bare } = indexFor(entry);
    const key = normalizeName(name);
    if (!key) return { status: 'unknown' };
    const exact = full.get(key);
    if (exact) return { status: 'ok', fullName: pickPrinting(entry, exact, name) };
    const noVersion = bare.get(key);
    if (noVersion) {
        return noVersion.length === 1
            ? { status: 'ok', fullName: noVersion[0] }
            : { status: 'ambiguous', candidates: noVersion.slice(0, 8) };
    }
    // Correction d'une faute de frappe : seulement si une seule carte est à distance minimale
    let best = 3, bestNames = [];
    for (const [k, names] of full) {
        const d = levenshtein(key, k, 2);
        if (d < best) { best = d; bestNames = names.slice(); }
        else if (d === best) bestNames.push(...names);
    }
    if (best <= 2 && bestNames.length === 1) return { status: 'corrected', fullName: bestNames[0] };
    return { status: 'unknown' };
}

/**
 * @param {string} text
 * @param {Object} [cardDB] base de cartes (par défaut celle du site)
 * @returns {Promise<{ deck: Deck, unknown: string[], ambiguous: Array, corrected: Array, warnings: string[], total: number }>}
 */
export async function importDeckFromText(text, cardDB = store.cardDB) {
    const deck = new Deck();
    const result = { deck, unknown: [], ambiguous: [], corrected: [], warnings: [], total: 0 };
    if (!cardDB || !cardDB.ready) {
        result.unknown.push('Base de données non chargée.');
        return result;
    }
    const lang = cardDB.language;
    const active = cardDB.byLanguage.get(lang);
    const lines = parseDeckLines(text);
    const totals = new Map();

    for (const item of lines) {
        let hit = lookup(active, item);
        let fullName = hit.fullName;

        // Pas trouvée dans la langue du site : on essaie les autres langues et on traduit via extension + numéro
        if (hit.status === 'unknown' || hit.status === 'ambiguous') {
            for (const other of LANGS) {
                if (other === lang) continue;
                let entry = cardDB.byLanguage.get(other);
                if (!entry && cardDB.fetchLanguage) {
                    try { entry = await cardDB.fetchLanguage(other); } catch (_) { entry = null; }
                }
                if (!entry) continue;
                const found = lookup(entry, { ...item, print: null });
                if (found.status === 'ok') {
                    const card = entry.byName.get(found.fullName);
                    const mine = card && active.byPrint.get(String(card.id));
                    if (mine) { hit = { status: 'ok', fullName: mine.fullName }; fullName = mine.fullName; break; }
                }
            }
        }

        if (hit.status === 'ok' || hit.status === 'corrected') {
            if (hit.status === 'corrected') result.corrected.push({ line: item.name, to: fullName });
            totals.set(fullName, (totals.get(fullName) || 0) + item.qty);
        } else if (hit.status === 'ambiguous') {
            result.ambiguous.push({ line: item.name, candidates: hit.candidates });
        } else {
            result.unknown.push(item.name);
        }
    }

    for (const [fullName, qty] of totals) {
        const limit = copyLimit(active.byName.get(fullName));
        if (qty > limit) result.warnings.push(`${fullName} : ${qty} exemplaires demandés, ${limit} maximum.`);
        deck.addCard(fullName, qty, limit);
    }
    result.total = deck.getTotalCards();
    if (result.total > 0 && result.total !== 60) result.warnings.push(`Le deck contient ${result.total} cartes (60 attendues).`);
    return result;
}

/**
 * Exporte au format duels.ink : « 4 Nom - Version », une carte par ligne, dans la langue du site.
 * Tri : coût croissant, puis nom (comme une liste de deck lisible).
 */
export function exportDeckToText(deck, cardDB = store.cardDB) {
    if (!deck || deck.getTotalCards() === 0) return '';
    if (!cardDB || !cardDB.ready) return '';
    const entries = deck.cards.map(({ fullName, quantity }) => ({ fullName, quantity, card: cardDB.getCardById(fullName) }));
    entries.sort((a, b) => (a.card?.cost ?? 99) - (b.card?.cost ?? 99) || a.fullName.localeCompare(b.fullName, cardDB.language));
    return entries.map(e => `${e.quantity} ${e.card ? e.card.fullName : e.fullName}`).join('\n');
}
