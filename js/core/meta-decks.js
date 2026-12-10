// js/core/meta-decks.js
// Decks méta réels, collés à la main depuis un site de statistiques (duels.ink…).
// Format du texte collé : plusieurs decks, chacun précédé d'une ligne d'en-tête « === … » :
//     === Amber/Steel Steelsong | WR 54.2 % | 1200 parties
//     4 Nom de carte - Version
//     …
// L'en-tête donne le nom de l'archétype, puis (facultatif) le taux de victoire et le nombre de
// parties, séparés par « | ». Les cartes passent par l'import de deck du site : un nom non
// reconnu n'est jamais deviné, il est signalé.
import { importDeckFromText, parseDeckLines, normalizeName } from './deck-io.js';

const HEADER = /^\s*={2,}\s*(.*?)\s*=*\s*$/;
const ARCHETYPE = /^\s*arch[ée]types?\s*:?\s+(\S.*?)\s*$/i;
const STAT_LINE = /^\s*[+\-−]?\s*\d[\d\s.,]*\s*%?\s*$/;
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

/**
 * Découpe le texte collé en blocs { archetype, winrate, games, text }.
 * Avec des en-têtes « === », un bloc par en-tête ; sans en-tête, un deck par bloc séparé
 * par une ligne vide (archetype vide : nommé ensuite d'après ses encres).
 */
export function splitMetaPaste(text) {
    const lines = String(text ?? '').split(/\r?\n/);
    if (lines.some(l => ARCHETYPE.test(l))) return splitStatsPage(lines);
    if (!lines.some(l => HEADER.test(l) && l.match(HEADER)[1])) {
        return String(text ?? '').split(/\r?\n\s*\r?\n/)
            .filter(chunk => parseDeckLines(chunk).length > 0)
            .map(chunk => ({ archetype: '', winrate: null, games: null, text: chunk.trim() + '\n' }));
    }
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
 * Page de statistiques copiée en entier (Ctrl+A) : chaque bloc commence par « Archétype Amber/Steel »,
 * puis des chiffres sur des lignes seules (« 186 » / « decks », « 2 867 » / « parties », « 60.0% »,
 * variations « +5.1% »), puis la liste « 4 Nom - Version (2-3) ». Le reste de la page est ignoré.
 * Le taux de victoire retenu est le premier pourcentage sans signe après « parties ».
 */
function splitStatsPage(lines) {
    const blocks = [];
    let cur = null;
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i].trim();
        const m = line.match(ARCHETYPE);
        if (m) { cur = { archetype: m[1], winrate: null, games: null, decks: null, text: '', afterGames: false }; blocks.push(cur); continue; }
        if (!cur || !line) continue;
        const prev = (lines.slice(0, i).reverse().find(l => l.trim()) || '').trim();
        if (/^(decks?|listes?)$/i.test(line) && STAT_LINE.test(prev)) { cur.decks = parseInt(prev.replace(/\D/g, ''), 10); continue; }
        if (/^(parties|games|matchs?|matches)$/i.test(line) && STAT_LINE.test(prev)) { cur.games = parseInt(prev.replace(/\D/g, ''), 10); cur.afterGames = true; continue; }
        if (STAT_LINE.test(line)) {
            if (cur.afterGames && cur.winrate === null && /%/.test(line) && !/^[+\-−]/.test(line)) cur.winrate = num(line.replace('%', '').trim());
            continue;
        }
        cur.text += line + '\n';
    }
    return blocks
        .filter(b => parseDeckLines(b.text).length > 0)
        .map(({ afterGames, ...b }) => b);
}

/**
 * Importe tous les decks collés. Les noms de cartes sont rendus en anglais (identifiants du moteur).
 * @returns {Promise<{ decks: Array, problems: Array<{archetype: string, kind: string, detail: string}> }>}
 */
export async function importMetaDecks(text, cardDB) {
    const decks = [];
    const problems = [];
    const en = await cardDB.fetchLanguage('en');
    const blocks = splitMetaPaste(text);
    for (const [i, block] of blocks.entries()) {
        const name = block.archetype || `Deck ${i + 1}`;
        // Une référence « (extension-numéro) » doit désigner la carte nommée : sinon on le signale.
        for (const item of parseDeckLines(block.text)) {
            const printed = item.print && en.bySetNumber.get(item.print);
            if (item.print && !printed) problems.push({ archetype: name, kind: 'inconnue', detail: `${item.line} (référence ${item.print.replace('#', '-')} introuvable)` });
            else if (printed && normalizeName(printed.fullName) !== normalizeName(item.name) && cardDB.language === 'en') {
                problems.push({ archetype: name, kind: 'ambiguë', detail: `${item.line} → la référence désigne ${printed.fullName}` });
            }
        }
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
        decks.push({ archetype: block.archetype, colors, winrate: block.winrate, games: block.games, ...(block.decks ? { lists: block.decks } : {}), total: r.total, entries });
    }
    return { decks: nameByInks(decks), problems };
}

const INK_FR = { Amber: 'Ambre', Amethyst: 'Améthyste', Emerald: 'Émeraude', Ruby: 'Rubis', Sapphire: 'Saphir', Steel: 'Acier' };

/**
 * Nomme les decks sans nom d'après leurs encres : « Ambre / Acier », puis « Ambre / Acier 2 »…
 * (seul renseignement fiable quand la liste collée n'a pas d'en-tête).
 */
export function nameByInks(decks) {
    const base = d => d.colors.length ? d.colors.map(c => INK_FR[c] || c).join(' / ') : 'Deck';
    const total = new Map(), seen = new Map();
    decks.forEach(d => { if (!d.archetype) total.set(base(d), (total.get(base(d)) || 0) + 1); });
    decks.forEach(d => { if (d.archetype) total.set(d.archetype, (total.get(d.archetype) || 0) + 1); });
    return decks.map(d => {
        if (d.archetype) {
            if (total.get(d.archetype) < 2) return d;
            const n = (seen.get(d.archetype) || 0) + 1;
            seen.set(d.archetype, n);
            return { ...d, archetype: `${d.archetype} ${n}` };
        }
        const b = base(d);
        const n = (seen.get(b) || 0) + 1;
        seen.set(b, n);
        return { ...d, archetype: total.get(b) > 1 ? `${b} ${n}` : b };
    });
}

/** Problèmes qui empêchent l'enregistrement (une carte corrigée, un deck de plus de 60 cartes sont seulement signalés). */
// Un deck Lorcana compte au moins 60 cartes (61 est légal) : seul un deck trop court bloque.
export const isBlocking = p => p.kind === 'inconnue' || p.kind === 'ambiguë'
    || (p.kind === 'avertissement' && Number((p.detail.match(/contient (\d+) cartes/) || [])[1]) < 60);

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
