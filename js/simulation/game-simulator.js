// js/simulation/game-simulator.js

/**
 * Simulateur de partie solo de Lorcana (version unique).
 *
 * Règles couvertes :
 *  - main de départ de 7 cartes + mulligan, le premier joueur ne pioche pas au tour 1 ;
 *  - une carte encrable peut être mise dans l'encrier par tour (choix intelligent) ;
 *  - personnages, objets, lieux et actions sont joués avec l'encre disponible ;
 *  - les chansons peuvent être chantées gratuitement par un personnage sec dont le coût
 *    (ou la valeur Singer/Chanteur) est suffisant : il s'épuise et ne quête pas ce tour ;
 *  - les personnages secs quêtent, les lieux rapportent leur lore au début du tour ;
 *  - les effets « piochez N cartes » des actions/objets sont appliqués.
 *
 * @module game-simulator
 */

/* ------------------------------------------------------------------ */
/* Aléatoire (graine optionnelle pour des comparaisons appariées)      */
/* ------------------------------------------------------------------ */

/** Générateur pseudo-aléatoire déterministe (mulberry32). */
export function createRng(seed) {
    let a = seed >>> 0;
    return function rng() {
        a = (a + 0x6D2B79F5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function shuffle(array, rng) {
    for (let i = array.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [array[i], array[j]] = [array[j], array[i]];
    }
}

/* ------------------------------------------------------------------ */
/* Normalisation des cartes                                            */
/* ------------------------------------------------------------------ */

const TYPE_ALIASES = {
    character: 'Character', personnage: 'Character', charakter: 'Character', personaggio: 'Character',
    action: 'Action', aktion: 'Action', azione: 'Action',
    item: 'Item', objet: 'Item', gegenstand: 'Item', oggetto: 'Item',
    location: 'Location', lieu: 'Location', ort: 'Location', luogo: 'Location'
};

function normalizeType(type) {
    if (!type) return 'Character';
    const key = String(type).toLowerCase();
    for (const [alias, value] of Object.entries(TYPE_ALIASES)) {
        if (key.includes(alias)) return value;
    }
    return 'Character';
}

const SONG_WORDS = ['song', 'chanson', 'lied', 'canzone'];

function parseDraws(card) {
    const text = [card.fullText, ...(card.effects || [])].filter(Boolean).join(' ').toLowerCase();
    if (!text) return 0;
    const words = { a: 1, an: 1, one: 1, two: 2, three: 3, une: 1, deux: 2, trois: 3 };
    let m = text.match(/\bdraw (a|an|one|two|three|\d+) cards?\b/);
    if (!m) m = text.match(/\bpiochez (une|deux|trois|\d+) cartes?\b/);
    if (!m) return 0;
    return words[m[1]] ?? (parseInt(m[1], 10) || 0);
}

function parseSinger(card) {
    const text = [card.fullText, ...(card.keywordAbilities || [])].filter(Boolean).join(' ');
    const m = text.match(/\b(?:Singer|Chanteur|Sänger|Cantante)\s+(\d+)/i);
    return m ? parseInt(m[1], 10) : null;
}

/**
 * Transforme une carte de la base (ou un objet minimal) en carte de simulation.
 * Accepte aussi une entrée déjà normalisée.
 */
export function normalizeCard(raw) {
    if (!raw) return null;
    if (raw.__sim) return raw;
    const type = normalizeType(raw.type);
    const subtypes = raw.subtypes || (raw.subtypesText ? raw.subtypesText.split(/\s*[·•\s]\s*/) : []);
    const isSong = type === 'Action' && subtypes.some(s => SONG_WORDS.includes(String(s).toLowerCase()));
    return {
        __sim: true,
        fullName: raw.fullName,
        cost: Number(raw.cost) || 0,
        inkwell: raw.inkwell === true,
        type,
        lore: Number(raw.lore) || 0,
        strength: Number(raw.strength) || 0,
        willpower: Number(raw.willpower) || 0,
        isSong,
        singer: type === 'Character' ? parseSinger(raw) : null,
        draws: type === 'Character' ? 0 : parseDraws(raw)
    };
}

/* ------------------------------------------------------------------ */
/* Décisions                                                            */
/* ------------------------------------------------------------------ */

/**
 * Mulligan par défaut : on remet les cartes chères (coût ≥ 5) et les cartes
 * non encrables au-delà de la première, pour garantir de l'encre et un début de partie.
 */
export function defaultMulligan(hand) {
    const back = [];
    let keptNonInkable = 0;
    for (const c of hand) {
        if (c.cost >= 5) { back.push(c); continue; }
        if (!c.inkwell) {
            if (keptNonInkable >= 1) { back.push(c); continue; }
            keptNonInkable++;
        }
    }
    return back;
}

/**
 * Choisit la carte à encrer : on garde ce qu'on pourra jouer bientôt et on encre
 * d'abord les doublons, les cartes trop chères pour les prochains tours et les actions/objets.
 * Retourne null s'il vaut mieux ne pas encrer.
 */
export function chooseInkCard(hand, inkwell) {
    const candidates = hand.filter(c => c.inkwell);
    if (candidates.length === 0) return null;

    // Tard dans la partie, inutile d'encrer si plus rien en main ne demande d'encre.
    const maxCostInHand = Math.max(0, ...hand.map(c => c.cost));
    if (inkwell >= 7 && maxCostInHand <= inkwell) return null;

    const counts = new Map();
    hand.forEach(c => counts.set(c.fullName, (counts.get(c.fullName) || 0) + 1));

    let best = null;
    let bestScore = -Infinity;
    for (const c of candidates) {
        let score = 0;
        if (counts.get(c.fullName) > 1) score += 2;               // doublon en main
        if (c.cost > inkwell + 3) score += 2;                     // pas jouable avant longtemps
        if (c.type === 'Action' || c.type === 'Item') score += 1; // moins d'impact qu'un personnage
        if (c.type === 'Character' && c.cost <= inkwell + 1) score -= 3; // jouable au prochain tour
        score -= c.lore;                                           // on garde les gros quêteurs
        score += c.cost * 0.1;                                     // à égalité, on encre le plus cher
        if (score > bestScore) { bestScore = score; best = c; }
    }
    return best;
}

const TYPE_PRIORITY = { Character: 3, Location: 2, Item: 1, Action: 0 };

function playPriority(c) {
    // On cherche d'abord à dépenser toute l'encre (coût élevé), puis à poser du lore.
    return c.cost * 10 + TYPE_PRIORITY[c.type] * 2 + c.lore;
}

/* ------------------------------------------------------------------ */
/* Simulation                                                           */
/* ------------------------------------------------------------------ */

function inc(map, key, n = 1) {
    map.set(key, (map.get(key) || 0) + n);
}

/**
 * Simule une partie à partir d'une liste de cartes explicites.
 * @param {Array<{card: Object, quantity: number}>} cardList
 * @param {Object} [options]
 * @param {number} [options.maxTurns=10]
 * @param {Function} [options.mulliganFn]
 * @param {Function} [options.rng] - fonction aléatoire [0,1)
 * @param {boolean} [options.goingFirst] - force le premier joueur
 */
export function simulateGameFromList(cardList, options = {}) {
    const maxTurns = options.maxTurns ?? 10;
    const mulliganFn = options.mulliganFn ?? defaultMulligan;
    const rng = options.rng ?? Math.random;

    const deckList = [];
    cardList.forEach(({ card, quantity }) => {
        const sim = normalizeCard(card);
        if (!sim) return;
        for (let i = 0; i < quantity; i++) deckList.push(sim);
    });
    shuffle(deckList, rng);

    const hand = deckList.splice(0, 7);
    const toDiscard = mulliganFn(hand) || [];
    const returned = [];
    toDiscard.forEach(card => {
        const idx = hand.indexOf(card);
        if (idx !== -1) returned.push(hand.splice(idx, 1)[0]);
    });
    // Règle : on pioche d'abord les remplaçantes, puis les cartes remises sont mélangées au paquet.
    while (hand.length < 7 && deckList.length > 0) hand.push(deckList.shift());
    if (returned.length) {
        deckList.push(...returned);
        shuffle(deckList, rng);
    }

    const draw = (n = 1) => {
        for (let i = 0; i < n && deckList.length > 0; i++) hand.push(deckList.shift());
    };

    let inkwell = 0;
    let lore = 0;
    let turn = 0;
    const board = [];      // { card, dry: bool }
    const locations = [];  // cartes Lieu en jeu
    const items = [];
    const metrics = {
        loreByTurn: [],
        cumulativeLoreByTurn: [],
        inkByTurn: [],
        inkSpentByTurn: [],
        boardSizeByTurn: [],
        cardsPlayed: new Map(),
        cardsInked: new Map(),
        songsSung: new Map(),
        deadDraws: new Map(),
        startingHand: hand.map(c => c.fullName)
    };

    const goingFirst = options.goingFirst ?? rng() < 0.5;

    while (turn < maxTurns) {
        turn++;
        // Phase de début : on prépare, les lieux rapportent leur lore, on pioche.
        board.forEach(e => { e.dry = true; e.exerted = false; });
        let loreThisTurn = locations.reduce((s, l) => s + l.lore, 0);
        if (turn > 1 || !goingFirst) draw(1);

        // Encre
        const inkCard = chooseInkCard(hand, inkwell);
        if (inkCard) {
            inkwell++;
            hand.splice(hand.indexOf(inkCard), 1);
            inc(metrics.cardsInked, inkCard.fullName);
        }

        // Chansons chantées gratuitement par des personnages secs.
        const songs = hand.filter(c => c.isSong).sort((a, b) => b.cost - a.cost);
        for (const song of songs) {
            const singers = board
                .filter(e => e.dry && !e.exerted && (e.card.singer ?? e.card.cost) >= song.cost)
                .sort((a, b) => a.card.lore - b.card.lore);
            const singer = singers[0];
            // On ne sacrifie pas une quête plus rentable que la chanson.
            if (!singer || singer.card.lore > Math.max(1, Math.floor(song.cost / 2))) continue;
            singer.exerted = true;
            hand.splice(hand.indexOf(song), 1);
            inc(metrics.cardsPlayed, song.fullName);
            inc(metrics.songsSung, song.fullName);
            draw(song.draws);
        }

        // Jouer des cartes avec l'encre disponible (glouton : coût élevé d'abord).
        let availableInk = inkwell;
        let progress = true;
        while (progress) {
            progress = false;
            const playable = hand
                .filter(c => c.cost <= availableInk)
                .sort((a, b) => playPriority(b) - playPriority(a));
            const c = playable[0];
            if (!c) break;
            availableInk -= c.cost;
            hand.splice(hand.indexOf(c), 1);
            inc(metrics.cardsPlayed, c.fullName);
            if (c.type === 'Character') board.push({ card: c, dry: false, exerted: false });
            else if (c.type === 'Location') locations.push(c);
            else if (c.type === 'Item') items.push(c);
            draw(c.draws);
            progress = true;
        }

        // Quête avec les personnages secs non épuisés.
        board.forEach(e => {
            if (e.dry && !e.exerted) loreThisTurn += e.card.lore;
        });
        lore += loreThisTurn;
        metrics.loreByTurn.push(loreThisTurn);
        metrics.cumulativeLoreByTurn.push(lore);
        metrics.inkByTurn.push(inkwell);
        metrics.inkSpentByTurn.push(inkwell - availableInk);
        metrics.boardSizeByTurn.push(board.length + locations.length + items.length);

        if (lore >= 20) break;
    }

    hand.forEach(c => inc(metrics.deadDraws, c.fullName));

    return {
        lore,
        inkwell,
        boardSize: board.length,
        metrics,
        turn,
        goingFirst
    };
}

/**
 * Simule une partie à partir d'un Deck et de la base de cartes.
 * Les cartes introuvables sont ignorées.
 */
export function simulateGame(deck, cardDB, options = {}) {
    const cardList = deck.cards
        .map(({ fullName, quantity }) => ({ card: cardDB.getCardById(fullName), quantity }))
        .filter(e => e.card);
    return simulateGameFromList(cardList, options);
}

/** Alias conservé pour compatibilité. */
export const simulateGameWithCardObjects = simulateGameFromList;
