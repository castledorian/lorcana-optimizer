// js/engine/cards.js
// Transforme une carte de la base en carte « moteur » : coûts, statistiques, mots-clés
// et effets reconnus. Tout ce qui n'est pas reconnu est signalé (`unparsed`) pour que
// la fidélité de la simulation soit mesurée et affichée honnêtement.

const TYPES = {
    character: 'Character', personnage: 'Character', charakter: 'Character', personaggio: 'Character',
    action: 'Action', aktion: 'Action', azione: 'Action',
    item: 'Item', objet: 'Item', gegenstand: 'Item', oggetto: 'Item',
    location: 'Location', lieu: 'Location', ort: 'Location', luogo: 'Location'
};

const NUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, une: 1, deux: 2, trois: 3 };
const num = s => (NUM[s] ?? parseInt(s, 10)) || 0;

/** Retire les textes d'aide entre parenthèses : « Evasive (Only characters with … ) ». */
function stripReminders(text) {
    return String(text || '').replace(/\([^)]*\)/g, ' ');
}

const KEYWORD_LINE = /^(?:(?:evasive|rush|bodyguard|ward|reckless|vanish|support|resist \+?\d+|challenger \+?\d+|singer \d+|shift \d+(?:\s*⬡)?|boost \d+(?:\s*⬡)?)(?:\s*,\s*)?)+\.?$/i;

/**
 * Découpe le texte d'une carte : les lignes de mots-clés sont isolées, le reste
 * (retours à la ligne de mise en page) est recollé puis découpé en phrases.
 */
function sentences(text) {
    const out = [];
    let buffer = [];
    const flush = () => {
        if (!buffer.length) return;
        const joined = buffer.join(' ').replace(/\s+/g, ' ').trim();
        buffer = [];
        joined.split(/(?<=[.!])\s+(?=[A-ZÀ-Ý⟳])/).forEach(piece => {
            // Retire le nom d'une capacité en majuscules : « STONE BY DAY If you… »
            const clean = piece.replace(/^(?:[A-ZÀ-Ý0-9'’!?\-]{2,}\s+)+(?=[A-ZÀ-Ý][a-zà-ÿ])/, '').trim();
            if (clean) out.push(clean);
        });
    };
    // Les textes d'aide (entre parenthèses) peuvent s'étendre sur plusieurs lignes : on les retire d'abord.
    for (const line of stripReminders(text).split(/\n/)) {
        const stripped = line.replace(/\s+/g, ' ').trim();
        if (!stripped) continue;
        if (KEYWORD_LINE.test(stripped)) {
            flush();
            stripped.split(/\s*,\s*/).forEach(k => out.push(k.replace(/\.$/, '').replace(/\s*⬡$/, '').trim()));
        } else {
            buffer.push(line);
        }
    }
    flush();
    return out.map(piece => stripReminders(piece).replace(/\s+/g, ' ').trim()).filter(Boolean);
}

const KEYWORD_ONLY = /^(evasive|rush|bodyguard|ward|reckless|vanish|support)\.?$/i;

/**
 * Reconnaît les effets simples. Retourne { effects, unparsed } où chaque effet est
 * { trigger: 'play' | 'quest', ops: [...] }.
 */
export function parseEffects(card) {
    const effects = [];
    const unparsed = [];
    const keywords = { resist: 0, challenger: 0, singer: null, shift: null, universalShift: false };

    for (const raw of sentences(card.fullText)) {
        let s = raw.replace(/\.$/, '').replace(/\s*⬡/g, '').trim();
        const low = s.toLowerCase();

        // Mots-clés
        let m;
        if (KEYWORD_ONLY.test(s)) { keywords[low] = true; continue; }
        if ((m = s.match(/^Resist \+?(\d+)$/i))) { keywords.resist += +m[1]; continue; }
        if ((m = s.match(/^Challenger \+?(\d+)$/i))) { keywords.challenger += +m[1]; continue; }
        if ((m = s.match(/^Singer (\d+)$/i))) { keywords.singer = +m[1]; continue; }
        if ((m = s.match(/^Shift (\d+)$/i))) { keywords.shift = +m[1]; continue; }
        if (/^Universal Shift/i.test(s)) { keywords.universalShift = true; unparsed.push(raw); continue; }
        if (/^Boost \d+/i.test(s)) { unparsed.push(raw); continue; }

        // Déclencheur
        let trigger = null;
        let body = s;
        if (card.type === 'Action') trigger = 'play';
        if ((m = s.match(/^(?:When|Whenever) you play this (?:character|item|location)[,:]?\s*(.*)$/i))) { trigger = 'play'; body = m[1]; }
        else if ((m = s.match(/^Whenever this character quests[,:]?\s*(.*)$/i))) { trigger = 'quest'; body = m[1]; }
        else if (card.type !== 'Action') { unparsed.push(raw); continue; }

        const ops = parseOps(body);
        if (ops) effects.push({ trigger, ops });
        else unparsed.push(raw);
    }
    return { effects, unparsed, keywords };
}

/** Phrase d'effet → liste d'opérations, ou null si une partie n'est pas comprise. */
function parseOps(body) {
    const ops = [];
    const parts = body.split(/\.\s*|;\s*|,\s*then\s+|\s+and\s+(?=draw|gain|deal)/i).map(p => p.trim()).filter(Boolean);
    if (parts.length === 0) return null;
    for (const part of parts) {
        let m;
        const p = part.replace(/^you may\s+/i, m => m); // « may » = choix : on l'exécute si utile
        if (/\byou may\b/i.test(p) || /\bif\b|\bfor each\b|\bunless\b|\bchoose\b/i.test(p) && !/chosen/i.test(p)) return null;
        if ((m = p.match(/^draw (a|an|one|two|three|\d+) cards?$/i))) ops.push({ op: 'draw', n: num(m[1].toLowerCase()) });
        else if ((m = p.match(/^gain (\d+) lore$/i))) ops.push({ op: 'lore', n: +m[1] });
        else if ((m = p.match(/^each opponent loses (\d+) lore$/i))) ops.push({ op: 'oppLoseLore', n: +m[1] });
        else if ((m = p.match(/^deal (\d+) damage to chosen (?:opposing )?character$/i))) ops.push({ op: 'damage', n: +m[1], target: 'oppCharacter' });
        else if ((m = p.match(/^banish chosen opposing character$/i))) ops.push({ op: 'banish', target: 'oppCharacter' });
        else if ((m = p.match(/^banish chosen opposing character with (\d+) ¤? ?or less$/i))) ops.push({ op: 'banish', target: 'oppCharacter', maxStrength: +m[1] });
        else if ((m = p.match(/^return chosen opposing character to their player's hand$/i))) ops.push({ op: 'bounce', target: 'oppCharacter' });
        else if ((m = p.match(/^each opponent discards? (a|one|two|\d+) cards?$/i))) ops.push({ op: 'oppDiscard', n: num(m[1].toLowerCase()) });
        else return null;
    }
    return ops;
}

/** Carte de la base → carte du moteur. */
export function toEngineCard(raw) {
    if (!raw) return null;
    if (raw.__engine) return raw;
    const type = TYPES[String(raw.type || '').toLowerCase()] || 'Character';
    const base = {
        __engine: true,
        id: raw.fullName,
        name: raw.name || raw.fullName,
        type,
        cost: Number(raw.cost) || 0,
        inkable: raw.inkwell === true,
        lore: Number(raw.lore) || 0,
        strength: Number(raw.strength) || 0,
        willpower: Number(raw.willpower) || 0,
        moveCost: Number(raw.moveCost) || 0,
        isSong: type === 'Action' && (raw.subtypes || []).some(s => /^(song|chanson|lied|canzone)$/i.test(s))
    };
    const { effects, unparsed, keywords } = parseEffects({ ...raw, type });
    return {
        ...base,
        effects,
        evasive: !!keywords.evasive,
        rush: !!keywords.rush,
        bodyguard: !!keywords.bodyguard,
        ward: !!keywords.ward,
        reckless: !!keywords.reckless,
        vanish: !!keywords.vanish,
        support: !!keywords.support,
        resist: keywords.resist,
        challenger: keywords.challenger,
        singer: keywords.singer,
        shift: keywords.shift,
        unparsed,
        // « complète » = tout le texte de la carte est modélisé par le moteur
        complete: unparsed.length === 0
    };
}

export function toEngineDeck(entries, cardDB) {
    const deck = [];
    const cache = new Map();
    for (const { fullName, quantity } of entries) {
        let card = cache.get(fullName);
        if (!card) {
            card = toEngineCard(cardDB.getCardById(fullName));
            if (!card) continue;
            cache.set(fullName, card);
        }
        for (let i = 0; i < quantity; i++) deck.push(card);
    }
    return deck;
}

/** Part des cartes du deck dont le texte est entièrement modélisé. */
export function deckFidelity(deck) {
    if (!deck.length) return { complete: 0, total: 0, ratio: 1, incomplete: [] };
    const seen = new Map();
    deck.forEach(c => seen.set(c.id, c));
    const incomplete = [...seen.values()].filter(c => !c.complete).map(c => ({ id: c.id, unparsed: c.unparsed }));
    const completeCopies = deck.filter(c => c.complete).length;
    return { complete: completeCopies, total: deck.length, ratio: completeCopies / deck.length, incomplete };
}
