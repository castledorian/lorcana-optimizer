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

const KEYWORD_LINE = /^(?:(?:alert|evasive|rush|bodyguard|ward|reckless|vanish|support|resist \+?\d+|challenger \+?\d+|singer \d+|shift \d+(?:\s*⬡)?|boost \d+(?:\s*⬡)?)(?:\s*,\s*)?)+\.?$/i;

/**
 * Découpe le texte d'une carte : les lignes de mots-clés sont isolées, le reste
 * (retours à la ligne de mise en page) est recollé puis découpé en phrases.
 */
function sentences(text) {
    text = typeof text === 'string' ? text.replace(/\s*\.\.\.AND BEYOND!/g, '') : text;   // nom de capacité de Woody & Buzz
    const out = [];
    let buffer = [];
    const flush = () => {
        if (!buffer.length) return;
        const joined = buffer.join(' ').replace(/\s+/g, ' ').trim();
        buffer = [];
        // Un choix modal (« • … • … ») reste d'un seul tenant, même si une option contient plusieurs phrases
        let pieces = joined.split(/(?<=[.!])\s+(?=[A-ZÀ-Ý⟳])/);
        const bi = pieces.findIndex(x => x.includes('•'));
        if (bi >= 0) pieces = pieces.slice(0, bi).concat([pieces.slice(bi).join(' ')]);
        pieces.forEach(piece => {
            // Retire le nom d'une capacité en majuscules : « STONE BY DAY If you… »
            let clean = piece.trim();
            const pm = clean.match(/^((?:[A-ZÀ-Ý0-9'’!?\-,.&]+\s+)+)(?=[A-ZÀ-Ý][a-zà-ÿ])/);
            if (pm && pm[1].split(/\s+/).some(w => w.replace(/[^A-ZÀ-Ý0-9]/g, '').length >= 2)) clean = clean.slice(pm[1].length).trim();
            if (clean && /[A-ZÀ-Ý]{2}/.test(clean) && !/[a-zà-ÿ]/.test(clean) && !/[⟳]|—/.test(clean)) clean = '';   // nom de capacité isolé (« SNAP! »)
            if (clean) out.push(clean);
        });
    };
    // Les textes d'aide (entre parenthèses) peuvent s'étendre sur plusieurs lignes : on les retire d'abord.
    for (const line of stripReminders(text).split(/\n/)) {
        const stripped = line.replace(/\s+/g, ' ').trim();
        if (!stripped) continue;
        const dangling = buffer.length && /\b(?:gains?|gets?|gain the|loses?|with|has|have|and)\s*$/i.test(buffer[buffer.length - 1].replace(/\s+/g, ' ').trim());
        if (KEYWORD_LINE.test(stripped) && !dangling) {
            flush();
            stripped.split(/\s*,\s*/).forEach(k => out.push(k.replace(/\.$/, '').replace(/\s*⬡$/, '').trim()));
        } else {
            buffer.push(line);
        }
    }
    flush();
    const cleaned = out.map(piece => stripReminders(piece).replace(/\s+/g, ' ').trim()).filter(Boolean);
    // Les suites d'un même effet (« Put the rest… », « Otherwise… », « If you do… ») sont rattachées à la phrase précédente.
    const CONTINUATION = /^(you may put it on either the top or the bottom of your deck|if its card type is:|if you do, their player may reveal the top card of their deck|if that card is a character or item card, they may play it for free|that location gains resist \+2 until the start of your next turn|if you do, put that card on the bottom of your deck|if a character sang this song, you may move them to that location for free|if you do, that player may play a character from their discard for free|choose an opposing character and deal 2 damage to them for each action card discarded this way|if you do, they enter play exerted|if you discarded a location card this way, you may play it from your discard for free|put this card into your inkwell facedown and exerted|if they have the same name, draw a card|if they have fewer than 2 cards in their hand, they draw until they have 2|you may play it as if it were in your hand|at the end of your turn, banish them|then, if this character has 3 or more damage, move all damage|\.\.\.and beyond!|draw a card for each 1 lore lost this way|its player draws a card|whenever (?:they|he|she) challenges? another character this turn|the next time (?:they|he|she) challenges? another character this turn|the other character gets|this damage can't be reduced|move all damage counters from all other characters to that character|put |otherwise|if you do|you may reveal|you gain 1 lore for each 1 damage removed this way|if a character named .+? is chosen, remove up to|if you have a character named .+? in play, chosen character gets|then, if you have a location named|if you have a seven dwarfs character and|draw a card for each different ink type of cards revealed|if one of them is cost 3 or less|banish all other characters with the same name|for each 1 damage removed this way, you pay|if a character sang this song|if 2 or more characters sang this song|they can't quest for the rest of this turn|if there's a card under that character, they gain resist|if that character is named tod, you may play him for free|if that character had a card under them, draw 3 cards instead|that player puts the top card of their deck into their inkwell facedown|if you returned a hero character this way, draw 2 cards|if that character has damage, deal (\d+) damage instead|chosen opponent may put the top card of their deck|you may play a character with the same name as that character for free|if it's an? (?:character|action) card, (?:they|you) may|each player who reveals|if it's a character card, you may play that character for free and they enter play exerted|you may deal \d+ damage to chosen character for each item card put into your discard|if it's a character card named \w+, you may reveal it|otherwise, put it on either|reveal up to \d+ character cards with singer|if you have another \w+ character in play, choose both instead|if an? \w+ character is chosen, (?:they|he|she) may also|for each opponent who doesn't|they |he |she |then,? |return |those |the rest|and )/i;
    const merged = [];
    for (let piece of cleaned) {
        piece = piece.replace(/^If you removed damage this way, /i, 'If you do, ');
        const prev = merged[merged.length - 1];
        if (prev && /exert all cards in your inkwell\.?$/i.test(prev) && !/^while /i.test(piece)) { merged[merged.length - 1] = `${prev.replace(/\.$/, '')}. ${piece}`; continue; }
        const dm = prev && piece.match(/^if you do, (.+)$/i);
        if (dm && /choose and discard (?:a|an) (?:\w+ )?card\.?$/i.test(prev)) { merged[merged.length - 1] = `${prev.replace(/\.$/, '')} to ${dm[1]}`; continue; }
        if (prev && (CONTINUATION.test(piece) || (/^if (?:it's|that card)/i.test(piece) && /(?:reveal|look at) the top card of your deck\.?$/i.test(prev))) && !KEYWORD_LINE.test(prev)) merged[merged.length - 1] = `${prev.replace(/\.$/, '')}. ${piece}`;
        else merged.push(piece);
    }
    return merged;
}

const KEYWORD_ONLY = /^(alert|evasive|rush|bodyguard|ward|reckless|vanish|support)\.?$/i;

/**
 * Reconnaît les effets simples. Retourne { effects, unparsed } où chaque effet est
 * { trigger: 'play' | 'quest', ops: [...] }.
 */
/** « When A and when B, effet » → deux phrases « When A, effet » et « When B, effet ». */
function expandDual(list) {
    const out = [];
    for (const s of list) {
        const m = s.match(/^(?:When|Whenever) (you play this (?:character|item|location)|this (?:character|item|location) (?:is banished|leaves play|quests)|he leaves play|she leaves play) and (?:when|whenever) (?!(?:he|she|it|they) quests)(.+?), (.*)$/i);
        const h = s.match(/^Whenever this character quests and whenever he sings a song for the first time each turn, (.*)$/i);
        if (h) { out.push(`Whenever this character quests, ${h[1]}`, `Once during your turn, whenever this character sings a song, ${h[1]}`); }
        else if (m) { out.push(`When ${m[1]}, ${m[3]}`, `Whenever ${m[2]}, ${m[3]}`); }
        else out.push(s);
    }
    return out;
}

export function parseEffects(card) {
    const effects = [];
    const unparsed = [];
    const statics = [];
    const abilities = [];
    const keywords = { resist: 0, challenger: 0, singer: null, shift: null, universalShift: false };

    for (const raw of expandDual(sentences(card.fullText))) {
        let s = raw.replace(/\.$/, '').replace(/\s*⬡/g, '').replace(/(you have a character here) (gain )/i, '$1, $2').trim();
        let low = s.toLowerCase();

        // « Si <condition>, <effet> à la place » : remplace l'effet précédent quand la condition est vraie
        let m;
        if ((m = s.match(/^If (.+?), (.+?) instead$/i)) && effects.length) {
            const cond = parseCond(m[1]);
            const last = effects[effects.length - 1];
            const prevT = last.ops.find(o => o.target);
            let inner = null, k;
            if (prevT && (k = m[2].match(/^deal (\d+) damage$/i))) inner = [{ op: 'damage', n: +k[1], target: prevT.target }];
            else if (prevT && (k = m[2].match(/^remove up to (\d+) damage$/i))) inner = [{ op: 'heal', n: +k[1], target: prevT.target }];
            else inner = parseOps(m[2]);
            if (cond && inner) { last.ops = [{ op: 'ifElse', cond, ops: inner, else: last.ops }]; continue; }
        }
        {   // Duo / Combo / Temporary Shift (texte de rappel imprimé sur les cartes)
            let sm = s.match(/^(Duo|Combo) Shift (\d+)\s*(.*)$/), restS = null;
            if (sm) { keywords.shift = +sm[2]; keywords.shiftKind = sm[1].toLowerCase(); restS = sm[3]; }
            else if ((sm = s.match(/^Temporary (?:([A-Z][\w']*(?: [A-Z][\w']*)*) )?Shift (\d+)\s*(.*)$/))) { keywords.shift = +sm[2]; keywords.temporary = true; if (sm[1]) keywords.shiftTrait = sm[1].toLowerCase(); restS = sm[3]; }
            if (restS !== null) {
                let rest = restS.trim();
                const pm3 = rest.match(/^((?:[A-ZÀ-Ý0-9'’!?\-,.]+\s+)+)(?=[A-ZÀ-Ý][a-zà-ÿ])/);
                if (pm3) rest = rest.slice(pm3[1].length).trim();
                if (!rest) continue;
                s = rest.replace(/\.$/, ''); low = s.toLowerCase();
            }
        }
        if ((m = s.match(/^Adventurous\b\s*(.*)$/))) { (keywords.cannot ||= {}).challenge = true; s = m[1].trim().replace(/^(?:[A-ZÀ-Ý0-9'’!?\-,.]+\s*)+(?=[A-ZÀ-Ý][a-zà-ÿ]|$)/, '').trim(); low = s.toLowerCase(); if (!s) continue; }
        if (/^If this character would be banished, put them into your inkwell facedown and exerted instead$/i.test(s)) { keywords.banishToInk = true; continue; }
        if ((m = s.match(/^(?!Universal|Temporary|Combo|Duo)([A-Z][\w']*(?: [A-Z][\w']*)*?) Shift (\d+)\s*(.*)$/))) {
            keywords.shift = +m[2]; keywords.shiftTrait = m[1].toLowerCase();
            let rest = m[3].trim();
            const pm2 = rest.match(/^((?:[A-ZÀ-Ý0-9'’!?\-,.]+\s+)+)(?=[A-ZÀ-Ý][a-zà-ÿ])/);
            if (pm2) rest = rest.slice(pm2[1].length).trim();
            if (!rest) continue;
            s = rest.replace(/\.$/, ''); low = s.toLowerCase();
        }
        if ((m = s.match(/^Sing Together (\d+)\s*(.*)$/i))) { keywords.singTogether = +m[1]; s = m[2].trim(); low = s.toLowerCase(); if (!s) continue; }
        if (KEYWORD_ONLY.test(s)) { keywords[low] = true; continue; }
        if ((m = s.match(/^Resist \+?(\d+)$/i))) { keywords.resist += +m[1]; continue; }
        if ((m = s.match(/^Challenger \+?(\d+)$/i))) { keywords.challenger += +m[1]; continue; }
        if ((m = s.match(/^Singer (\d+)$/i))) { keywords.singer = +m[1]; continue; }
        if ((m = s.match(/^Shift Remove (\d+) ink drops (?:SUPERCHARGE )?(If you would get an ink drop, you may put the top card of your deck into your inkwell facedown and exerted instead)$/i))) { keywords.shift = 99; keywords.shiftDrops = +m[1]; keywords.supercharge = true; continue; }
        if ((m = s.match(/^Shift Remove (\d+) ink drops$/i))) { keywords.shift = 99; keywords.shiftDrops = +m[1]; continue; }   // Baymax : le Shift se paie en ink drops
        if (/^If you would get an ink drop, you may put the top card of your deck into your inkwell facedown and exerted instead$/i.test(s)) { keywords.supercharge = true; continue; }
        if ((m = s.match(/^Shift (\d+)$/i))) { keywords.shift = +m[1]; continue; }
        if (/^Universal Shift/i.test(s)) { keywords.universalShift = true; unparsed.push(raw); continue; }

        const COST_TOK = "(?:⟳|\\d+(?: ⬡)?|Banish this (?:item|character|location)|Choose and discard a card|Banish chosen character of yours|Banish one of your characters|Banish one of your other items|Reveal 2 cards with the same name in your hand|Deal 1 damage to this character)";
        if ((m = s.match(new RegExp(`^(?:[^a-z⟳—]*?\\s)?(${COST_TOK}(?:\\s*,\\s*${COST_TOK})*)\\s*[—-]\\s*(.*)$`)))) {
            let ink = 0, exert = false, banishSelf = false, discard = 0, sacrifice = false, selfDamage = 0, sacItem = false, revealPair = false;
            for (const tok of m[1].split(/\s*,\s*(?=⟳|\d+(?:$|[\s,])|Banish|Choose|Deal|Reveal)/)) {
                if (tok === '⟳') exert = true;
                else if (/^\d+(?: ⬡)?$/.test(tok)) ink += parseInt(tok, 10);
                else if (/^Choose and discard/i.test(tok)) discard = 1;
                else if (/^Banish one of your other items/i.test(tok)) sacItem = true;
                else if (/^Reveal 2 cards with the same name/i.test(tok)) revealPair = true;
                else if (/^Banish (?:chosen character|one of your characters)/i.test(tok)) sacrifice = true;
                else if (/^Deal 1 damage/i.test(tok)) selfDamage = 1;
                else banishSelf = true;
            }
            const ops = parseOps(m[2].replace(/\.$/, ''));
            if (ops) abilities.push({ cost: ink, exert, banishSelf, discard, sacrifice, sacItem, revealPair, selfDamage, ops });
            else unparsed.push(raw);
            continue;
        }
        if ((m = s.match(/^Once during your turn, you may pay (\d+)(?: ⬡)? less to move this character to a location$/i))) { keywords.moveDiscOnce = +m[1]; continue; }
        if ((m = s.match(/^Once (?:during your turn|per turn), (?:you may )?(?:pay (\d+) to |(?:choose and )?(discard a card) to )?(?!whenever)(.+)$/i)) && !/^(?:move(?! up to| chosen character from here)|play)\b/i.test(m[3])) {
            const ops = parseOps(m[3].replace(/\.$/, ''));
            if (ops) { abilities.push({ cost: m[1] ? +m[1] : 0, exert: false, banishSelf: false, oncePerTurn: true, ...(m[2] ? { discard: 1 } : {}), ops }); continue; }
        }
        if (/^When you play this item, choose a character\. They can't challenge or quest while this item is in play$/i.test(s)) { effects.push({ trigger: 'play', ops: [{ op: 'chooseBound', kind: 'anyChar' }] }); statics.push({ cond: null, scope: 'boundAny', kw: {}, cant: { challenge: true, quest: true } }); continue; }
        if ((m = s.match(/^For each location you have in play, this character gains Resist \+(\d+) and gets \+(\d+) ◊$/i))) {
            statics.push({ cond: null, scope: 'self', kw: {}, resistPer: { n: +m[1], what: 'location' }, lorePer: { n: +m[2], what: 'location' } });
            continue;
        }
        if ((m = s.match(/^For each (.+?), you pay (\d+) less to play this (?:character|item|action|location|song)$/i))) {
            let dp = null, k;
            if (/^card in your inkwell$/i.test(m[1])) dp = { what: 'inkwell' };
            else if (/^character you have in play$/i.test(m[1])) dp = { what: 'chars' };
            else if (/^exerted character in play$/i.test(m[1])) dp = { what: 'exerted' };
            else if (/^location you have in play$/i.test(m[1])) dp = { what: 'locations' };
            else if ((k = m[1].match(/^(?:(\w+) )?(action|item|character|song) card in your discard$/i))) dp = { what: 'discard', kind: k[2].toLowerCase(), trait: k[1] ? k[1].toLowerCase() : null };
            if (dp) { keywords.discountPer = { ...dp, n: +m[2] }; continue; }
        }
        if (/^You can ink cards from your discard$/i.test(s)) { keywords.inkFromDiscard = true; continue; }
        if ((m = s.match(/^While you have a character here, you pay (\d+)(?: ⬡)? less to play locations$/i))) { (keywords.staticDiscounts ||= []).push({ n: +m[1], kind: 'location', needHere: true }); continue; }
        if ((m = s.match(/^You pay (\d+)(?: ⬡)? less to play characters named (.+)$/i))) { (keywords.staticDiscounts ||= []).push({ n: +m[1], named: m[2] }); continue; }
        if ((m = s.match(/^You pay (\d+)(?: ⬡)? less to play (\w+) characters$/i)) && !/^other$/i.test(m[2])) { (keywords.staticDiscounts ||= []).push({ n: +m[1], trait: m[2].toLowerCase() }); continue; }
        if (/^During challenges, your characters deal damage with their ⛉ instead of their ¤$/i.test(s)) { keywords.dmgWillpower = true; continue; }
        if ((m = s.match(/^While (.+?), opponents can't play actions with cost (\d+) or more$/i)) && parseCond(m[1])) { keywords.oppActionLock = { cond: parseCond(m[1]), minCost: +m[2] }; continue; }
        if (/^Each opponent plays with the top card of their deck faceup$/i.test(s)) continue; // information seule : sans effet sur les règles
        if ((m = s.match(/^This character can't quest or challenge unless you pay (\d+)(?: ⬡)?$/i))) { keywords.actCost = +m[1]; continue; }
        if (/^While this character is exerted, cards enter opponents' inkwells exerted$/i.test(s)) { keywords.oppInkExerted = true; continue; }
        if (/^All cards in your hand count as having ◉$/i.test(s)) { keywords.allInkable = true; continue; }
        if (/^This character can't sing songs without Sing Together$/i.test(s)) { keywords.singTogetherOnly = true; continue; }
        if ((m = s.match(/^You can't play this (?:character|item|action|location) unless (.+)$/i)) && parseCond(m[1])) { keywords.playUnless = parseCond(m[1]); continue; }
        if ((m = s.match(/^If (.+?), you (?:pay (\d+)(?: ⬡)? less to play|(?:can|may) play) this (?:character|item|action|location|song|card)(?: for free)?$/i))) {
            const cond = parseCond(m[1]);
            if (cond) { (keywords.discountIfs ||= []).push({ cond, n: m[2] ? +m[2] : 99 }); continue; }
        }
        if (/^During your turn, when you discard this card, you may play (?:this character|it) from your discard$/i.test(s)) { keywords.playOnDiscard = true; continue; }
        if (/^During your turn, whenever you discard a character card, you may play that character from your discard$/i.test(s)) { keywords.playDiscardedChar = true; continue; }
        if (/^While this character is exerted, you may play characters from your discard\.? If you do, they enter play exerted$/i.test(s)) { keywords.discPlayExerted = true; continue; }
        if ((m = s.match(/^You may put (\d+) character cards from your discard on the bottom of your deck in any order to shift this character for free$/i))) { keywords.altShift = { n: +m[1] }; continue; }
        if ((m = s.match(/^When this card is put into your discard from your deck, if you have an item named (.+?) in play, you may play this card from your discard for free$/i))) { keywords.millPlay = { item: m[1] }; continue; }
        if (/^If a card left a player's discard this turn, this card gains Shift 0(?: ⬡)?$/i.test(s)) { keywords.shiftZeroIfLeft = true; keywords.shift = 99; continue; }   // Shift 99 = inatteignable tant que la condition est fausse
        if ((m = s.match(/^You may put (?:a|an) (\w+) character card from your discard on the bottom of your deck to play this character for free$/i))) { keywords.altPlay = { trait: m[1].toLowerCase(), n: 1 }; continue; }
        if ((m = s.match(/^Boost (\d+)$/i))) { keywords.boost = +m[1]; continue; }
        if ((m = s.match(/^Your (?:(exerted) |(\w+) )?characters can move here for free$/i))) { keywords.freeMove = { exerted: !!m[1], trait: m[2] ? m[2].toLowerCase() : null }; continue; }
        if ((m = s.match(/^While this character has no damage, (?:he|she|it|they) gets? \+(\d+) ¤$/i))) { keywords.strengthIfUndamaged = +m[1]; continue; }
        if ((m = s.match(/^This character can't (quest|challenge|quest or challenge) unless (.+)$/i))) {
            const c2 = parseCond(m[2]);
            if (c2) { const cant = {}; for (const w of m[1].toLowerCase().split(' or ')) cant[w] = true; statics.push({ cond: { not: c2 }, scope: 'self', kw: {}, cant }); continue; }
        }
        const st = parseStatic(s);
        if (st) { statics.push(st); if (st.cond?.underAtLeast) keywords.usesUnder = true; continue; }

        // Capacités statiques simples
        if (/^Opposing characters with Singer enter play with 1 damage$/i.test(s)) { keywords.oppSingerDamaged = true; continue; }
        if (/^Opponents must choose this character for actions and abilities if able$/i.test(s)) { keywords.mustBeChosen = true; continue; }
        if (/^You can have other \w+ characters in your deck regardless of ink type$/i.test(s)) { continue; }   // règle de construction de deck, sans effet en partie
        if (/^This (?:character|item|location) may enter play exerted$/i.test(s)) { continue; } // facultatif sans effet : un joueur rationnel ne le choisit jamais
        if ((m = s.match(/^This (?:character|item|location) (?:may )?enters? play exerted$/i)) && /enters play exerted/i.test(s)) { keywords.entersExerted = true; continue; }
        if ((m = s.match(/^This character can't (challenge|quest)$/i)) || (m = s.match(/^This character can't (move) to locations$/i))) { (keywords.cannot ||= {})[m[1].toLowerCase()] = true; continue; }
        if (/^During each opponent's turn, the first time this character would take damage, (?:she|he|it) takes no damage instead$/i.test(s)) { keywords.shieldOpp = true; continue; }
        if (/^This character can't ready at the start of your turn$/i.test(s)) { (keywords.cannot ||= {}).ready = true; continue; }
        if (/^You pay (\d+) (?:⬡ )?less to shift a character on top of this character$/i.test(s)) { keywords.shiftDisc = +s.match(/(\d+)/)[1]; continue; }
        if (/^This character can't gain Evasive$/i.test(s)) { keywords.noEvasiveGain = true; continue; }
        if (/^You can shift any character on top of this character$/i.test(s)) { keywords.anyShiftOnto = true; continue; }
        if ((m = s.match(/^This character also counts as being named (.+?) for Shift$/i))) { (keywords.altNames ||= []).push(m[1]); continue; }
        if (/^This character can quest the turn (?:he|she|it|they)(?:'s| is) played$/i.test(s)) { keywords.questNow = true; continue; }
        if ((m = s.match(/^This character can challenge ready (?:(\w+) )?characters$/i))) { keywords.canChallengeReady = { trait: m[1] && !/^other$/i.test(m[1]) ? m[1].toLowerCase() : null }; continue; }
        if ((m = s.match(/^This character enters play with (\d+) damage$/i))) { keywords.entersDamage = +m[1]; continue; }
        if ((m = s.match(/^If you have (\d+) or more cards in your hand, this character can't ready$/i))) { keywords.cantReadyHand = +m[1]; continue; }
        if ((m = s.match(/^If this is your first turn and you're not the first player, you pay (\d+) less to play this character$/i))) { keywords.firstTurnDiscount = +m[1]; continue; }

        let enterExerted = false;
        if ((m = s.match(/^This character may enter play exerted to (.+)$/i))) { enterExerted = true; s = `When you play this character, ${m[1]}`; }
        // Déclencheur
        const triggers = [];
        let body = s;
        let ev = null, eventMeta = null, leaves = false;
        let preCond = null;
        if ((m = s.match(/^During (?:an opponent's|each opponent's) turn, ((?:when|whenever) .*)$/i)) && !/^(?:when|whenever) one of your/i.test(m[1])) { preCond = { oppTurn: true }; s = m[1]; body = s; }
        else if ((m = s.match(/^During your turn, ((?:when|whenever) this (?:character|item|location) .*)$/i)) && !parseEvent(s)) { preCond = { myTurn: true }; s = m[1]; body = s; }
        else if ((m = s.match(/^While (.+?), ((?:when|whenever) .*)$/i)) && !/^(?:when|whenever)/i.test(m[1]) && parseCond(m[1])) { preCond = parseCond(m[1]); s = m[2]; body = s; }
        if (card.type === 'Action') triggers.push('play');
        if ((m = s.match(/^(?:When|Whenever) you play this (?:character|item|location) and whenever (?:he|she|it|they) quests[,:]?\s*(.*)$/i))) { triggers.length = 0; triggers.push('play', 'quest'); body = m[1]; }
        else if ((m = s.match(/^(?:When|Whenever) you play this (?:character|item|location)[,:]?\s*(.*)$/i))) { triggers.length = 0; triggers.push('play'); body = m[1]; }
        else if ((m = s.match(/^Whenever this character quests or challenges[,:]\s*(.*)$/i))) { triggers.length = 0; triggers.push('quest', 'challenge'); body = m[1]; }
        else if ((m = s.match(/^Whenever this character quests while at a location[,:]?\s*(.*)$/i))) { triggers.length = 0; triggers.push('quest'); body = m[1]; preCond = { atLocation: true }; }
        else if ((m = s.match(/^(?:When|Whenever) this character quests[,:]?\s*(.*)$/i))) { triggers.length = 0; triggers.push('quest'); body = m[1]; }
        else if ((m = s.match(/^(?:Once during your turn, )?[Ww]henever (?:this character|he|she|it) challenges (?:(?:a|another) character with (\d+) ¤ or less|an? (\w+) character)[,:]\s*(.*)$/i)) && (m[1] || !/^(?:another)$/i.test(m[2]))) { triggers.length = 0; triggers.push('challenge'); body = m[3]; preCond = { ...(m[1] ? { defStrMax: +m[1] } : { defTrait: m[2].toLowerCase() }) }; }
        else if ((m = s.match(/^(?:Once during your turn, )?[Ww]henever (?:this character|he|she|it) challenges(?: another character)?[,:]\s*(.*)$/i))) { triggers.length = 0; triggers.push('challenge'); body = m[1]; }
        else if ((ev = parseEvent(s))) { triggers.length = 0; triggers.push(ev.trigger); body = ev.body; eventMeta = ev; }
        else if ((m = s.match(/^When you shift a character on top of (?:this character|her|him|it)[,:]?\s*(.*)$/i))) { triggers.length = 0; triggers.push('shiftedOn'); body = m[1]; }
        else if ((m = s.match(/^(?:During your turn, )?[Ww]henever this character (?:exerts|becomes exerted)[,:]?\s*(.*)$/i))) { triggers.length = 0; triggers.push('selfExert'); body = m[1]; }
        else if ((m = s.match(/^When this character is challenged and banished[,:]?\s*(.*)$/i))) { triggers.length = 0; triggers.push('challengedBanished'); body = m[1]; }
        else if ((m = s.match(/^When this character is banished in a challenge[,:]?\s*(.*)$/i))) { triggers.length = 0; triggers.push('banishedChallenge'); body = m[1]; }
        else if ((m = s.match(/^When this (?:character|item|location) is banished[,:]?\s*(.*)$/i))) { triggers.length = 0; triggers.push('banished'); body = m[1]; }
        else if ((m = s.match(/^(?:When|Whenever) (?:this (?:character|item|location)|he|she|it) leaves play[,:]?\s*(.*)$/i))) { triggers.length = 0; triggers.push('banished'); body = m[1]; leaves = true; }
        else if ((m = s.match(/^[Ww]henever this character sings a song with Sing Together[,:]\s*(.*)$/i))) { triggers.length = 0; triggers.push('sing'); body = m[1]; preCond = { singTogetherSong: true }; }
        else if ((m = s.match(/^(?:Once during your turn, )?[Ww]henever this character sings a song[,:]\s*(.*)$/i))) { triggers.length = 0; triggers.push('sing'); body = m[1]; }
        else if ((m = s.match(/^When(?:ever)? this character is challenged[,:]?\s*(.*)$/i))) { triggers.length = 0; triggers.push('challenged'); body = m[1]; }
        else if ((m = s.match(/^When you shift this character[,:]?\s*(.*)$/i))) { triggers.length = 0; triggers.push('play'); body = m[1]; preCond = { usedShift: true }; }
        else if ((m = s.match(/^At the end of each player's turn[,:]?\s*(.*)$/i))) { triggers.length = 0; triggers.push('endTurnAny'); body = m[1].replace(/^if they have more than 2 cards in their hand, they choose and discard cards until they have 2\.?\s*(?:if they have fewer than 2 cards in their hand, they draw until they have 2\.?)?$/i, 'they adjust hand to 2'); }
        else if ((m = s.match(/^At the end of your turn[,:]?\s*(.*)$/i))) { triggers.length = 0; triggers.push('endTurn'); body = m[1]; }
        else if ((m = s.match(/^At the start of your turn[,:]?\s*(.*)$/i))) { triggers.length = 0; triggers.push('startTurn'); body = m[1]; }
        else if ((m = s.match(/^(?:During your turn, )?whenever this character deals damage to another character in a challenge[,:]?\s*(.*)$/i))) { triggers.length = 0; triggers.push('dealtChDamage'); body = m[1]; }
        else if ((m = s.match(/^(?:During your turn, )?whenever this character banishes another character in a challenge[,:]?\s*(.*)$/i))) { triggers.length = 0; triggers.push('challengeBanish'); body = m[1]; }
        else if (card.type !== 'Action') { unparsed.push(raw); continue; }

        // Condition « if … , … » puis choix facultatif « you may » (on suppose qu'un effet utile est toujours accepté)
        let cond = preCond;
        const cm = body.match(/^if (.+?),\s*(.*)$/i);
        if (cm) {
            const c2 = parseCond(cm[1]);
            if (!c2) { unparsed.push(raw); continue; }
            cond = { ...(preCond || {}), ...c2 };
            body = cm[2];
        }
        body = body.replace(/^you may\s+/i, '');
        let payCost = null, payAuto = false;
        body = body.replace(/^pay (\d+)(?: ⬡)? and banish this (item|location|character) to /i, 'pay $1 to banish this $2 to ');
        const pm = body.match(/^pay (\d+)(?: ⬡)? to (.*)$/i);
        if (pm) {
            payCost = +pm[1];
            body = pm[2];
            if (triggers.length !== 1 || triggers[0] !== 'play') payAuto = true;
        }

        let ops = parseOps(body);
        if (ops && enterExerted) ops = [{ op: 'exertSelf' }, ...ops];
        if (ops && payCost != null) ops = [{ op: payAuto ? 'payAuto' : 'payThen', cost: payCost, ops }];
        if (cond?.underAtLeast) keywords.usesUnder = true;
        if (ops) for (const trigger of triggers) effects.push({ trigger, ...(leaves ? { leaves: true } : {}), ...(cond ? { cond } : {}), ...(eventMeta ? { filter: eventMeta.filter, once: eventMeta.once, myTurn: eventMeta.myTurn, oppTurn: eventMeta.oppTurn, ...(eventMeta.limit ? { limit: eventMeta.limit } : {}) } : {}), ops });
        else unparsed.push(raw);
    }
    return { effects, unparsed, keywords, statics, abilities };
}

/** Capacité statique : « While <cond>, this character gets +N ¤ and +M ◊ / gains Evasive », « Your other characters get +N ¤ ». */
function parseStatic(s) {
    let m, cond = null, rest = s, scope = 'self';
    if ((m = s.match(/^While this (?:item|location|character) is in play, that (character|location) gains (Evasive|Ward|Bodyguard)$/i))) return { cond: null, scope: 'bound', kw: { [m[2].toLowerCase()]: true } };
    if ((m = s.match(/^For each item with a different name you have in play, this character gets \+(\d+) ◊$/i))) return { cond: null, scope: 'self', kw: {}, lorePer: { n: +m[1], what: 'itemNames' } };
    if ((m = s.match(/^During your turn, each opposing character with cost (\d+) or less gets -(\d+) ¤$/i))) return { cond: { myTurn: true }, scope: 'oppAll', kw: {}, strength: -m[2], maxCostFilter: +m[1] };
    if (/^They can't challenge or quest while this item is in play$/i.test(s)) return { cond: null, scope: 'boundAny', kw: {}, cant: { challenge: true, quest: true } };
    if ((m = s.match(/^If (you discarded a card this turn), this character gains Challenger \+(\d+) and can challenge ready characters this turn$/i))) return { cond: { discardedAtLeast: 1 }, scope: 'self', kw: {}, challenger: +m[2], ccr: { trait: null } };
    if ((m = s.match(/^Your (\w+(?: \w+)?) locations get \+(\d+) ⛉$/i)) && /^[A-Z]/.test(m[1])) return { cond: null, scope: 'locationsTrait', trait: m[1].toLowerCase(), kw: {}, willpower: +m[2] };
    if ((m = s.match(/^While (you have \d+ items named .+?), your items gain (Ward)$/i)) && parseCond(m[1])) return { cond: parseCond(m[1]), scope: 'items', kw: { ward: true } };
    if ((m = s.match(/^While (there's a character with (?:rush|evasive|bodyguard|ward|reckless|support|vanish|alert) here), this location gains (Evasive)$/i)) && parseCond(m[1])) return { cond: parseCond(m[1]), scope: 'self', kw: { evasive: true } };
    if ((m = s.match(/^Characters count as having \+(\d+) cost to sing songs while here$/i))) return { cond: null, scope: 'here', kw: {}, singBonus: +m[1] };
    let here = false;
    if ((m = s.match(/^((?:your )?(?:\w+ )?characters .+?) while here$/i))) { s = m[1]; here = true; }
    rest = s;
    if ((m = s.match(/^During your turn, if (.+?), ((?:this character|he|she|it) (?:gets?|gains?|takes no damage from challenges) ?.*)$/i)) && parseCond(m[1])) { cond = { myTurn: true, ...parseCond(m[1]) }; rest = m[2]; }
    else if (/^This character can't ⟳ to sing songs$/i.test(s)) { return { cond: null, scope: 'self', kw: {}, cant: { sing: true } }; }
    else if (/^Each turn, only one character can challenge$/i.test(s)) { return { cond: null, scope: 'anyTrait', traits: null, whenChallenged: true, kw: {}, cant: { challenge: true } }; }
    else if ((m = s.match(/^If you've played a song this turn, (this character gains \w+) this turn$/i))) { cond = { playedSong: true }; rest = m[1]; }
    else if ((m = s.match(/^(\w+)(?: and (\w+))? characters can't (quest)$/i)) && /^[A-Z]/.test(s)) { return { cond: null, scope: 'anyTrait', traits: [m[1].toLowerCase(), m[2] && m[2].toLowerCase()].filter(Boolean), kw: {}, cant: { quest: true } }; }
    else if ((m = s.match(/^During your turn, (.*)$/i))) { cond = { myTurn: true }; rest = m[1]; }
    else if ((m = s.match(/^During (?:an opponent's turn|each opponent's turn|opponents' turns), while (.+?), (.*)$/i)) && parseCond(m[1])) { cond = { oppTurn: true, ...parseCond(m[1]) }; rest = m[2]; }
    else if ((m = s.match(/^While you have only 1 character here, they (gets?) (.*)$/i))) { cond = { oneHere: true }; rest = `${m[1]} ${m[2]}`; here = true; rest = `characters ${rest}`; }
    else if ((m = s.match(/^While this character is at a location, all characters at that location (gets?|gains?) (.*)$/i))) { cond = { atLocation: true }; rest = `characters ${m[1]} ${m[2]}`; var sameLoc = true; }
    else if ((m = s.match(/^During (?:each opponent's turn|opponents' turns), (.*)$/i))) { cond = { oppTurn: true }; rest = m[1]; }
    else if ((m = s.match(/^While being challenged, (.*)$/i))) { cond = { beingChallenged: true }; rest = m[1]; }
    else if ((m = s.match(/^(?:While|If) (.+?), ((?:this character|he|she|it) (?:gets?|gains?) (?!.*(?:this turn|until)).*)$/i)) || (m = s.match(/^While (.+?), (.*)$/i))) {
        cond = parseCond(m[1]);
        if (!cond) return null;
        rest = m[2];
    }
    let subject = 'self';
    if ((m = rest.match(/^(?:This character|This location|he|she|it|they) (.*)$/i))) rest = m[1];
    else if ((m = rest.match(/^Your (other )?characters (with (?:rush|evasive|bodyguard|ward|reckless|support|vanish|alert|singer)|at locations) (gets?|gains?) (.*)$/i))) {
        rest = `${m[3]} ${m[4]}`; subject = 'filter'; var staticOther2 = !!m[1];
        var staticFilter = /locations/.test(m[2]) ? 'atLoc' : m[2].split(' ')[1].toLowerCase();
    }
    else if ((m = rest.match(/^(?:Each|All) opposing (damaged )?characters? (gets?|gains?) (.*)$/i))) { rest = `${m[2]} ${m[3]}`; subject = m[1] ? 'oppDamaged' : 'oppAll'; }
    else if ((m = rest.match(/^Opposing items can't ready at the start of their players' turns$/i))) { return { cond, scope: 'oppItems', kw: {}, cant: { ready: true } }; }
    else if ((m = rest.match(/^Your locations can't be challenged by characters with cost (\d+) or less$/i))) { return { cond, scope: 'locations', kw: {}, cant: { challengedByCost: +m[1] } }; }
    else if ((m = rest.match(/^Your locations (gains?|gets?) (.*)$/i))) { rest = `${m[1]} ${m[2]}`; subject = 'locations'; }
    else if ((m = rest.match(/^Your other characters (.*)$/i))) { rest = m[1]; subject = 'others'; }
    else if ((m = rest.match(/^Your (\w+) characters lose the Stone by Day ability$/i))) { return { cond, scope: 'trait', trait: m[1].toLowerCase(), kw: {}, noStone: true }; }
    else if (/^All characters lose Rush and can't gain Rush$/i.test(rest)) { return { cond, scope: 'everyone', kw: {}, noRush: true }; }
    else if (/^Your characters' ¤ can't be reduced below their printed value$/i.test(rest)) { return { cond, scope: 'all', kw: {}, floorStr: true }; }
    else if ((m = rest.match(/^Your characters not named (.+?) can't ready at the start of your turn$/i))) { return { cond, scope: 'allNotNamed', notNamed: m[1], kw: {}, cant: { ready: true } }; }
    else if ((m = rest.match(/^Your items named (.+?) (gains?) (.*)$/i))) { rest = `${m[2]} ${m[3]}`; subject = 'namedItems'; var staticName = m[1]; }
    else if ((m = rest.match(/^Your characters named (.+?) (gets?|gains?) (.*)$/i))) { rest = `${m[2]} ${m[3]}`; subject = 'named'; var staticName = m[1]; }
    else if ((m = rest.match(/^Your (other )?(\w+) characters (can't be challenged|can't be dealt damage unless they're being challenged)$/i)) && !/^other$/i.test(m[2])) { rest = m[3]; subject = 'trait'; var staticTrait = m[2].toLowerCase(); var staticOther = !!m[1]; var staticMinStr = null; }
    else if ((m = rest.match(/^Your (other )?(exerted )?(\w+) characters(?: with (\d+) ¤ or more)? (gets?|gains?) (.*)$/i)) && !/^other$/i.test(m[3])) { rest = `${m[5]} ${m[6]}`; subject = 'trait'; var staticTrait = m[3].toLowerCase(); var staticOther = !!m[1]; var staticMinStr = m[4] ? +m[4] : null; var staticExerted = !!m[2]; }
    else if (typeof sameLoc !== 'undefined' && (m = rest.match(/^characters (.*)$/i))) { rest = m[1]; subject = 'sameLoc'; }
    else if (here && (m = rest.match(/^(?:your )?(?:(\w+) )?characters (.*)$/i))) { rest = m[2]; subject = 'here'; if (m[1] && !/^your$/i.test(m[1])) var hereTrait = m[1].toLowerCase(); }
    else if ((m = rest.match(/^Your characters (.*)$/i))) { rest = m[1]; subject = 'all'; }
    else return null;
    if (!cond && subject === 'self' && !/^(?:gets?|gains?) /i.test(rest) && !/^can't be dealt damage unless /i.test(rest)) return null;
    if (/^can't be dealt damage$/i.test(rest) && !cond) return null;
    const out = { cond, scope: subject, kw: {} };
    if (typeof staticName !== 'undefined') out.named = staticName;
    if (typeof staticFilter !== 'undefined') { out.filter = staticFilter; if (staticOther2) out.other = true; }
    if (typeof staticTrait !== 'undefined') { out.trait = staticTrait; if (staticOther) out.other = true; if (staticMinStr != null) out.minStr = staticMinStr; if (typeof staticExerted !== 'undefined' && staticExerted) out.exerted = true; }
    if (typeof hereTrait !== 'undefined') out.trait = hereTrait;
    { let qm = rest.match(/^gains? [“"](.+)[”"]$/), pre = null;
      if (!qm) { const m2 = rest.match(/^(.+?) and gains? [“"](.+)[”"]$/); if (m2) { pre = m2[1]; qm = [null, m2[2]]; } }
      if (qm) {
        const ab = parseEffects({ fullText: qm[1], type: 'Character' });
        if (ab.unparsed.length || (!ab.abilities.length && !ab.effects.length)) return null;
        if (ab.abilities.length) out.grantAbilities = ab.abilities;
        if (ab.effects.length) out.grantEffects = ab.effects;
        if (!pre) return out;
        rest = pre;
      } }
    let any = false;
    for (const piece of (/ for each card under /.test(rest) ? [rest] : /[“"]/.test(rest) ? rest.split(/\s+and\s+/i) : rest.split(/,?\s+and\s+|,\s+/i))) {
        let k;
        if ((k = piece.match(/^(?:gets?|gains?)?\s*\+?(-?\d+) ¤$/i)) || (k = piece.match(/^gets? ([+-]\d+) ¤$/i))) { out.strength = (out.strength || 0) + +k[1]; any = true; }
        else if ((k = piece.match(/^gets? ([+-]\d+) (¤|◊|⛉)(?:,? and ([+-]\d+) (¤|◊|⛉))? for each card under (?:him|her|it|this character)$/i))) {
            const put = (n, sym) => { out[sym === '¤' ? 'strengthPerUnder' : sym === '◊' ? 'lorePerUnder' : 'willpowerPerUnder'] = +n; };
            put(k[1], k[2]); if (k[3]) put(k[3], k[4]); any = true;
        }
        else if ((k = piece.match(/^gets? ([+-]\d+) (¤|◊) for each (card in your hand|item with a different name you have in play|location you have in play|other location you have in play|other character with Singer you have in play|other character you have in play|other \w+ character you have in play|card in opponents' hands|character here|different ink type of characters you have in play)$/i))) {
            out[k[2] === '¤' ? 'strengthPer' : 'lorePer'] = { n: +k[1], what: /different ink type/.test(k[3]) ? 'inkTypes' : /opponents/.test(k[3]) ? 'oppHand' : /hand/.test(k[3]) ? 'hand' : /character here/.test(k[3]) ? 'charsHere' : /different name/.test(k[3]) ? 'itemNames' : /other location/.test(k[3]) ? 'otherLocation' : /location/.test(k[3]) ? 'location' : /with Singer/.test(k[3]) ? 'otherSinger' : (/^other (\w+) character/.exec(k[3]) && !/^other character/.test(k[3])) ? 'otherTrait' : 'otherChars', ...((/^other (\w+) character/.exec(k[3]) && !/^other character/.test(k[3])) ? { trait: /^other (\w+) character/.exec(k[3])[1].toLowerCase() } : {}) }; any = true;
        }
        else if ((k = piece.match(/^(?:gets?|gains?)?\s*([+-]\d+) ⛉$/i))) { out.willpower = (out.willpower || 0) + +k[1]; any = true; }
        else if ((k = piece.match(/^(?:gets?|gains?)?\s*([+-]\d+) ◊$/i))) { out.lore = (out.lore || 0) + +k[1]; any = true; }
        else if ((k = piece.match(/^gains? (rush|evasive|bodyguard|ward|reckless|support|vanish|alert)$/i))) { out.kw[k[1].toLowerCase()] = true; any = true; }
        else if ((k = piece.match(/^gains? the (\w+) classification$/i))) { out.grantTraits = [...(out.grantTraits || []), k[1].toLowerCase()]; any = true; }
        else if (/^can't be dealt damage$/i.test(piece)) { out.noDamage = true; any = true; }
        else if (/^takes no damage from challenges$/i.test(piece)) { out.noChallengeDmg = true; any = true; }
        else if (/^can't be dealt damage unless (?:he|she|it|they)(?:'s|'re) being challenged$/i.test(piece)) { out.noDmgUnlessCh = true; any = true; }
        else if (/^can't be challenged$/i.test(piece)) { out.cant = { ...(out.cant || {}), challenged: true }; any = true; }
        else if ((k = piece.match(/^(?:gains? )?Resist \+?(\d+)$/i))) { out.resist = +k[1]; any = true; }
        else if ((k = piece.match(/^(?:gains? )?Challenger \+?(\d+)$/i))) { out.challenger = +k[1]; any = true; }
        else if ((k = piece.match(/^(?:gains? )?Singer (\d+)$/i))) { out.singer = +k[1]; any = true; }
        else return null;
    }
    return any ? out : null;
}

/** « Whenever one of your characters quests, … » → { trigger, filter, once, myTurn, body }, ou null. */
function parseEvent(s) {
    let text = s, once = false, myTurn = false, m;
    if ((m = text.match(/^Once during your turn,\s*(.*)$/i))) { once = true; myTurn = true; text = m[1]; }
    if ((m = text.match(/^The first time (.+?) each turn,\s*(.*)$/i))) { once = true; text = `Whenever ${m[1]}, ${m[2]}`; }   // « première fois par tour » (une fois par tour)
    if ((m = text.match(/^Whenever an opponent draws a card during their turn, if it's the second card they've drawn this turn,\s*(.*)$/i))) return { trigger: 'oppSecondDraw', filter: {}, once, myTurn, oppTurn: false, body: m[1] };
    let limit = 0;
    if ((m = text.match(/^Twice during your turn,\s*(.*)$/i))) { limit = 2; myTurn = true; text = m[1]; }
    if ((m = text.match(/^During your turn,\s*(.*)$/i))) { myTurn = true; text = m[1]; }
    let oppTurn = false;
    if ((m = text.match(/^During (?:an opponent's|each opponent's|opponents') turns?,\s*(.*)$/i))) { oppTurn = true; text = m[1]; }
    if (!(m = text.match(/^(?:When|Whenever) (.+?)[,:]\s*(.*)$/i))) return null;
    const phrase = m[1], body = m[2];
    const who = '^one of your (other )?(?:(\\w+) )?characters? ';
    const tests = [
        [new RegExp(who + 'with (\\d+) ¤ or more quests$', 'i'), 'allyQuest', 'minStr'],
        [new RegExp(who + 'quests$', 'i'), 'allyQuest'],
        [new RegExp(who + 'challenges another character$', 'i'), 'allyChallenge'],
        [new RegExp(who + 'banishes another character in a challenge$', 'i'), 'allyBanishChallenge'],
        [new RegExp(who + 'is challenged$', 'i'), 'allyChallenged'],
        [new RegExp(who + 'is banished$', 'i'), 'allyBanished'],
        [new RegExp(who + 'is banished in a challenge$', 'i'), 'allyBanished', { inChallenge: true }]
    ];
    for (const [re, trigger, extra] of tests) {
        const k = phrase.match(re);
        if (!k) continue;
        const trait = k[2] && !/^(of|your)$/i.test(k[2]) ? k[2].toLowerCase() : null;
        if (extra === 'minStr') return { trigger, filter: { other: !!k[1], trait, minStr: +k[3] }, once, myTurn, oppTurn, body };
        return { trigger, filter: { other: !!k[1], trait, ...(extra || {}) }, once, myTurn, oppTurn, body };
    }
    const pl = phrase.match(/^you play (this or another |another |an? )(?:(\w+) )?(character|item|location)(?: with (\d+) ¤ or more)?$/i);
    if (pl && !/^(a|an)$/i.test(pl[2] || '')) {
        return { trigger: 'cardPlayed', filter: { other: /^another/i.test(pl[1]), trait: pl[2] ? pl[2].toLowerCase() : null, kind: pl[3].toLowerCase(), ...(pl[4] ? { minStr: +pl[4] } : {}) }, once, myTurn, oppTurn, body };
    }
    { const mv = phrase.match(/^(?:an? (\w+) character moves here|you move a character(?: with (\d+) ¤ or more)? here)$/i);
      if (mv && !/^a$/i.test(mv[1] || '')) return { trigger: 'charMoved', filter: { here: true, ...(mv[1] ? { trait: mv[1].toLowerCase() } : {}), ...(mv[2] ? { minStr: +mv[2] } : {}) }, once, myTurn, oppTurn, body }; }
    const hq = phrase.match(/^an? (\w+) character quests while here$/i);
    if (hq && !/^a$/i.test(hq[1])) return { trigger: 'allyQuest', filter: { here: true, trait: hq[1].toLowerCase() }, once, myTurn, oppTurn, body };
    if (/^one of your actions deals damage to an opposing character$/i.test(phrase)) return { trigger: 'actionDamagedOpp', filter: {}, once, myTurn, oppTurn, body };
    if (/^one of your characters is chosen for support$/i.test(phrase)) return { trigger: 'chosenSupport', filter: {}, once, myTurn, oppTurn, body };
    if (/^a location is challenged and banished$/i.test(phrase)) return { trigger: 'locChBanished', filter: {}, once, myTurn, oppTurn, body };
    if (/^a card is put into your inkwell$/i.test(phrase)) return { trigger: 'inkAdded', filter: {}, once, myTurn, oppTurn, body };
    if (/^a character is banished while here$/i.test(phrase)) return { trigger: 'charBanished', filter: { here: true, side: 'any' }, once, myTurn, oppTurn, body };
    if (/^a character banishes another character in a challenge while here$/i.test(phrase)) return { trigger: 'allyBanishChallenge', filter: { here: true }, once, myTurn, oppTurn, body };
    if (/^a character quests while here$/i.test(phrase)) return { trigger: 'allyQuest', filter: { here: true }, once, myTurn, oppTurn, body };
    let ev;
    if (/^you remove an ink drop$/i.test(phrase)) return { trigger: 'dropRemoved', filter: {}, once, myTurn, oppTurn, body };
    if (/^one of your characters or locations with a card under them is challenged$/i.test(phrase)) return { trigger: 'allyChallenged', filter: { hasUnder: true }, once, myTurn, oppTurn, body };
    if (/^another character of yours enters play exerted$/i.test(phrase)) return { trigger: 'cardPlayed', filter: { other: true, trait: null, kind: 'character', exerted: true }, once, myTurn, oppTurn, body };
    { const cb = phrase.match(/^a character with cost (\d+) or less is banished$/i); if (cb) return { trigger: 'charBanished', filter: { side: 'any', maxCost: +cb[1] }, once, myTurn, oppTurn, body }; }
    if (/^you put 1 or more cards into your discard from your deck$/i.test(phrase)) return { trigger: 'milled', filter: {}, once, myTurn, oppTurn, body };
    if (/^an opponent chooses this character for an action or ability$/i.test(phrase)) return { trigger: 'chosen', filter: { self: true, byOpp: true }, once, myTurn, oppTurn, body };
    if (/^this character is chosen for an action or an item's ability$/i.test(phrase)) return { trigger: 'chosen', filter: { self: true }, once, myTurn, oppTurn, body, ...(limit ? { limit } : {}) };
    if (/^a card leaves your discard$/i.test(phrase)) return { trigger: 'discardLeft', filter: {}, once, myTurn, oppTurn, body };
    if (/^an opposing character becomes exerted$/i.test(phrase)) return { trigger: 'oppExerted', filter: {}, once, myTurn, oppTurn, body };
    if (/^a character is challenged while here$/i.test(phrase)) return { trigger: 'allyChallenged', filter: { here: true }, once, myTurn, oppTurn, body };
    if (/^you use the Boost ability of a character$/i.test(phrase)) return { trigger: 'boostUsed', filter: {}, once, myTurn, oppTurn, body };
    if (/^you play a character or location with Boost$/i.test(phrase)) return { trigger: 'cardPlayed', filter: { other: false, trait: null, kind: null, kinds: ['character', 'location'], hasBoost: true }, once, myTurn, oppTurn, body };
    if ((ev = phrase.match(/^you play a character with cost (\d+) or less$/i))) return { trigger: 'cardPlayed', filter: { other: false, trait: null, kind: 'character', maxCost: +ev[1] }, once, myTurn, oppTurn, body };
    if ((ev = phrase.match(/^another (?:(\w+) )?character is banished( in a challenge)?$/i))) return { trigger: 'charBanished', filter: { side: 'any', other: true, trait: ev[1] ? ev[1].toLowerCase() : null, ...(ev[2] ? { inChallenge: true } : {}) }, once, myTurn, oppTurn, body };
    if ((ev = phrase.match(/^an opposing (?:(\w+) )?character is banished$/i))) return { trigger: 'charBanished', filter: { side: 'opp', trait: ev[1] && !/^(a|an)$/i.test(ev[1]) ? ev[1].toLowerCase() : null }, once, myTurn, oppTurn, body };
    if ((ev = phrase.match(/^an? (?:(\w+) )?character is banished$/i)) && !/^(opposing|another)$/i.test(ev[1] || '')) return { trigger: 'charBanished', filter: { side: 'any', trait: ev[1] ? ev[1].toLowerCase() : null }, once, myTurn, oppTurn, body };
    if ((ev = phrase.match(/^one of your other (?:(\w+) )?characters is challenged and banished$/i))) return { trigger: 'allyChallengedBanished', filter: { other: true, trait: ev[1] ? ev[1].toLowerCase() : null }, once, myTurn, oppTurn, body };
    if (/^an item is banished$/i.test(phrase)) return { trigger: 'itemBanished', filter: {}, once, myTurn, oppTurn, body };
    if ((ev = phrase.match(/^you pay (\d+) or less to play (?:a card|an? (non-character|character))$/i))) return { trigger: 'paidPlay', filter: { maxPaid: +ev[1], ...(ev[2] ? { paidKind: ev[2].toLowerCase().replace('-', '') } : {}) }, once, myTurn, oppTurn, body };
    if (/^(?:a card is put into your inkwell|you put a card into your inkwell)$/i.test(phrase)) return { trigger: 'inked', filter: {}, once, myTurn, oppTurn, body };
    if (/^you remove (?:1 or more )?damage from one of your characters$/i.test(phrase)) return { trigger: 'healed', filter: {}, once, myTurn, oppTurn, body };
    if (/^a character here challenges another character$/i.test(phrase)) return { trigger: 'allyChallenge', filter: { here: true }, once, myTurn, oppTurn, body };
    if (/^an opposing character quests$/i.test(phrase)) return { trigger: 'oppQuest', filter: {}, once, myTurn, oppTurn, body };
    if (/^an opposing character challenges$/i.test(phrase)) return { trigger: 'oppChallenge', filter: {}, once, myTurn, oppTurn, body };
    if (/^a character moves here$|^you move a character here$/i.test(phrase)) return { trigger: 'moveHere', filter: {}, once, myTurn, oppTurn, body };
    if (/^this character moves to a location$/i.test(phrase)) return { trigger: 'selfMoved', filter: { self: true }, once, myTurn, oppTurn, body };
    if (/^you put a card under this character$/i.test(phrase)) return { trigger: 'putUnder', filter: { self: true }, once, myTurn, oppTurn, body };
    if (/^you put a card under one of your other characters$/i.test(phrase)) return { trigger: 'putUnder', filter: { other: true }, once, myTurn, oppTurn, body };
    if (/^you put a card under one of your characters or locations$/i.test(phrase)) return { trigger: 'putUnder', filter: {}, once, myTurn, oppTurn, body };
    if (/^an opponent plays a song$/i.test(phrase)) return { trigger: 'oppSongPlayed', filter: {}, once, myTurn, oppTurn, body };
    if (/^you play a song$/i.test(phrase)) return { trigger: 'songPlayed', filter: {}, once, myTurn, oppTurn, body };
    if (/^you play an action$/i.test(phrase)) return { trigger: 'actionPlayed', filter: {}, once, myTurn, oppTurn, body };
    if ((ev = phrase.match(/^you play a (second|third|fourth) action(?: this turn)?$/i))) return { trigger: 'actionPlayed', filter: { nthAction: { second: 2, third: 3, fourth: 4 }[ev[1].toLowerCase()] }, once, myTurn, oppTurn, body };
    return null;
}

/** Condition d'un effet → objet évalué par le moteur, ou null si elle n'est pas comprise. */
function parseCond(text) {
    let m;
    let t = text.trim().replace(/\.$/, "");
    if ((m = t.match(/^you have (\d+) or more cards in your hand$/i))) return { handAtLeast: +m[1] };
    if ((m = t.match(/^you have (\d+) or fewer cards in your hand$/i))) return { handAtMost: +m[1] };
    if (/^you have no cards in your hand$/i.test(t)) return { handAtMost: 0 };
    if ((m = t.match(/^you have (?:a|another) character named (.+?) in play$/i))) return { named: m[1] };
    if (/^you played another character this turn$/i.test(t)) return { playedAnother: true };
    if (/^(?:an|chosen) opponent has more cards in their hand than you$/i.test(t)) return { oppMoreCards: true };
    if ((m = t.match(/^you have (\d+) or more characters in play$/i))) return { charsAtLeast: +m[1] };
    if ((m = t.match(/^you have (\d+) or more other (\w+) characters in play$/i))) return { otherTraitAtLeast: { n: +m[1], trait: m[2].toLowerCase() } };
    if ((m = t.match(/^you have another (\w+) character in play$/i))) return { otherTrait: m[1].toLowerCase() };
    if ((m = t.match(/^you have a (\w+) character in play$/i))) return { trait: m[1].toLowerCase() };
    if ((m = t.match(/^you have (\d+) or more ([A-Za-z]+(?: [A-Za-z]+)?) characters in play$/i)) && !/^other$/i.test(m[2])) return { traitAtLeast: { n: +m[1], trait: m[2].toLowerCase() } };
    if ((m = t.match(/^you have (\d+) or more other characters in play$/i))) return { otherCharsAtLeast: +m[1] };
    if (/^you have a location in play$/i.test(t)) return { hasLocation: true };
    if ((m = t.match(/^you have an exerted character named (.+?) in play$/i))) return { namedExerted: m[1] };
    if (/^you played another character this turn$/i.test(t) === false && /^you've played another character this turn$/i.test(t)) return { playedAnother: true };
    if (/^you have a character in play with damage$/i.test(t)) return { anyDamaged: true };
    if ((m = t.match(/^you have a character in play with (\d+) ¤ or more$/i))) return { charStrAtLeast: +m[1] };
    if ((m = t.match(/^you have (\d+) or more other characters in play with (\d+) (¤|⛉) or more$/i))) return { othersStatAtLeast: { n: +m[1], min: +m[2], stat: m[3] === '⛉' ? 'willpower' : 'strength' } };
    if (/^you removed damage this way$/i.test(t)) return { removedSome: true };
    if (/^any of the cards that were under them are character cards$/i.test(t)) return { hadCharUnder: true };
    if (/^an opposing character took damage this turn$/i.test(t)) return { oppDamagedThis: true };
    if (/^you have an ink drop$/i.test(t)) return { hasDrop: true };
    if (/^you got an ink drop this turn$/i.test(t)) return { gotDropTurn: true };
    if (/^you removed an ink drop to play (?:this action|this character|her|him|it)$/i.test(t)) return { removedDrop: true };
    if ((m = t.match(/^an? (?:\w+ )?character named (.+?) is chosen$/i))) return { targetNamed: m[1] };
    if (/^you have a song card in your discard$/i.test(t)) return { songInDiscard: true };
    if (/^an opponent has a song card in their discard$/i.test(t)) return { oppSongInDiscard: true };
    if (/^you have more cards in your inkwell than each opposing player$/i.test(t)) return { moreInk: true };
    if ((m = t.match(/^you have an item named (.+?) in play$/i))) return { namedItem: m[1] };
    if ((m = t.match(/^you have a location named (.+?) in play$/i))) return { namedLocation: m[1] };
    if (/^none of your characters challenged this turn$/i.test(t)) return { noChallenge: true };
    if ((m = t.match(/^an opponent has (\d+) lore$/i))) return { oppLoreAtMost: +m[1] };
    if ((m = t.match(/^an opponent has (\d+) or more ready characters in play$/i))) return { oppReadyAtLeast: +m[1] };
    if (/^you have a character here$/i.test(t)) return { charHere: true };
    if (/^this character is at a location$/i.test(t)) return { atLocation: true };
    if (/^(?:he|she|it)'s at a location$/i.test(t)) return { atLocation: true };
    t = t.replace(/ character or (?:a |an )(?=[A-Z])/g, ' or ');
    if ((m = t.match(/^(?:you have (another|a|an) |(a|an) )([A-Z][\w']*(?: [A-Z][\w']*)*(?: or (?:a |an )?[A-Z][\w']*(?: [A-Z][\w']*)*)*) characters? (?:in play|is in play)$/))) {
        const anySide = /is in play$/.test(t);
        return { anyTraits: m[3].toLowerCase().replace(/ (?:a|an) /g, ' ').split(/ or /).map(x => x.replace(/^(?:a|an) /, '')), other: /another/i.test(m[1] || ''), anySide };
    }
    if ((m = t.match(/^you have (another |a )character with (\d+) (⛉|¤) or more in play$/i))) return { charStat: { stat: m[3] === '⛉' ? 'willpower' : 'strength', n: +m[2], other: /another/i.test(m[1]) } };
    if (/^you have a character or location in play with a card under them$/i.test(t)) return { anyUnder: true };
    if ((m = t.match(/^you have (\d+) or more ([A-Z][\w']*(?: [A-Z][\w']*)*) character cards in your discard$/))) return { discardTraitAtLeast: { trait: m[2].toLowerCase(), n: +m[1] } };
    if ((m = t.match(/^you have a character card named (.+?) in your discard$/i))) return { discardNamed: m[1] };
    if (/^you played a character this turn$/i.test(t)) return { charsPlayedAtLeast: 1 };
    if (/^(?:you've put|you put) a card under (?:him|her|them|it|one of your characters or locations) this turn$/i.test(t)) return { putUnderTurn: true };
    if ((m = t.match(/^you played (\d+) or more characters this turn$/i))) return { charsPlayedAtLeast: +m[1] };
    if ((m = t.match(/^you have (\d+) or more exerted characters in play$/i))) return { exertedAtLeast: +m[1] };
    if (/^an opponent has an exerted character in play$/i.test(t)) return { oppExerted: true };
    if ((m = t.match(/^there's a song card in your discard$/i))) return { songDiscardAtLeast: 1 };
    if ((m = t.match(/^you have (\d+) or more items in play$/i))) return { itemsAtLeast: +m[1] };
    if (/^a character of yours quested this turn$/i.test(t)) return { questedThisTurn: true };
    if (/^an opponent has more cards in their inkwell than you$/i.test(t)) return { oppMoreInk: true };
    if ((m = t.match(/^(\d+) or more (?:other )?cards were put into your discard this turn$/i))) return { discardedAtLeast: +m[1] };
    if (/^you discarded a card this turn$/i.test(t)) return { discardedAtLeast: 1 };
    if (/^1 or more cards have left a player's discard this turn$/i.test(t)) return { discardLeftAny: true };
    if (/^there was an exerted character here$/i.test(t)) return { exertedHere: true };
    if (/^it has the same name as another card in your discard$/i.test(t)) return { songNameInDiscard: true };
    { const bn = t.match(/^a character named (.+?) was banished this turn$/i); if (bn) return { bannedNamed: bn[1] }; }
    if (/^the item you played has a different name than each other item you have in play$/i.test(t)) return { newItemName: true };
    if (/^you have a character in play with the highest cost, or tied for highest cost$/i.test(t)) return { highestCost: true };
    if ((m = t.match(/^you've played a character with cost (\d+) or more this turn$/i))) return { playedCostAtLeast: +m[1] };
    if ((m = t.match(/^you have (\d+) or more cards in your inkwell$/i))) return { inkAtLeast: +m[1] };
    if (/^this character has no damage$/i.test(t)) return { noDamage: true };
    if (/^this character has damage$/i.test(t)) return { hasDamage: true };
    if ((m = t.match(/^this character has (\d+) ¤ or more$/i))) return { selfStrengthAtLeast: +m[1] };
    if (/^you have an item in play$/i.test(t)) return { hasItem: true };
    if (/^an opposing damaged character is in play$/i.test(t)) return { oppDamaged: true };
    if (/^all cards in your inkwell are exerted$/i.test(t)) return { inkAllExerted: true };
    if (/^you have a song card in your discard$/i.test(t)) return { songDiscardAtLeast: 1 };
    if ((m = t.match(/^you have (\d+) or more song cards in your discard$/i))) return { songDiscardAtLeast: +m[1] };
    if (/^(?:he|she|it) had a card under (?:him|her|it)$/i.test(t)) return { underAtLeast: 1 };
    if (/^this character has a card under (?:him|her|it)$/i.test(t)) return { underAtLeast: 1 };
    if (/^an opponent has more lore than you$/i.test(t)) return { oppMoreLore: true };
    if (/^an opponent has more characters in play than you$/i.test(t)) return { oppMoreChars: true };
    if (/^you(?:'ve| have)? played an action this turn$/i.test(t)) return { playedActionThisTurn: true };
    if ((m = t.match(/^you(?:'ve| have)? played (\d+) or more cards this turn$/i))) return { playedAtLeast: +m[1] };
    if (/^a character was banished in a challenge this turn$/i.test(t)) return { banishedInChallenge: 'any' };
    if (/^an opposing character was banished in a challenge this turn$/i.test(t)) return { banishedInChallenge: 'opp' };
    if ((m = t.match(/^you(?:'ve)? played an? ([A-Z][\w']*(?: [A-Z][\w']*)*) character this turn$/))) return { playedTrait: m[1].toLowerCase() };
    if (/^a character quested this turn$/i.test(t)) return { anyQuested: true };
    if (/^you removed (?:1 or more )?damage from (?:a|one of your) characters? this turn$/i.test(t)) return { healedThisTurn: true };
    if (/^you removed damage from a character this turn$/i.test(t)) return { healedThisTurn: true };
    if (/^a character was banished this turn$/i.test(t)) return { banishedThis: { any: true } };
    if ((m = t.match(/^one of your ([A-Z][\w']*(?: [A-Z][\w']*)*) characters was banished this turn$/))) return { banishedThis: { own: true, trait: m[1].toLowerCase() } };
    if (/^you(?:'ve| have)? played a song this turn$/i.test(t)) return { playedSong: true };
    if ((m = t.match(/^you have characters named (.+?) and (.+?) in play$/i))) return { namedAll: [m[1], m[2]] };
    if ((m = t.match(/^you have (\d+) items named (.+?) in play$/i))) return { namedItems: { n: +m[1], name: m[2] } };
    if ((m = t.match(/^there's a character with (rush|evasive|bodyguard|ward|reckless|support|vanish|alert) here$/i))) return { charHereKw: m[1].toLowerCase() };
    if (/^(?:a|one of your) characters? (?:of yours )?challenged this turn$/i.test(t)) return { challengedThisTurn: true };
    if (/^none of your characters challenged this turn$/i.test(t)) return { noChallengedThisTurn: true };
    if (/^you used Shift to play (?:this character|her|him|it)$/i.test(t)) return { usedShift: true };
    if (/^there's a card under (?:this character|him|her|it|them)$/i.test(t)) return { underAtLeast: 1 };
    if (/^this character is exerted$/i.test(t)) return { selfExerted: true };
    if ((m = t.match(/^you have (\d+) or more cards in your discard$/i))) return { discardAtLeast: +m[1] };
    if ((m = t.match(/^you have (a|another) character with (rush|evasive|bodyguard|ward|reckless|support|vanish|alert|singer) in play$/i))) return { charWithKw: m[2].toLowerCase(), other: /another/i.test(m[1]) };
    if (/ and /.test(t) && !/ named /i.test(t)) {
        const parts = t.split(/ and /i).map(parseCond);
        if (parts.every(Boolean)) return Object.assign({}, ...parts);
    }
    return null;
}

const KEYWORDS = ['rush', 'evasive', 'bodyguard', 'ward', 'reckless', 'support', 'vanish', 'alert'];

/** « chosen opposing character with 2 ¤ or less » → { side, kind, filtres }, ou null. */
export function parseTarget(text) {
    let hasUnder = false, hasBoost = false;
    text = String(text).trim().replace(/ with a card under (?:them|him|her|it)$/i, () => { hasUnder = true; return ''; }).replace(/ with Boost$/i, () => { hasBoost = true; return ''; });
    const m = String(text).trim().match(/^chosen (?:((?:(?!or\b|item\b|location\b|character\b)[\w'-]+)(?: (?!item\b|location\b|character\b)[\w'-]+)*) )?(character, item, or location|character or item|item or location|character or location|character|item|location)( of yours)?(?: with (\d+) ¤ or less| with cost (\d+) or less| with (\d+) ¤ or more| named (.+?)| with (rush|evasive|bodyguard|ward|reckless|support|vanish|alert|singer))?$/i);
    if (!m) return null;
    const kindText = m[2].toLowerCase();
    const spec = { side: 'any', kind: kindText.includes(' or ') || kindText.includes(',') ? 'any' : kindText };
    if (spec.kind === 'any' && !/^character, item, or location$/.test(kindText)) spec.kinds = kindText.replace(/ or /g, ',').split(',').map(x => x.trim()).filter(Boolean);
    const words = (m[1] || '').toLowerCase().split(/\s+/).filter(Boolean);
    for (let k = 0; k + 1 < words.length; k++) if (words[k] === 'seven' && words[k + 1] === 'dwarfs') words.splice(k, 2, 'seven dwarfs');
    const orAt = words.indexOf('or');
    if (orAt > 0 && orAt === words.length - 2) { spec.traitsAny = [words[orAt - 1], words[orAt + 1]]; words.splice(orAt - 1, 3); }
    for (const word of words) {
        if (word === 'opposing') spec.side = 'opp';
        else if (word === 'damaged') spec.damaged = true;
        else if (word === 'exerted') spec.exerted = true;
        else if (word === 'ready') spec.ready = true;
        else if (!spec.trait) spec.trait = word; // « chosen Princess character »
        else return null;
    }
    if (m[3]) spec.side = 'own';
    if (m[4]) spec.maxStrength = +m[4];
    if (m[5]) spec.maxCost = +m[5];
    if (m[6]) spec.minStrength = +m[6];
    if (m[7]) spec.named = m[7];
    if (m[8]) spec.hasKw = m[8].toLowerCase();
    if (hasUnder) spec.hasUnder = true;
    if (hasBoost) spec.hasBoost = true;
    return spec;
}

/** Opérations qui visent une cible choisie : dégâts, bannir, renvoyer, épuiser, redresser, soigner, bonus, mot-clé. */
function parseTargetedOp(p, ops) {
    p = p.replace(/\b(?:one|up to \d+) of your (?:other )?characters\b/i, 'chosen character of yours');
    let times = 1;
    p = p.replace(/\bchosen characters and\/or locations\b/i, 'chosen characters or locations');
    const multi3 = p.match(/\bup to (\d+) chosen characters, items, or locations\b/i);
    if (multi3) { p = p.replace(multi3[0], 'chosen character, item, or location').replace(/ each\b/, ''); }
    const multi = p.match(/\bup to (\d+) chosen (opposing |exerted |damaged )?characters( or locations)?\b/i) || (multi3 ? [multi3[0], multi3[1]] : null);
    if (multi && multi3) times = +multi3[1];
    else if (multi) { times = +multi[1]; p = p.replace(multi[0], `chosen ${multi[2] || ''}character${multi[3] ? ' or location' : ''}`).replace(/\bget\b/i, 'gets').replace(/\bgain\b/i, 'gains').replace(/\bcan't\b/i, "can't"); }
    const before = ops.length;
    const another = /\banother chosen\b/i.test(p);
    if (another) p = p.replace(/\banother chosen\b/i, 'chosen');
    const ok = parseTargetedOpInner(p, ops);
    if (ok && another) for (let k = before; k < ops.length; k++) ops[k].exclSelf = true;
    if (ok && times > 1) for (let k = before; k < ops.length; k++) ops[k].times = times;
    return ok;
}

function parseTargetedOpInner(p, ops) {
    let m, spec;
    const T = '(chosen .+?)';
    const duration = txt => (/until the start of your next turn|during their next turn/i.test(txt) ? 'next' : 'turn');
    if ((m = p.match(new RegExp(`^gain lore equal to ${T}'s ◊$`, 'i'))) && (spec = parseTarget(m[1]))) ops.push({ op: 'buff', target: spec, gainLoreEqual: true, duration: 'turn' });
    else if ((m = p.match(new RegExp(`^each opponent loses lore equal to the damage on ${T}(?:, to a maximum of (\\d+) lore each)?$`, 'i'))) && (spec = parseTarget(m[1]))) ops.push({ op: 'byDamage', kind: 'oppLose', max: m[2] ? +m[2] : 99, target: spec });
    else if ((m = p.match(new RegExp(`^draw cards equal to the damage on ${T}, then banish (?:them|him|her|it)$`, 'i'))) && (spec = parseTarget(m[1]))) ops.push({ op: 'byDamage', kind: 'drawBanish', target: spec });
    else if ((m = p.match(new RegExp(`^deal (\\d+) damage to ${T}$`, 'i'))) && (spec = parseTarget(m[2]))) ops.push({ op: 'damage', n: +m[1], target: spec });
    else if ((m = p.match(new RegExp(`^give ${T} ([+-]\\d+) (¤|◊)(?: this turn| until the start of your next turn)?$`, 'i'))) && (spec = parseTarget(m[1]))) {
        ops.push({ op: 'buff', target: spec, [m[3] === '¤' ? 'strength' : 'lore']: +m[2], duration: duration(p) });
    } else if ((m = p.match(new RegExp(`^give ${T} (Challenger|Resist) \\+(\\d+)(?: and (Challenger|Resist) \\+(\\d+))?(?: this turn| until the start of your next turn)?$`, 'i'))) && (spec = parseTarget(m[1]))) {
        const num = { [m[2].toLowerCase()]: +m[3] };
        if (m[4]) num[m[4].toLowerCase()] = +m[5];
        ops.push({ op: 'buff', target: spec, ...num, duration: duration(p) });
    }
    else if ((m = p.match(new RegExp(`^${T} gains? Challenger \\+(\\d+) and [“"]This character can challenge ready characters[”"](?: this turn)?$`, 'i'))) && (spec = parseTarget(m[1]))) {
        ops.push({ op: 'buff', target: spec, challenger: +m[2], ccr: true, duration: 'turn' });
    }
    else if ((m = p.match(new RegExp(`^${T} gains? (Challenger|Resist) \\+(\\d+)(?: this turn| until the start of your next turn)?$`, 'i'))) && (spec = parseTarget(m[1]))) {
        ops.push({ op: 'buff', target: spec, [m[2].toLowerCase()]: +m[3], duration: duration(p) });
    }
    else if ((m = p.match(new RegExp(`^put ${T} into (?:their|its|your) player's inkwell facedown(?: and exerted)?$`, 'i'))) && (spec = parseTarget(m[1]))) ops.push({ op: 'inkTarget', target: spec });
    else if ((m = p.match(new RegExp(`^remove all damage from ${T}$`, 'i'))) && (spec = parseTarget(m[1]))) ops.push({ op: 'heal', n: 99, target: spec });
    else if ((m = p.match(new RegExp(`^banish ${T}$`, 'i'))) && (spec = parseTarget(m[1]))) ops.push({ op: 'banish', target: spec });
    else if ((m = p.match(new RegExp(`^return ${T} to (?:their|its|your|his|her) (?:player's )?hand$`, 'i'))) && (spec = parseTarget(m[1]))) ops.push({ op: 'bounce', target: spec });
    else if ((m = p.match(new RegExp(`^exert ${T}$`, 'i'))) && (spec = parseTarget(m[1]))) ops.push({ op: 'exert', target: spec });
    else if ((m = p.match(new RegExp(`^ready ${T}$`, 'i'))) && (spec = parseTarget(m[1]))) ops.push({ op: 'ready', target: spec });
    else if ((m = p.match(new RegExp(`^remove up to (\\d+) damage from ${T}$`, 'i'))) && (spec = parseTarget(m[2]))) ops.push({ op: 'heal', n: +m[1], target: spec });
    else if ((m = p.match(new RegExp(`^${T} gets? ([+-]\\d+) (¤|◊)(?: this turn| until the start of your next turn)?$`, 'i'))) && (spec = parseTarget(m[1]))) {
        ops.push({ op: 'buff', target: spec, [m[3] === '¤' ? 'strength' : 'lore']: +m[2], duration: duration(p) });
    } else if ((m = p.match(new RegExp(`^${T} gains? (${KEYWORDS.join('|')})(?: this turn| until the start of your next turn| during their next turn)?$`, 'i'))) && (spec = parseTarget(m[1]))) {
        ops.push({ op: 'grant', target: spec, kw: m[2].toLowerCase(), duration: duration(p) });
    } else if ((m = p.match(new RegExp(`^give ${T} (${KEYWORDS.join('|')})(?: this turn| until the start of your next turn)?$`, 'i'))) && (spec = parseTarget(m[1]))) {
        ops.push({ op: 'grant', target: spec, kw: m[2].toLowerCase(), duration: duration(p) });
    } else if ((m = p.match(new RegExp(`^${T} can't (quest|challenge|ready)(?: during their next turn| at the start of their next turn| until the start of your next turn)$`, 'i'))) && (spec = parseTarget(m[1]))) {
        ops.push({ op: 'restrict', target: spec, what: m[2].toLowerCase(), duration: 'next' });
    }
    else if ((m = p.match(new RegExp(`^(?:until the start of your next turn, )?${T} can't challenge and must quest(?: during their next turn)?(?: if able)?(?: during their next turn)?$`, 'i'))) && (spec = parseTarget(m[1]))) {
        // « doit quêter » non modélisé : l'adversaire quêterait de toute façon avec un personnage qui ne peut pas défier
        ops.push({ op: 'restrict', target: spec, what: 'challenge', duration: 'next' });
    }
    else if ((m = p.match(/^add (?:his|her|its) ⛉ to ((?:another )?chosen character)'s ¤ this turn$/i)) && (spec = parseTarget(m[1].replace(/^another /, '')))) ops.push({ op: 'buff', target: { ...spec, exclSelf: true }, strengthFrom: 'selfWillpower', duration: 'turn' });
    else if ((m = p.match(/^shuffle this (?:card|character) into your deck to (.+)$/i)) && parseOps(m[1])) ops.push({ op: 'shuffleSelfIn' }, ...parseOps(m[1]));
    else if ((m = p.match(new RegExp(`^${T} gets? \\+¤ equal to (?:their|his|her|its) ⛉(?: this turn)?$`, 'i'))) && (spec = parseTarget(m[1]))) ops.push({ op: 'buff', target: spec, strengthFrom: 'willpower', duration: 'turn' });
    else if ((m = p.match(new RegExp(`^${T} gains singer and counts as having \\+(\\d+) cost to sing songs this turn$`, 'i'))) && (spec = parseTarget(m[1]))) ops.push({ op: 'buff', target: spec, singBonus: +m[2], duration: 'turn' });
    else if ((m = p.match(new RegExp(`^${T} gets -(\\d+) ¤ and can't ⟳ to sing songs until the start of your next turn$`, 'i'))) && (spec = parseTarget(m[1]))) ops.push({ op: 'buff', target: spec, strength: -m[2], duration: 'next' }, { op: 'restrict', what: 'sing', duration: 'next', ref: 'last' });
    else if ((m = p.match(new RegExp(`^${T} takes no damage while challenging this turn$`, 'i'))) && (spec = parseTarget(m[1]))) ops.push({ op: 'buff', target: spec, noChDmg: true, duration: 'turn' });
    else if ((m = p.match(new RegExp(`^${T} gets? \\+(\\d+) ¤ this turn for each song card in your discard$`, 'i'))) && (spec = parseTarget(m[1]))) ops.push({ op: 'buff', target: spec, strengthPerSong: +m[2], duration: 'turn' });
    else if ((m = p.match(new RegExp(`^${T} can challenge ready characters this turn$`, 'i'))) && (spec = parseTarget(m[1]))) ops.push({ op: 'buff', target: spec, ccr: true, duration: 'turn' });
    else if ((m = p.match(new RegExp(`^${T} can't be challenged(?: until the start of your next turn)?$`, 'i'))) && (spec = parseTarget(m[1]))) {
        ops.push({ op: 'restrict', target: spec, what: 'challenged', duration: /next turn/i.test(p) ? 'next' : 'turn' });
    } else if ((m = p.match(new RegExp(`^${T} (?:gets?|gains?) (.+?)(?: this turn| until the start of your next turn)?$`, 'i'))) && (spec = parseTarget(m[1]))) {
        const sub = [];
        for (const piece of m[2].split(/,? and /i)) {
            let k;
            if ((k = piece.match(/^([+-]\d+) (¤|◊)$/))) sub.push({ op: 'buff', target: spec, [k[2] === '¤' ? 'strength' : 'lore']: +k[1], duration: duration(p) });
            else if ((k = piece.match(/^(?:gains? )?the (\w+) classification$/i))) sub.push({ op: 'grant', target: spec, trait: k[1].toLowerCase(), duration: duration(p) });
            else if ((k = piece.match(/^(?:gains? )?(Challenger|Resist) \+(\d+)$/i))) sub.push({ op: 'buff', target: spec, [k[1].toLowerCase()]: +k[2], duration: duration(p) });
            else if ((k = piece.match(new RegExp(`^(?:gains? )?(${KEYWORDS.join('|')})$`, 'i')))) sub.push({ op: 'grant', target: spec, kw: k[1].toLowerCase(), duration: duration(p) });
            else return false;
        }
        if (sub.length < 2 && !sub[0]?.trait) return false;
        sub.forEach((o, i) => ops.push(i === 0 ? o : { ...o, ref: 'last' }));
    }
    else return false;
    return true;
}

const KINDS = 'character|item|action|location|song';

/** « Look at the top N cards of your deck. You may reveal … and put it into your hand. Put the rest … » → op 'dig', ou null. */
function parseDig(body) {
    const m = body.match(/^look at the top (\d+|a|one|two|three|four|five|six|seven) cards? of your deck[.,]?\s*(?:then\s+)?(.*)$/i);
    if (!m) return null;
    const n = num(m[1].toLowerCase()) || 1;
    let tail = m[2].trim().replace(/\.$/, '');
    let rest = 'bottom', take = [];
    // Le reste : fond du deck, défausse, encrier
    tail = tail.replace(/^put (a|one|two|three|\d+) into your hand and the rest on the bottom of your deck(?: in any order)?$/i, 'put $1 into your hand. put the rest on the bottom of your deck in any order');
    if (/\s*put the rest on the bottom of your deck in any order$/i.test(tail)) tail = tail.replace(/\.?\s*put the rest on the bottom of your deck in any order$/i, '');
    else if (/\s*put the rest into your discard$/i.test(tail)) { rest = 'discard'; tail = tail.replace(/\.?\s*put the rest into your discard$/i, ''); }
    else if (/^put one into your hand and the rest on the bottom of your deck(?: in any order)?$/i.test(tail)) return { op: 'dig', n, take: [{ kind: null, max: 1 }], rest: 'bottom', must: true };
    else if (/^put one into your hand and the other on the bottom of (?:the|your) deck$/i.test(tail)) return { op: 'dig', n, take: [{ kind: null, max: 1 }], rest: 'bottom', must: true };
    else if (/^put one into your hand and the other into your inkwell facedown and exerted$/i.test(tail)) return { op: 'dig', n, take: [{ kind: null, max: 1 }], rest: 'inkwell', must: true };
    else if (tail === '') return null;
    else return null;
    { const pm = tail.match(/^put (a|one|two|three|\d+) into your hand$/i); if (pm) return { op: 'dig', n, take: [{ kind: null, max: num(pm[1].toLowerCase()) || 1 }], rest, must: true }; }
    // « You may reveal [up to] K <genre> card(s) [and up to K' …] and put it/them into your hand »
    const r = tail.match(/^you may reveal (.+?)(?: cards?)? and (?:put (?:it|them) into your hand|play it for free)$/i) || tail.match(/^you may reveal (.+?) cards? and up to .+$/i);
    if (!r) return null;
    let grp = 0;
    for (const piece of tail.replace(/^you may reveal /i, '').replace(/ and (?:put (?:it|them) into your hand|play it for free)$/i, '').split(/ and (?=up to|an?\b|\d)/i)) {
        const alts = piece.split(/ or (?=an?\b)/i);
        grp++;
        for (const alt of alts) {
            const k = alt.match(new RegExp(`^(?:up to )?(a|an|one|two|\\d+)\\s+((?:[\\w']+ )*?)(${KINDS})(?: cards?)?(?: with cost (\\d+) or less)?(?: cards?)?(?: named (.+))?$`, 'i'));
            if (!k) return null;
            const tr = k[2].trim();
            take.push({ kind: k[3].toLowerCase(), trait: tr ? tr.toLowerCase() : null, max: num(k[1].toLowerCase()) || 1, maxCost: k[4] ? +k[4] : null, named: k[5] || null, grp: alts.length > 1 ? grp : null });
        }
    }
    return take.length ? { op: 'dig', n, take, rest, ...(/ and play it for free$/i.test(tail) ? { play: true } : {}) } : null;
}

/** Phrase d'effet → liste d'opérations, ou null si une partie n'est pas comprise. */
function parseOps(body) {
    const ops = [];
    const modalBoth = body.match(/^choose one of the following\.? if you have another (\w+) character in play, choose both instead:?\s*((?:•.*)+)$/i);
    if (modalBoth) {
        const options = modalBoth[2].split('•').map(x => x.trim().replace(/\.$/, '')).filter(Boolean).map(x => parseOps(x.replace(/^you may\s+/i, '')));
        if (options.length >= 2 && options.every(Boolean)) return [{ op: 'choose', options, bothIf: { otherTraitAtLeast: { n: 1, trait: modalBoth[1].toLowerCase() } } }];
        return null;
    }
    const modal = body.match(/^choose one(?: of the following)?:?\s*((?:•.*)+)$/i);
    if (modal) {
        const options = modal[1].split('•').map(x => x.trim().replace(/\.$/, '')).filter(Boolean).map(x => parseOps(x.replace(/^you may\s+/i, '')));
        if (options.length >= 2 && options.every(Boolean)) return [{ op: 'choose', options }];
        return null;
    }
    const condM = body.match(/^if (.+?), (.*)$/i);
    if (condM && !/\binstead\b|\botherwise\b/i.test(body)) {
        const c = parseCond(condM[1]);
        const inner = c ? parseOps(condM[2].replace(/^you may\s+/i, '')) : null;
        if (inner) return [{ op: 'if', cond: c, ops: inner }];
    }
    // Recherche dans le dessus du deck : « Look at the top N cards… reveal a X card and put it into your hand. Put the rest on the bottom »
    const look = body.match(/^look at the top (\d+|a|one|two|three|four|five) cards? of your deck\.?\s*(?:you may reveal an? (character|item|action|location|song)? ?card(?: with [^.]*?)?(?: named [^.]*?)? and put it into your hand\.?)?\s*(?:put the rest on the bottom of your deck in any order\.?)?$/i);
    const loot = body.match(/^(?:you may )?draw (a|an|one|two|three|\d+) cards?,? then choose and discard (?:a|one|\d+) cards?$/i);
    if (loot) return [{ op: 'loot', n: num(loot[1].toLowerCase()) }];
    if (look) return [{ op: 'search', n: num(look[1].toLowerCase()) || 1, kind: (look[2] || '').toLowerCase() || null }];
    const dig = parseDig(body);
    if (dig) return [dig];
    let rt;
    if ((rt = body.match(/^(return chosen .+? to (?:their|your|its) (?:player's )?hand) to (gain \d+ lore|draw (?:a|\d+) cards?)$/i))) {
        const a1 = parseOps(rt[1]), a2 = parseOps(rt[2]);
        if (a1 && a2) return [...a1, { op: 'ifDone', ops: a2 }];
    }
    let rv;
    if ((rv = body.match(/^reveal the top card of your deck\.?\s*if it's (?:an? )?(?:(?!character\b|item\b|action\b|location\b|song\b)([\w' ]+?) )?(?:(character|item|action|location|song) )?card(?: with cost (\d+) or less)?(?: named (.+?))?,? (?:you may )?put it into your hand\.?\s*otherwise,? put it on the bottom of your deck\.?$/i))) {
        return [{ op: 'revealTop', kind: rv[2] ? rv[2].toLowerCase() : null, trait: rv[1] ? rv[1].toLowerCase() : null, maxCost: rv[3] ? +rv[3] : null, named: rv[4] || null }];
    }
    if (/^(?:you may )?look at the top card of your deck\.?\s*put it on either the top or the bottom of your deck\.?$/i.test(body)) return [{ op: 'scry', n: 1, top: 1 }];
    if (/^(?:you may )?look at the top card of your deck\.?\s*put it on either the top of your deck or into your discard\.?$/i.test(body)) return [{ op: 'scry', n: 1, top: 1, rest: 'discard' }];
    if (/^(?:you may )?look at the top card of chosen player's deck\.?\s*put it on either the top or the bottom of their deck\.?$/i.test(body)) return [{ op: 'scryOpp' }];

    // Partie « si vous avez 2 adversaires ou plus » : sans objet dans une partie à 2 joueurs (le simulateur n'en gère que 2).
    if ((rv = body.match(/^until the start of your next turn, chosen opposing character gains reckless and, if you have 2 or more opponents, can't challenge your characters or locations\.?$/i))) return [{ op: 'grant', target: parseTarget('chosen opposing character'), kw: 'reckless', duration: 'next' }];
    if ((rv = body.match(/^deal (\d+) damage to (chosen .+?)\. if that character has damage, deal (\d+) damage instead\.?$/i)) && parseTarget(rv[2])) return [{ op: 'damage', target: parseTarget(rv[2]), n: +rv[1], nIfDamaged: +rv[3] }];
    if ((rv = body.match(/^return (chosen character of yours) to your hand\.? if you returned a (\w+) character this way, draw (\d+) cards?\.?$/i)) && parseTarget(rv[1])) return [{ op: 'bounce', target: parseTarget(rv[1]) }, { op: 'drawIfLastTrait', trait: rv[2].toLowerCase(), n: +rv[3] }];
    if ((rv = body.match(/^⟳ (chosen ready character of yours) to draw cards equal to that character's ◊\.?$/i)) && parseTarget(rv[1])) return [{ op: 'exert', target: parseTarget(rv[1]), needReady: true }, { op: 'drawLastLore' }];
    if ((rv = body.match(/^put (chosen opposing character) into their player's inkwell facedown\.? that player puts the top card of their deck into their inkwell facedown\.?$/i)) && parseTarget(rv[1])) return [{ op: 'inkTarget', target: parseTarget(rv[1]) }, { op: 'rampLastOwner' }];
    if ((rv = body.match(/^remove up to (\d+) damage from (chosen character)\.? if there's a card under that character, they gain resist \+(\d+) until the start of your next turn\.?$/i)) && parseTarget(rv[2])) return [{ op: 'heal', n: +rv[1], target: parseTarget(rv[2]) }, { op: 'buffLastIfUnder', resist: +rv[3], duration: 'next' }];
    if ((rv = body.match(/^return a character card from your discard to your hand\.? if that character is named (\w+), you may play (?:him|her|them) for free\.?$/i))) return [{ op: 'recur', kind: 'character' }, { op: 'playRecurredIfNamed', named: rv[1] }];
    if ((rv = body.match(/^banish (chosen character of yours) to draw (\d+) cards?\.? if that character had a card under them, draw (\d+) cards? instead\.?$/i)) && parseTarget(rv[1])) return [{ op: 'banish', target: parseTarget(rv[1]) }, { op: 'drawBanishedUnder', n: +rv[2], nUnder: +rv[3] }];
    if ((rv = body.match(/^look at the top (two|three|\d+) cards of your deck\.?\s*put one into your hand and the other into your inkwell facedown and exerted\.?\s*(.*)$/i))) {
        const rest = rv[2] ? parseOps(rv[2]) : [];
        if (rest) return [{ op: 'dig', n: num(rv[1].toLowerCase()), take: [{ kind: null, trait: null, max: 1, maxCost: null, named: null, grp: null }], rest: 'inkwell' }, ...rest];
    }
    if ((rv = body.match(/^draw a card\.? if you have a ([\w ]+?) character and a ([\w ]+?) character in play, you may play a ([\w ]+?) character for free\.?$/i))) return [{ op: 'draw', n: 1 }, { op: 'ifElse', cond: { hasTraits: [rv[1].toLowerCase(), rv[2].toLowerCase()] }, ops: [{ op: 'playFree', kind: 'character', maxCost: 99, from: 'hand', trait: rv[3].toLowerCase() }], else: [] }];
    if (/^chosen opponent reveals their hand and discards each non-character card revealed this way\.?$/i.test(body)) return [{ op: 'oppDiscardNonChar' }];
    if ((rv = body.match(/^put all cards from under (chosen [\w, ]+?) on the bottom of their player's deck in a random order\.?(?: draw a card\.?)?$/i)) && parseTarget(rv[1])) return [{ op: 'clearUnder', target: parseTarget(rv[1]) }, ...(/draw a card/i.test(body) ? [{ op: 'draw', n: 1 }] : [])];
    if (/^put any number of cards from under your characters and locations into your inkwell facedown and exerted\.?$/i.test(body)) return [{ op: 'underToInk' }];
    if (/^each player reveals the top card of their deck\.? draw a card for each different ink type of cards revealed this way\.?$/i.test(body)) return [{ op: 'colorsOfWind' }];
    if (/^(?:sing together \d+ )?choose 2 characters of yours\.? if one of them is cost 3 or less, return both to your hand\.?$/i.test(body)) return [{ op: 'pocoLoco' }];
    if (/^choose a character\.? banish all other characters with the same name as that character\.?$/i.test(body)) return [{ op: 'oneAndOnly' }];
    if (/^each player chooses 2 of their characters and puts them into their inkwell facedown and exerted\.?$/i.test(body)) return [{ op: 'eachInkTwo' }];
    if ((rv = body.match(/^(?:you may )?choose and discard an? (\w+) character card or an? (location|item|action) card from your hand\.? if you do, deal (\d+) damage to chosen character\.?$/i))) return [{ op: 'discardMatch', trait: rv[1], kind: rv[2].toLowerCase() }, { op: 'ifDone', ops: [{ op: 'damage', n: +rv[3], target: parseTarget('chosen character') }] }];
    if ((rv = body.match(/^give (chosen .+?) the (\w+) classification( until the start of your next turn| this turn)?\.?$/i)) && parseTarget(rv[1])) return [{ op: 'grant', target: parseTarget(rv[1]), trait: rv[2].toLowerCase(), duration: /next/i.test(rv[3] || '') ? 'next' : 'turn' }];
    if ((rv = body.match(/^each opponent loses (\d+) lore\.? draw a card for each 1 lore lost this way\.?$/i))) return [{ op: 'oppLoseLore', n: +rv[1] }, { op: 'drawLoreLost' }];
    if (/^if chosen opponent has more cards in their hand than you, draw cards until you have the same number\.?\s*(?:\.\.\.and beyond!)?$/i.test(body)) return [{ op: 'drawUntilOpp' }];
    if (/^(?:you may )?put any number of cards from your hand on the bottom of your deck in any order\.? if you do, draw that number of cards plus 1\.?$/i.test(body)) return [{ op: 'handBottomDraw' }];
    if (/^put 3 cards from your discard on the bottom of your deck in any order or banish (?:her|him|this character)\.?$/i.test(body)) return [{ op: 'discardBottomOrBanish', n: 3 }];
    if ((rv = body.match(/^play a character with cost (\d+) or less for free\.? they gain rush\.? at the end of your turn, banish them\.?$/i))) return [{ op: 'playFree', kind: 'character', maxCost: +rv[1], from: 'hand', thenBottom: false, rush: true, banishEnd: true }];
    if ((rv = body.match(/^move up to (\d+) damage from chosen character of yours to this character\.? then, if this character has 3 or more damage, move all damage from this character to chosen opposing character\.?$/i))) return [{ op: 'moveDamageSelf', n: +rv[1] }, { op: 'moveDamageToOpp', n: 99, min: 3 }];
    if (/^(?:you may )?choose an opposing character and move 1 damage from each other character to them\.?$/i.test(body)) return [{ op: 'moveEachDamageToOpp' }];
    if (/^characters can't challenge until the start of your next turn\.?$/i.test(body)) return [{ op: 'banChallenges' }];
    if (/^(?:you may )?ready a character here\.? if you do, they can't quest for the rest of this turn\.?$/i.test(body)) return [{ op: 'readyHere' }];
    if (/^they adjust hand to 2$/i.test(body)) return [{ op: 'handTo', n: 2 }];
    if ((rv = body.match(/^(?:you may )?choose and discard an? (\w+) or (\w+) character card to (.+)$/i)) && parseOps(rv[3])) return [{ op: 'discardThen', kind: 'character', anyTraits: [rv[1].toLowerCase(), rv[2].toLowerCase()], ops: parseOps(rv[3]) }];
    if (/^(?:you may )?choose another character and reveal a character card in your hand\.? if they have the same name, draw a card\.?$/i.test(body)) return [{ op: 'drawIfNameMatch' }];
    if (/^shift a character from your discard for free\.?$/i.test(body)) return [{ op: 'shiftFromDiscard' }];
    if ((rv = body.match(/^play a character with cost up to (\d+) more than the banished character for free\.?$/i))) return [{ op: 'playFree', kind: 'character', maxCost: 99, maxCostSac: +rv[1], from: 'hand', thenBottom: false }];
    if ((rv = body.match(/^(look at the top \d+ cards of your deck\.? you may reveal )a character, item, or location card( with cost \d+ or less)( and play it for free\.? put the rest on the bottom of your deck in any order)\.? put this card into your inkwell facedown and exerted\.?$/i))) {
        const co = rv[2], dig = parseDig(`${rv[1]}a character card${co} or a item card${co} or a location card${co}${rv[3]}`);
        if (dig) return [dig, { op: 'inkSelf' }];
    }
    if (/^(?:you may )?draw 2 cards, then choose and discard a card\.? if you discarded a location card this way, you may play it from your discard for free\.?$/i.test(body)) return [{ op: 'lootLoc' }];
    if (/^reveal the top card of your deck\.? if it's a character card with cost 3 or less or named pocahontas, you may put it into your hand\.? otherwise, put it on the bottom of your deck\.?$/i.test(body)) return [{ op: 'revealBoth', mode: 'compass' }];
    if (/^chosen opponent chooses 3 of their characters and returns one of those cards to their hand, puts one on the bottom of their deck, and puts one on the top of their deck\.?$/i.test(body)) return [{ op: 'familyScattered' }];
    if (/^(?:you may )?draw cards equal to the ¤ of chosen ally character of yours\.? if you do, choose and discard 2 cards and banish that character\.?$/i.test(body)) return [{ op: 'scarSac' }];
    if (/^name a card, then reveal the top card of your deck\.? if it's the named card, put that card into your hand and gain 3 lore\.? otherwise, put it on the top of your deck\.?$/i.test(body)) return [{ op: 'nameReveal', lore: 3 }];
    if (/^for the rest of this turn, you may play characters from your discard\.? if you do, they enter play exerted and you can't play characters with the same name as characters you played this way this turn\.?$/i.test(body)) return [{ op: 'discPlayTurn' }];
    if (/^(?:you may )?choose an opposing character\.? if you do, draw 2 cards unless that character's player puts that card on the bottom of their deck\.?$/i.test(body)) return [{ op: 'hadesDeal' }];
    if (/^chosen opponent chooses yes! or no!:\s*•\s*yes!\s*you gain 3 lore\.?\s*•\s*no!\s*they choose a character of theirs and put that card on the bottom of their deck\.?$/i.test(body)) return [{ op: 'snowmanChoice' }];
    if (/^each player draws 3 cards, then discards 3 cards at random\.? choose an opposing character and deal 2 damage to them for each action card discarded this way\.?$/i.test(body)) return [{ op: 'horsemanDraw' }];
    if (/^(?:you may )?shuffle chosen opposing character into their player's deck\.? if you do, that player may play a character from their discard for free\.?$/i.test(body)) return [{ op: 'chernabog' }];
    if (/^play a location from your hand or discard for free\.? if a character sang this song, you may move them to that location for free\.?$/i.test(body)) return [{ op: 'peopleComeHere' }];
    if (/^move up to 2 of your characters to the same location for free\.? that location gains resist \+2 until the start of your next turn\.?$/i.test(body)) return [{ op: 'moveTwoToLoc' }];
    if (/^ready chosen character\.? if you do, they can't quest for the rest of this turn\.?$/i.test(body)) return [{ op: 'readyChosenNoQuest' }];
    if (/^chosen opponent chooses one:\s*•\s*they reveal their hand and discard a card of your choice\.\s*they get 2 ink drops\.(?: \(each ink drop may be removed to pay 1 ⬡\.\))?\s*•\s*you draw a card and get 2 ink drops\.?$/i.test(body)) return [{ op: 'thisIsBusiness' }];
    if (/^(?:you may )?gain lore equal to the ◊ of a character card in your discard\.? if you do, put that card on the bottom of your deck\.?$/i.test(body)) return [{ op: 'questRecycle' }];
    if (/^(?:you may )?look at the cards in your inkwell and then you may return one to your hand\.? if you do either, exert all cards in your inkwell\.?$/i.test(body)) return [{ op: 'minnieInk' }];
    if (/^you pay 1 ⬡? ?less for the next card you play with that name this turn\.?$/i.test(body)) return [{ op: 'discountPair', n: 1 }];
    if (/^(?:you may )?return all cards under it to your hand\.?$/i.test(body)) return [{ op: 'returnUnder' }];
    if (/^until the start of your next turn, the next time they would be dealt damage they take no damage instead\.?$/i.test(body)) return [{ op: 'shieldOnceSubj' }];
    if (/^(?:you may )?banish chosen opposing character\.? if you do, their player may reveal the top card of their deck\.? if that card is a character or item card, they may play it for free\.? otherwise, they put it on the bottom of their deck\.?$/i.test(body)) return [{ op: 'fairyGodmother' }];
    if (/^(?:you may )?put the top card of your deck into your discard\.? if its card type is:\s*•\s*character, this character gets \+2 ¤ this turn\.?\s*•\s*action or item, this character gets \+2 ◊ this turn\.?\s*•\s*location, banish chosen character\.?$/i.test(body)) return [{ op: 'jackJack' }];
    if (/^put a character card from your discard under this item faceup\.?$/i.test(body)) return [{ op: 'putDiscardUnder' }];
    if (/^this turn, you may play characters from under this item\.?$/i.test(body)) return [{ op: 'playUnderTurn' }];
    if (/^look at the top card of your deck\.? you may put it on either the top or the bottom of your deck\.?$/i.test(body)) return [{ op: 'tuiLook' }];
    if (/^(?:you may )?play a location from your hand or discard with cost (\d+) or less for free\.?$/i.test(body)) return [{ op: 'playLocFree', maxCost: +body.match(/cost (\d+)/i)[1] }];
    if ((rv = body.match(/^(?:you may )?deal (\d+) damage to this character\.? if you do, draw a card\.?$/i))) return [{ op: 'damageSelf', n: +rv[1] }, { op: 'ifDone', ops: [{ op: 'draw', n: 1 }] }];
    if (/^they choose and discard a card\.?$/i.test(body)) return [{ op: 'chooserDiscard' }];
    if (/^deal damage equal to this character's ¤ to another chosen character\.?$/i.test(body)) return [{ op: 'chDmgSplash', mode: 'strength', count: 1 }];
    if ((rv = body.match(/^deal the same amount of damage to up to (\d+) other chosen characters\.?$/i))) return [{ op: 'chDmgSplash', mode: 'same', count: +rv[1] }];
    if (/^choose a character\.?$/i.test(body)) return [{ op: 'chooseBound', kind: 'anyChar' }];
    if (/^choose and discard a card or banish this item\.?$/i.test(body)) return [{ op: 'discardOrBanishSelf' }];
    if ((rv = body.match(/^look at the top (\d+) cards of your deck\.? reveal up to (\d+) character cards with singer and put them into your hand\.? put the rest on the bottom of your deck in any order\.?$/i))) return [{ op: 'dig', n: +rv[1], take: [{ kind: 'character', singer: true, max: +rv[2] }], rest: 'bottom' }];
    if ((rv = body.match(/^look at the top card of your deck\.? if it's a character card named (\w+), you may reveal it and put it into your hand to gain (\d+) lore\.? otherwise, put it on either the top or the bottom of your deck\.?$/i))) return [{ op: 'revealBoth', mode: 'namedToHand', named: rv[1], lore: +rv[2] }];
    if (/^draw cards equal to that location's ◊\.?$/i.test(body)) return [{ op: 'drawAtLocLore' }];
    if (/^(?:you may )?move one of your other characters to that location for free\.? if you do, draw a card\.?$/i.test(body)) return [{ op: 'moveOtherToSelfLoc' }, { op: 'ifDone', ops: [{ op: 'draw', n: 1 }] }];
    if (/^(?:you may )?move this character and up to 1 of your other characters to that location for free\.?$/i.test(body)) return [{ op: 'moveToPlayedLoc', others: 1 }];
    if (/^(?:you may )?move chosen character from here to another location for free\.? if you do, gain 1 lore\.?$/i.test(body)) return [{ op: 'moveFromHere' }, { op: 'ifDone', ops: [{ op: 'lore', n: 1 }] }];
    if (/^(?:you may )?put all cards from under this location into your hand\.? if you do, banish this location\.?$/i.test(body)) return [{ op: 'underToHandBanishSelf' }];
    if (/^(?:you may )?put that card into your inkwell facedown and exerted\.?$/i.test(body)) return [{ op: 'inkSubj' }];
    if (/^put this character facedown under one of your characters or locations with boost\.?$/i.test(body)) return [{ op: 'selfUnderBoost' }];
    if (/^reveal a number of cards from the top of your deck equal to the number of cards under (?:him|her|it|this character)\.? put all revealed character cards into your hand\.? put the rest on the bottom of your deck in any order\.?$/i.test(body)) return [{ op: 'dig', n: 0, nFromUnder: true, take: [{ kind: 'character', max: 99 }], rest: 'bottom' }];
    if (/^(?:you may )?draw a card for each card that was under them\.?$/i.test(body)) return [{ op: 'drawSubjUnder' }];
    if (/^(?:you may )?put all cards that were under (?:him|her|it|this character) under another chosen character or location of yours facedown\.?$/i.test(body)) return [{ op: 'underTransfer' }];
    if (/^(?:you may )?put a card from the top of your deck facedown under each of your other characters\.? if you do, those characters gain ward until the start of your next turn\.?$/i.test(body)) return [{ op: 'underEachWard' }];
    if (/^look at a number of cards from the top of your deck equal to the number of cards under (?:him|her|it|this character)\.? put one into your hand and put the rest on the bottom of your deck in any order\.?$/i.test(body)) return [{ op: 'dig', n: 0, nFromUnder: true, take: [{ kind: null, max: 1 }], rest: 'bottom', must: true }];
    if (/^(?:you may )?reveal the top card of your deck\.? if it's a character card, you may play that character for free and they enter play exerted\.? otherwise, put it on the bottom of your deck\.?$/i.test(body)) return [{ op: 'revealBoth', mode: 'topCharExerted' }];
    if ((rv = body.match(/^put the top (\d+) cards of your deck into your discard\.? you may deal (\d+) damage to chosen character for each item card put into your discard this way\.?$/i))) return [{ op: 'millDamageItems', n: +rv[1], dmg: +rv[2] }];
    if ((rv = body.match(/^move up to (\d+) damage from this character to chosen opposing character\.?$/i))) return [{ op: 'moveDamageToOpp', n: +rv[1] }];
    if ((rv = body.match(/^give this character \+(\d+) ◊ and (evasive|ward|bodyguard|rush|reckless) until the start of your next turn\.?$/i))) return [{ op: 'buffSelf', lore: +rv[1], kw: { [rv[2].toLowerCase()]: true }, duration: 'next' }];
    if ((rv = body.match(/^(chosen character) gains resist \+(\d+) until the start of your next turn\.? if an? (\w+) character is chosen, (?:they|he|she) may also challenge ready characters this turn\.?$/i)) && parseTarget(rv[1])) return [{ op: 'buff', target: parseTarget(rv[1]), resist: +rv[2], duration: 'next' }, { op: 'ccrLastIfTrait', trait: rv[3].toLowerCase() }];
    if (/^each opponent may choose and discard a card\.? for each opponent who doesn't, get 1 ink drop\.?$/i.test(body)) return [{ op: 'oppDiscardOrDrop' }];
    if ((rv = body.match(/^(?:you may )?banish any number of chosen opposing characters with total ¤ (\d+) or less\.?$/i))) return [{ op: 'banishTotal', max: +rv[1] }];
    if ((rv = body.match(/^if (\d+) or more cards were put into your discard this turn, (?:you may )?banish any number of chosen opposing characters with total ¤ (\d+) or less\.?$/i))) return [{ op: 'if', cond: { discardedAtLeast: +rv[1] }, ops: [{ op: 'banishTotal', max: +rv[2] }] }];
    if (/^(?:you may )?put a location card from chosen player's discard on the bottom of their deck to gain 1 lore\.?$/i.test(body)) return [{ op: 'locBottomLore' }];
    if ((rv = body.match(/^if you have an? (\w+) character in play, return an? (item|character|action) card from your discard to your hand\.? otherwise, put it on the top of your deck\.?$/i))) { const base = { op: 'recur', kind: rv[2].toLowerCase(), minStat: null, trait: null, named: null, maxCost: null }; return [{ op: 'if', cond: parseCond(`you have a ${rv[1]} character in play`) || { trait: rv[1].toLowerCase() }, ops: [base], elseOps: [{ ...base, toDeckTop: true }] }]; }
    if (/^(?:you may )?put a card from your hand into your inkwell facedown to draw a card\.?$/i.test(body)) return [{ op: 'handToInkDraw' }];
    if ((rv = body.match(/^return a (\w+) character card from your discard to your hand\.? then, you may play or shift a \1 character with cost (\d+) or less for free\.?$/i))) return [{ op: 'recur', kind: 'character', minStat: null, trait: rv[1].toLowerCase(), named: null, maxCost: null }, { op: 'playFree', kind: 'character', maxCost: +rv[2], from: 'hand', trait: rv[1].toLowerCase(), thenBottom: false }];   // « shift » non modélisé : jeu direct seulement
    if ((rv = body.match(/^exert (chosen opposing ready character)\.? then, you may play a song with cost equal to or less than the exerted character's cost for free\.?$/i)) && parseTarget(rv[1])) return [{ op: 'exert', target: parseTarget(rv[1]) }, { op: 'playFree', kind: 'song', maxCost: 99, maxCostFromLast: true, from: 'hand', thenBottom: false }];
    if ((rv = body.match(/^each player may put up to (\d+) cards from their discard into their inkwell facedown and exerted\.?$/i))) return [{ op: 'discardToInk', n: +rv[1] }];
    if ((rv = body.match(/^(?:you may )?banish (chosen item)\.? if you do, its player puts the top card of their deck into their inkwell facedown and exerted\.?$/i)) && parseTarget(rv[1])) return [{ op: 'banish', target: parseTarget(rv[1]) }, { op: 'rampOwnerOfLast' }];
    if (/^each opponent can't ready more than 1 of their characters at the start of their next turn\.?$/i.test(body)) return [{ op: 'oppReadyLimit' }];
    if ((rv = body.match(/^(?:you may )?search your deck for an? (?:(?!(?:character|item|action|location|song|card)\b)(\w+) (?=(?:character |item |action |location |song )?card,))?(character |item |action |location |song )?card, reveal (?:that card to all players|it),? and put (?:it|that card) (?:into|in) your hand\.?(?: (?:then, )?(?:if you do, )?shuffle your deck\.?)?$/i))) return [{ op: 'tutor', trait: rv[1] ? rv[1].toLowerCase() : null, kind: rv[2] ? rv[2].trim().toLowerCase() : null }];
    if (/^move a character of yours to a location for free\.? then, draw cards equal to that location's ◊\.?$/i.test(body)) return [{ op: 'moveOwnToLoc', draw: true }];
    if (/^put this card from your discard on the bottom of your deck\.?$/i.test(body)) return [{ op: 'revealBoth', mode: 'selfToBottom' }];
    if (/^(?:you may )?look at the top card of your deck\.? put that card on either the top or the bottom of your deck\.?$/i.test(body)) return [{ op: 'noop' }];   // choix top/bottom : la carte reste dessus (approximation)
    if (/^(?:you may )?draw a card from the bottom of your deck\.?$/i.test(body)) return [{ op: 'revealBoth', mode: 'drawBottom' }];
    if (/^(?:you may )?return chosen character of yours with cost 1 to your hand\.? if you do, you may play a character with cost 1 for free\.?$/i.test(body)) return [{ op: 'bounce', target: parseTarget('chosen character of yours with cost 1 or less') }, { op: 'ifDone', ops: [{ op: 'playFree', kind: 'character', maxCost: 1, from: 'hand', thenBottom: false }] }];
    if (/^(?:you may )?look at the top 3 cards of your deck\.? put one into your inkwell facedown and exerted, one on the top of your deck, and one on the bottom of your deck\.?$/i.test(body)) return [{ op: 'revealBoth', mode: 'top3ink' }];
    if (/^(?:you may )?look at the top 2 cards of your deck\.? put one on either the top or the bottom of your deck and the other into your inkwell facedown and exerted\.?$/i.test(body)) return [{ op: 'revealBoth', mode: 'top2ink' }];
    if (/^reveal the top card of your deck\.?[\s/]*you may play it as if it were in your hand\.? otherwise, put it in your discard\.?$/i.test(body)) return [{ op: 'revealBoth', mode: 'selfPlayTop' }];
    if (/^(?:you may )?reveal the top card of your deck\.? if you do, you may play it\.? otherwise, put it into your discard\.?$/i.test(body)) return [{ op: 'revealBoth', mode: 'selfPlayTop' }];
    if (/^each player reveals the top card of their deck\.? if it's a character card, they may put it into their hand\.? otherwise, put it on the bottom of their deck\.?$/i.test(body)) return [{ op: 'revealBoth', mode: 'charToHand' }];
    if (/^each player reveals the top card of their deck\.? put the card with the highest cost revealed this way, or each card tied for highest cost, into its player's hand\.? put the rest on the bottom of their players' decks\.?$/i.test(body)) return [{ op: 'revealBoth', mode: 'highest' }];
    if (/^each player shuffles their deck and then reveals the top card\.? each player who reveals a character card may play that character for free\.? otherwise, put the revealed cards on the bottom of their player's deck\.?$/i.test(body)) return [{ op: 'revealBoth', mode: 'playChar' }];
    if (/^shuffle your deck, then reveal the top card\.? if it's an action card, you may play it for free\.? otherwise, put it on the bottom of your deck, then each opponent loses 1 lore and you gain 1 lore\.?$/i.test(body)) return [{ op: 'revealBoth', mode: 'prophetic' }];
    if (/^deal 1 damage to each opposing character and location\.? then, deal 2 damage to each opposing character with evasive and each opposing location with evasive\.?$/i.test(body)) return [{ op: 'damageAll', n: 1, locs: true }, { op: 'damageAll', n: 2, locs: true, onlyKw: 'evasive' }];
    if ((rv = body.match(/^the player or players with the most cards in their hands choose and discard (\d+) cards\.?\s*(.*)$/i))) { const rest = rv[2] ? parseOps(rv[2]) : []; if (rest) return [{ op: 'mostDiscard', n: +rv[1] }, ...rest]; }
    if ((rv = body.match(/^put (chosen character with ([A-Z]\w+) or item) into their player's inkwell facedown and exerted\.?$/i))) return [{ op: 'inkTarget', target: { side: 'any', kind: 'any', kinds: ['character', 'item'], hasKw: rv[2].toLowerCase(), orItem: true } }];
    if (/^for each opposing player, you may choose a character of theirs\.? they can't ready at the start of their next turn\.?$/i.test(body)) return [{ op: 'restrict', what: 'ready', duration: 'next', target: parseTarget('chosen opposing character') }];
    if ((rv = body.match(/^remove up to (\d+) damage from (chosen character)\.? if a character named (.+?) is chosen, remove up to (\d+) damage instead\.?$/i)) && parseTarget(rv[2])) return [{ op: 'heal', n: +rv[1], target: parseTarget(rv[2]), nIfNamed: { name: rv[3], n: +rv[4] } }];
    if ((rv = body.match(/^(chosen character) gets -(\d+) ¤ this turn\.? if you have a character named (.+?) in play, chosen character gets -(\d+) ¤ this turn instead\.?$/i)) && parseTarget(rv[1])) return [{ op: 'buff', target: parseTarget(rv[1]), strength: -rv[2], strengthIfNamed: { name: rv[3], strength: -rv[4] }, duration: 'turn' }];
    if ((rv = body.match(/^play a location with cost (\d+) or less from your discard for free\.?(?: then, if you have a location named (.+?) in play, draw a card\.?)?$/i))) return [{ op: 'playFree', kind: 'location', maxCost: +rv[1], from: 'discard' }, ...(rv[2] ? [{ op: 'ifElse', cond: { named: rv[2] }, ops: [{ op: 'draw', n: 1 }], else: [] }] : [])];
    if ((rv = body.match(/^give (chosen character) adventurous until the start of your next turn\.?$/i)) && parseTarget(rv[1])) return [{ op: 'restrict', target: parseTarget(rv[1]), what: 'challenge', duration: 'next' }];   // « doit quêter si possible » non modélisé
    if ((rv = body.match(/^return (chosen [\w ]+? character of yours) to your hand to draw a card\.?$/i)) && parseTarget(rv[1])) return [{ op: 'bounce', target: parseTarget(rv[1]) }, { op: 'ifDone', ops: [{ op: 'draw', n: 1 }] }];
    if (/^each opponent chooses and discards a card for each card that was under (?:him|her|them|it)\.?$/i.test(body)) return [{ op: 'oppDiscardPerUnder' }];
    if (/^return a character card with singer from your discard to your hand\.?$/i.test(body)) return [{ op: 'recur', kind: 'character', minStat: null, trait: null, named: null, maxCost: null, singerOnly: true }];
    if ((rv = body.match(/^return a song card you played this turn with cost (\d+) or less from your discard to your hand\.?$/i))) return [{ op: 'recur', kind: 'song', maxCost: +rv[1], playedThis: true }];
    if ((rv = body.match(/^choose a (character|location) of yours\.?$/i))) return [{ op: 'chooseBound', kind: rv[1].toLowerCase() }];
    if ((rv = body.match(/^if a character sang this song, your characters gain (ward|evasive|bodyguard) until the start of your next turn\.?$/i))) return [{ op: 'ifSang', ops: [{ op: 'buffAll', other: false, duration: 'next', kw: { [rv[1].toLowerCase()]: true } }] }];
    if ((rv = body.match(/^(?:you may )?ready them\.? if you do, they can't quest or challenge for the rest of this turn\.?$/i))) return [{ op: 'readySubj', cant: { quest: true, challenge: true } }];
    if ((rv = body.match(/^if 2 or more characters sang this song, ready them\.? they can't quest for the rest of this turn\.?$/i))) return [{ op: 'readySingers', min: 2 }];
    if ((rv = body.match(/^look at the top (two|three|four|five|\d+) cards of your deck\.?\s*put (?:one|1) on the top of your deck and the (?:other|rest) on the bottom(?: of your deck)?(?: in any order)?\.?$/i))) return [{ op: 'scry', n: num(rv[1].toLowerCase()), top: 1 }];
    if ((rv = body.match(/^look at the top (two|three|four|five|\d+) cards of your deck and put them back in any order\.?$/i))) return [{ op: 'scry', n: num(rv[1].toLowerCase()), top: num(rv[1].toLowerCase()) }];
    if ((rv = body.match(/^draw cards equal to the damage on (chosen .+?), then banish (?:them|him|her|it)\.?$/i)) && parseTarget(rv[1])) return [{ op: 'byDamage', kind: 'drawBanish', target: parseTarget(rv[1]) }];
    if ((rv = body.match(/^banish (chosen item or location|chosen item|chosen location) and all other items or locations with the same name\.?$/i)) && parseTarget(rv[1])) return [{ op: 'banish', target: parseTarget(rv[1]) }, { op: 'banishSame' }];
    if ((rv = body.match(/^draw a card\. then,? choose and discard a card unless you have a character named (.+?) in play\.?$/i))) return [{ op: 'draw', n: 1 }, { op: 'ifElse', cond: { named: rv[1] }, ops: [], else: [{ op: 'discardOwn', n: 1 }] }];
    body = body.replace(/[“"][^”"]*[”"]/g, q => q.replace(/,/g, '\u0003').replace(/ and /g, '\u0001and ').replace(/\. /g, '\u0002 '));   // le texte entre guillemets ne se découpe pas
    const parts = body.split(/\.\s*|;\s*|,\s*then\s+|(?<!\bif you do)(?<!challenges? another character this turn),\s*(?:and\s+)?(?=gain \d|draw (?:a|\d)|deal \d)|\s+and\s+(?=draw\b|gain\b|get \d|get an? ink|deal\b|give\b|you gain\b|each opponent\b)/i).map(p => p.trim().replace(/\u0001/g, ' ').replace(/\u0002/g, '.').replace(/\u0003/g, ',').replace(/^(?:she|he) (gets? [+-]\d+ [¤◊]|gains? (?:Challenger|Resist) \+\d+)/i, 'this character $1')).filter(Boolean);
    if (parts.length === 0) return null;
    for (const part of parts) {
        let m;
        let p = part.replace(/^you may\s+/i, m => m).replace(/\banother chosen\b/i, 'chosen'); // « may » = choix : on l'exécute si utile
        p = p.replace(/^then,?\s+/i, '').replace(/^you may\s+/i, '');
        const follow = p.match(/^if you do,\s*(.*)$/i);
        if (follow) {
            const inner = parseOps(follow[1].replace(/^you may\s+/i, ''));
            if (!inner) return null;
            ops.push({ op: 'ifDone', ops: inner });
            continue;
        }
        if ((m = p.match(/^(?:for the rest of this turn, )?whenever one of your characters challenges another character(?: this turn)?, (?:you may )?(.+)$/i)) && parseOps(m[1])) { ops.push({ op: 'plFx', trigger: 'allyChallenge', ops: parseOps(m[1]) }); continue; }
        if ((m = p.match(/^for the rest of this turn, whenever one of your characters quests, (?:you may )?(.+)$/i)) && parseOps(m[1])) { ops.push({ op: 'plFx', trigger: 'allyQuest', ops: parseOps(m[1]) }); continue; }
        if ((m = p.match(/^your (\w+) characters gain [“"]whenever this character challenges another character, (.+?)[”"] this turn$/i)) && parseOps(m[2])) { ops.push({ op: 'grantFxAll', trait: m[1].toLowerCase(), trigger: 'challenge', ops: parseOps(m[2]) }); continue; }
        if ((m = p.match(/^(chosen character) gets (\+\d+) ¤ and gains [“"]whenever this character challenges another character, (.+?)[”"] this turn$/i)) && parseOps(m[3])) { const pre = parseOps(`${m[1]} gets ${m[2]} ¤ this turn`); if (pre) { ops.push(...pre, { op: 'tmpFx', trigger: 'challenge', once: false, ops: parseOps(m[3]) }); continue; } }
        if ((m = p.match(/^(whenever|the next time) (?:they|he|she) challenges? another character this turn, (?:you may )?(.+)$/i)) && ops.length && parseOps(m[2])) { ops.push({ op: 'tmpFx', trigger: 'challenge', once: /next time/i.test(m[1]), ops: parseOps(m[2]) }); continue; }
        if (/\byou may\b/i.test(p) || /\bif\b|\bfor each\b|\bunless\b|\bchoose\b/i.test(p) && !/chosen|^choose and discard|^draw a card for each card under|damage removed(?: this way)?|lost this way|unless their player pays|sang this song|^choose a (?:character|location) of yours$/i.test(p)) return null;
        if ((m = p.match(/^(?:you may )?draw (a|an|one|two|three|\d+) cards?,? then choose and discard (?:a|one|\d+) cards?$/i))) ops.push({ op: 'loot', n: num(m[1].toLowerCase()) });
        else if ((m = p.match(/^draw (a|an|one|two|three|\d+) cards?$/i))) ops.push({ op: 'draw', n: num(m[1].toLowerCase()) });
        else if ((m = p.match(/^(?:you )?gain (\d+) lore$/i))) ops.push({ op: 'lore', n: +m[1] });
        else if ((m = p.match(/^your (other )?(?:(?!characters\b)(\w+) )?characters(?: with (rush|evasive|bodyguard|ward|reckless|support|vanish|alert|singer))? (?:gets?|gains?) (.+?)( this turn| until the start of your next turn)$/i)) && (() => {
            const op = { op: 'buffAll', other: !!m[1], duration: /next/.test(m[5]) ? 'next' : 'turn' };
            if (m[2]) op.trait = m[2].toLowerCase();
            if (m[3]) op.withKw = m[3].toLowerCase();
            let ok = true;
            for (let piece of m[4].split(/\s+and\s+/i)) {
                let k; piece = piece.replace(/^(?:gets?|gains?)\s+/i, '');
                if ((k = piece.match(/^([+-]\d+) ¤$/))) op.strength = (op.strength || 0) + +k[1];
                else if ((k = piece.match(/^([+-]\d+) ◊$/))) op.lore = (op.lore || 0) + +k[1];
                else if ((k = piece.match(/^Resist \+(\d+)$/i))) op.resist = +k[1];
                else if ((k = piece.match(/^Challenger \+(\d+)$/i))) op.challenger = +k[1];
                else if (/^can challenge ready characters$/i.test(piece)) op.ccr = true;
                else if ((k = piece.match(/^(rush|evasive|bodyguard|ward|reckless|support|vanish|alert)$/i))) (op.kw || (op.kw = {}))[k[1].toLowerCase()] = true;
                else ok = false;
            }
            if (ok) ops.push(op);
            return ok;
        })()) { /* ok */ }
        else if ((m = p.match(/^(?:each|all) opposing (damaged )?characters? (?:gets?|gains?) (.+?)( this turn| until the start of your next turn)$/i)) && (() => {
            const op = { op: 'buffAll', side: 'opp', damaged: !!m[1], duration: /next/.test(m[3]) ? 'next' : 'turn' };
            let ok = true;
            for (let piece of m[2].split(/\s+and\s+/i)) {
                let k; piece = piece.replace(/^(?:gets?|gains?)\s+/i, '');
                if ((k = piece.match(/^([+-]\d+) ¤$/))) op.strength = (op.strength || 0) + +k[1];
                else if ((k = piece.match(/^([+-]\d+) ◊$/))) op.lore = (op.lore || 0) + +k[1];
                else if ((k = piece.match(/^(rush|evasive|bodyguard|ward|reckless|support|vanish|alert)$/i))) (op.kw || (op.kw = {}))[k[1].toLowerCase()] = true;
                else ok = false;
            }
            if (ok) ops.push(op);
            return ok;
        })()) { /* ok */ }
        else if ((m = p.match(/^put all opposing characters with (\d+) ¤ or less on the bottom of their players' decks(?: in any order)?$/i))) ops.push({ op: 'bottomAll', maxStr: +m[1] });
        else if ((m = p.match(/^put all characters with cost (\d+) or less into their players' inkwells facedown and exerted$/i))) ops.push({ op: 'inkAll', maxCost: +m[1] });
        else if ((m = p.match(/^your other (\w+) characters get ([+-]\d+) (¤|◊) this turn$/i))) ops.push({ op: 'buffAll', other: true, trait: m[1].toLowerCase(), [m[3] === '¤' ? 'strength' : 'lore']: +m[2], duration: 'turn' });
        else if ((m = p.match(/^your (other )?characters with (rush|evasive|bodyguard|ward|reckless|support|vanish|alert|singer) get ([+-]\d+) (¤|◊) this turn$/i))) ops.push({ op: 'buffAll', other: !!m[1], withKw: m[2].toLowerCase(), [m[4] === '¤' ? 'strength' : 'lore']: +m[3], duration: 'turn' });
        else if ((m = p.match(/^your (other )?characters gain Resist \+(\d+)( until the start of your next turn| this turn)$/i))) ops.push({ op: 'buffAll', other: !!m[1], resist: +m[2], duration: /next/.test(m[3]) ? 'next' : 'turn' });
        else if (/^put this card into your inkwell facedown and exerted$/i.test(p)) ops.push({ op: 'selfToInk' });
        else if (/^ready all cards in your inkwell$/i.test(p)) ops.push({ op: 'inkReadyAll' });
        else if ((m = p.match(/^opponents can't play (actions|actions or items) until the start of your next turn$/i))) ops.push({ op: 'lockOpp', items: /items/.test(m[1]) });
        else if ((m = p.match(/^(?:each|chosen) opponent loses (\d+) lore$/i))) ops.push({ op: 'oppLoseLore', n: +m[1] });
        else if ((m = p.match(/^(?:each|chosen) opponent (?:chooses and )?discards? (a|one|two|\d+) cards?$/i))) ops.push({ op: 'oppDiscard', n: num(m[1].toLowerCase()) });
        else if ((m = p.match(/^each opponent chooses one of their characters and deals (\d+) damage to them$/i))) ops.push({ op: 'oppDamageOne', n: +m[1] });
        else if (/^chosen opponent may put the top card of their deck into their inkwell facedown and exerted$/i.test(p)) ops.push({ op: 'oppRamp', n: 1 });
        else if ((m = p.match(/^deal (\d+) damage to each opposing character$/i))) ops.push({ op: 'damageAll', n: +m[1] });
        else if (/^return this (?:card|character|item)(?: from your discard)? to your hand$/i.test(p)) ops.push({ op: 'returnSelf' });
        else if ((m = p.match(/^(?:each of )?your characters (?:gets?|gain) ([+-]\d+) (¤|◊) this turn$/i))) ops.push({ op: 'buffAll', [m[2] === '¤' ? 'strength' : 'lore']: +m[1] });
        else if ((m = p.match(/^your characters gain Resist \+(\d+)( until the start of your next turn| this turn)$/i))) ops.push({ op: 'buffAll', resist: +m[1], duration: /next/.test(m[2]) ? 'next' : 'turn' });
        else if ((m = p.match(/^your characters and locations gain Resist \+(\d+)( until the start of your next turn| this turn)$/i))) ops.push({ op: 'buffAll', resist: +m[1], locs: true, duration: /next/.test(m[2]) ? 'next' : 'turn' });
        else if ((m = p.match(/^this character (?:gets|gains) (.+?)( this turn| until the start of your next turn)$/i)) && (() => {
            const sub = [];
            for (const piece of m[1].split(/,? and /i)) {
                let k;
                if ((k = piece.match(/^([+-]\d+) (¤|◊)$/))) sub.push({ op: 'buffSelf', [k[2] === '¤' ? 'strength' : 'lore']: +k[1] });
                else if ((k = piece.match(/^(?:gains? )?(Challenger|Resist) \+(\d+)$/i))) sub.push({ op: 'buffSelf', [k[1].toLowerCase()]: +k[2] });
                else if ((k = piece.match(new RegExp(`^(?:gains? )?(${KEYWORDS.join('|')})$`, 'i')))) sub.push({ op: 'grantSelf', kw: k[1].toLowerCase() });
                else return false;
            }
            const dur = /next/.test(m[2]) ? 'next' : 'turn';
            sub.forEach(o => ops.push({ ...o, duration: dur }));
            return sub.length > 0;
        })()) { /* ajouté */ }
        else if ((m = p.match(/^this character gets ([+-]\d+) (¤|◊) this turn$/i))) ops.push({ op: 'buffSelf', [m[2] === '¤' ? 'strength' : 'lore']: +m[1] });
        else if (/^put a card from your hand into your inkwell facedown(?: and exerted)?$/i.test(p)) ops.push({ op: 'inkFromHand' });
        else if ((m = p.match(/^chosen player draws (a|one|two|three|\d+) cards?$/i))) ops.push({ op: 'draw', n: num(m[1].toLowerCase()) });
        else if ((m = p.match(/^each player draws (a|one|two|three|\d+) cards?(?: and gains (\d+) lore)?$/i))) { ops.push({ op: 'drawAll', n: num(m[1].toLowerCase()) }); if (m[2]) ops.push({ op: 'loreAll', n: +m[2] }); }
        else if ((m = p.match(/^chosen opponent reveals their hand(?: and discards an? (song|location|action|item|non-character) card of (your|their) choice)?$/i))) { if (m[1]) ops.push({ op: 'oppDiscardKind', kind: m[1].toLowerCase(), mine: m[2].toLowerCase() === 'your' }); }
        else if ((m = p.match(/^remove up to (\d+) damage from (?:this character|this location)$/i))) ops.push({ op: 'healSelf', n: +m[1] });
        else if (/^(?:you )?gain 1 lore for each 1 damage removed(?: this way)?$/i.test(p)) ops.push({ op: 'lorePerRemoved' });
        else if (/^draw a card for each 1 damage removed this way$/i.test(p)) ops.push({ op: 'drawPerRemoved' });
        else if ((m = p.match(/^for each 1 damage removed this way, you pay (\d+) (?:⬡ )?less for the next (character|item|action|song|location) you play this turn$/i))) ops.push({ op: 'discountPerRemoved', n: +m[1], kind: m[2].toLowerCase() });
        else if ((m = p.match(/^you pay (\d+) (?:⬡ )?less for the next action or item you play this turn$/i))) ops.push({ op: 'discountNext', n: +m[1], kind: null, kinds: ['action', 'item'] });
        else if (/^the next character you play this turn enters play exerted and gains bodyguard until the start of your next turn$/i.test(p)) ops.push({ op: 'nextCharBodyguard' });
        else if ((m = p.match(/^you pay (\d+) (?:⬡ )?less for the next character you shift this turn$/i))) ops.push({ op: 'discountShift', n: +m[1] });
        else if ((m = p.match(/^you pay (\d+) (?:⬡ )?less for the next (character|item|action|song|location)? ?you play this turn$/i))) ops.push({ op: 'discountNext', n: +m[1], kind: m[2] ? m[2].toLowerCase() : null });
        else if ((m = p.match(/^you pay (\d+) (?:⬡ )?less for the next (?:([A-Z][\w']*(?: or [A-Z][\w']*)*) character|character named (.+?)) you play this turn$/))) ops.push({ op: 'discountNext', n: +m[1], kind: 'character', traits: m[2] ? m[2].toLowerCase().split(' or ') : null, named: m[3] || null });
        else if ((m = p.match(/^choose and discard (a|one|two|\d+) cards?$/i))) ops.push({ op: 'discardOwn', n: num(m[1].toLowerCase()) });
        else if ((m = p.match(/^each player chooses and discards (a|one|two|\d+) cards?$/i))) ops.push({ op: 'discardOwn', n: num(m[1].toLowerCase()) }, { op: 'oppDiscard', n: num(m[1].toLowerCase()) });
        else if ((m = p.match(/^(?:they|he|she|that character) can't (quest|challenge)(?: or (quest|challenge))? for the rest of this turn$/i)) && ops.length && ['readyOthers', 'readySelf'].includes(ops[ops.length - 1].op)) { ops[ops.length - 1].noQuest = true; }
        else if ((m = p.match(/^(?:they|he|she|that character) can't (quest|challenge)(?: or (quest|challenge))? for the rest of this turn$/i))) {
            ops.push({ op: 'restrict', what: m[1].toLowerCase(), duration: 'turn', ref: 'last' });
            if (m[2]) ops.push({ op: 'restrict', what: m[2].toLowerCase(), duration: 'turn', ref: 'last' });
        }
        else if (/^(?:they|them|he|she|that character) can't ready at the start of their next turn$/i.test(p)) ops.push({ op: 'restrict', what: 'ready', duration: 'next', ref: 'last' });
        else if ((m = p.match(/^gain lore equal to (?:her|his|its|this character's) ¤(?:, to a maximum of (\d+) lore)?$/i))) ops.push({ op: 'loreSelfStrength', max: m[1] ? +m[1] : 99 });
        else if ((m = p.match(/^put (\d+) damage counters? on (chosen .+)$/i)) && parseTarget(m[2])) ops.push({ op: 'damage', n: +m[1], target: parseTarget(m[2]) });
        else if ((m = p.match(/^move (?:him|her|it|this character) to (?:a|one of your) (?:(Hyperia City) )?locations? for free$/i))) ops.push({ op: 'moveSelf', ...(m[1] ? { namePrefix: m[1] } : {}) });
        else if ((m = p.match(/^play (?:a|an) (character|item|location|card|action|song)(?: card)?(?: with cost (\d+)(?: or less)?)?(?: from your (hand|discard))? for free(, then put (?:it|that action card) on the bottom of your deck instead of into your discard)?$/i))) ops.push({ op: 'playFree', kind: m[1].toLowerCase(), maxCost: m[2] ? +m[2] : 99, from: m[3] ? m[3].toLowerCase() : 'hand', thenBottom: !!m[4] });
        else if ((m = p.match(/^deal (\d+) damage to each opposing damaged character$/i))) ops.push({ op: 'damageAll', n: +m[1], damagedOnly: true });
        else if (/^discard your hand$/i.test(p)) ops.push({ op: 'discardHand' });
        else if (/^exert all cards in your inkwell$/i.test(p)) ops.push({ op: 'inkExertAll' });
        else if ((m = p.match(/^each player loses (\d+) lore$/i))) { ops.push({ op: 'loseLoreSelf', n: +m[1] }); ops.push({ op: 'oppLoseLore', n: +m[1] }); }
        else if (/^ready (?:this character|him|her|it)$/i.test(p)) ops.push({ op: 'readySelf' });
        else if (/^put this card on the top of your deck$/i.test(p)) ops.push({ op: 'selfTopdeck' });
        else if ((m = p.match(/^put (?:up to )?(a|one|two|three|\d+) (?:\w+ )?cards? from chosen player's discard on the bottom of their deck(?: in any order)?$/i)) || (m = p.match(/^shuffle (a) card from chosen player's discard into their deck$/i))) ops.push({ op: 'oppDiscardBottom', n: num(m[1].toLowerCase()) });
        else if ((m = p.match(/^(?:you )?(?:get|gets) (a|an|one|two|three|\d+) ink drops?$/i))) ops.push({ op: 'drops', n: num(m[1].toLowerCase()) });
        else if ((m = p.match(/^each player gets (a|an|one|two|three|\d+) ink drops?$/i)) || (m = p.match(/^you and (?:another )?chosen player each get (a|an|one|two|three|\d+) ink drops?$/i))) ops.push({ op: 'drops', n: num(m[1].toLowerCase()), both: true });
        else if (/^play those characters from your discard for free$/i.test(p)) ops.push({ op: 'playUnderChars' });
        else if (/^choose and discard a card or banish (?:him|her|it|this character)$/i.test(p)) ops.push({ op: 'discardOrBanishSelf' });
        else if (/^put a card from your discard into your inkwell facedown and exerted$/i.test(p)) ops.push({ op: 'inkFromDiscard' });
        else if (/^put that card (?:from your discard )?into your inkwell facedown and exerted$/i.test(p)) ops.push({ op: 'subjToInk' });
        else if (/^return that card to your hand$/i.test(p)) ops.push({ op: 'subjToHand' });
        else if ((m = p.match(/^put (a|an|one|two|three|\d+) (?:([A-Z]\w*(?: [A-Z]\w+)*) )?(character|item|action|song|location)?\s?cards? from your discard on the (top|bottom) of your deck(?: in any order)?$/))) ops.push({ op: 'discardToDeck', n: num(m[1].toLowerCase()), trait: m[2] ? m[2].toLowerCase() : null, kind: m[3] ? m[3].toLowerCase() : null, where: m[4].toLowerCase() });
        else if ((m = p.match(/^put all (?:([A-Z]\w*) )?character cards from your discard on the bottom of your deck(?: in any order)?$/))) ops.push({ op: 'discardToDeck', n: 99, trait: m[1] ? m[1].toLowerCase() : null, kind: 'character', where: 'bottom' });
        else if ((m = p.match(/^put (\d+) character cards from your discard on the bottom of your deck to give this character (rush|evasive|ward|bodyguard|reckless|support) this turn$/i))) ops.push({ op: 'discardToDeck', n: +m[1], trait: null, kind: 'character', where: 'bottom' }, { op: 'ifDone', ops: [{ op: 'grantSelf', kw: m[2].toLowerCase(), duration: 'turn' }] });
        else if (/^put (?:it|that action card) on the bottom of your deck instead of into your discard$/i.test(p) && ops.length && ops[ops.length - 1].op === 'playFree') ops[ops.length - 1].thenBottom = true;
        else if (/^put the top card of your deck into your inkwell facedown$/i.test(p)) ops.push({ op: 'ramp', n: 1, ready: true });
        else if (/^banish the challenging character$/i.test(p)) ops.push({ op: 'banishChallenger' });
        else if (/^(?:this character|he|she|it) takes no damage from the challenge$/i.test(p)) ops.push({ op: 'noChDamage' });
        else if (/^move all damage counters from all other characters to that character$/i.test(p)) ops.push({ op: 'gatherDamage' });
        else if (/^exert all cards in your inkwell$/i.test(p)) ops.push({ op: 'exertInk' });
        else if ((m = p.match(/^remove up to (\d+) damage from them$/i))) ops.push({ op: 'healSubj', n: +m[1] });
        else if ((m = p.match(new RegExp(`^give them (${KEYWORDS.join('|')})(?: until the start of your next turn| this turn)?$`, 'i')))) ops.push({ op: 'grantSubj', kw: m[1].toLowerCase(), duration: /next turn/i.test(p) ? 'next' : 'turn' });
        else if ((m = p.match(/^deal (\d+) damage to (?:the challenging character|that character)$/i))) ops.push({ op: 'damageSubj', n: +m[1] });
        else if (/^the challenging player chooses and discards a card$/i.test(p)) ops.push({ op: 'oppDiscard', n: 1 });
        else if ((m = p.match(/^(?:you )?gain (\d+) lore unless their player pays (\d+)(?: ⬡)?$/i))) ops.push({ op: 'loreUnlessPay', n: +m[1], cost: +m[2] });
        else if ((m = p.match(/^the other character gets? \+(\d+) (¤|◊) this turn$/i))) ops.push({ op: 'buffMoved', [m[2] === '¤' ? 'strength' : 'lore']: +m[1] });
        else if ((m = p.match(/^exert them to (.+)$/i)) && parseOps(m[1])) ops.push({ op: 'exertSubj' }, ...parseOps(m[1]));
        else if ((m = p.match(/^each player gets (a|an|one|two|three|\d+) ink drops? and gains (\d+) lore$/i))) ops.push({ op: 'drops', n: num(m[1].toLowerCase()), both: true }, { op: 'loreBoth', n: +m[2] });
        else if ((m = p.match(/^each player with fewer than (\d+) cards in their hand draws until they have (\d+)$/i))) ops.push({ op: 'drawUntilBoth', n: +m[2] });
        else if (/^each player shuffles all character cards from their discard into their deck$/i.test(p)) ops.push({ op: 'shuffleCharsIn' });
        else if (/^this damage can't be reduced by resist$/i.test(p) && ops.length && ['damage', 'damageAll'].includes(ops[ops.length - 1].op)) ops[ops.length - 1].pierce = true;
        else if (/^(?:he|she|it) can't quest for the rest of this turn$/i.test(p) && ops.length && ops[ops.length - 1].op === 'readySelf') ops[ops.length - 1].noQuest = true;
        else if ((m = body.match(/^reveal the top (two|three|four|five|\d+) cards of your deck\.?\s*put revealed (character|item|action|location|song) cards into your hand\.?\s*put the rest on the bottom of your deck in any order\.?$/i)) && !ops.length) { return [{ op: 'dig', n: num(m[1].toLowerCase()), take: [{ kind: m[2].toLowerCase(), trait: null, max: 99, maxCost: null }], rest: 'bottom' }]; }
        else if (/^each player may draw a card$/i.test(p)) ops.push({ op: 'drawAll', n: 1 });
        else if ((m = p.match(/^ready your other (?:(\w+) )?characters$/i)) && !/^(?:\w+)$/.test('') ) ops.push({ op: 'readyOthers', ...(m[1] ? { trait: m[1].toLowerCase() } : {}) });
        else if (/^they can't quest for the rest of this turn$/i.test(p) && ops.length && ops[ops.length - 1].op === 'readyOthers') ops[ops.length - 1].noQuest = true;
        else if (/^banish (?:this (?:item|character|location)|him|her|it)$/i.test(p)) ops.push({ op: 'banishSelf' });
        else if (/^discard a card at random$/i.test(p)) ops.push({ op: 'discardRandom' });
        else if ((m = p.match(/^banish chosen character of yours to (.+)$/i)) && true) { const inner = parseOps(m[1]); if (!inner) return null; ops.push({ op: 'sacrificeThen', ops: inner }); }
        else if (/^put all cards from under (?:her|him|it|this character) into your hand$/i.test(p)) ops.push({ op: 'underToHand' });
        else if (/^draw a card for each card under (?:him|her|them|it)$/i.test(p)) ops.push({ op: 'drawPerUnder' });
        else if ((m = p.match(/^if a character sang this song, your characters gain (ward|evasive|bodyguard) until the start of your next turn$/i))) ops.push({ op: 'ifSang', ops: [{ op: 'buffAll', other: false, duration: 'next', kw: { [m[1].toLowerCase()]: true } }] });
        else if (/^if 2 or more characters sang this song, ready them$/i.test(p)) ops.push({ op: 'readySingers', min: 2 });
        else if (/^choose a (?:character|location) of yours$/i.test(p)) ops.push({ op: 'chooseBound', kind: /location/i.test(p) ? 'location' : 'character' });
        else if (/^play a character with the same name as that character for free$/i.test(p)) ops.push({ op: 'playFree', kind: 'character', maxCost: 99, from: 'hand', sameAsLast: true });
        else if ((m = p.match(/^remove up to (\d+) damage total from any number of your characters$/i))) ops.push({ op: 'healSpread', n: +m[1] });
        else if (/^each opponent plays with the top card of their deck faceup$/i.test(p)) ops.push({ op: 'noop' });
        else if (/^(?:chosen player|you) draws? a card for each different ink type of characters you have in play$/i.test(p)) ops.push({ op: 'drawPerInk' });
        else if ((m = p.match(/^put the top card of your deck (?:facedown )?under (one of your characters or locations with Boost|him|her|it|this character|this location|them)(?: facedown)?$/i))) ops.push({ op: 'putUnder', boost: /boost/i.test(m[1]), subj: /them/i.test(m[1]) });
        else if ((m = p.match(/^put the top (?:(two|three|four|five|\d+) cards|card) of your deck into your discard$/i))) ops.push({ op: 'mill', n: m[1] ? num(m[1].toLowerCase()) : 1 });
        else if ((m = p.match(/^(?:each|all) opposing characters? gets? ([+-]\d+) ¤( this turn| until the start of your next turn)$/i)) || (m = p.match(/^all opposing characters get ([+-]\d+) ¤( this turn| until the start of your next turn)$/i))) ops.push({ op: 'buffAll', side: 'opp', strength: +m[1], duration: /next/.test(m[2]) ? 'next' : 'turn' });
        else if ((m = p.match(/^put (\d+) damage counters? on each opposing character$/i))) ops.push({ op: 'damageAll', n: +m[1] });
        else if ((m = p.match(/^each player puts the top (a|one|two|three|\d+) cards? of their deck into their inkwell facedown and exerted$/i))) { ops.push({ op: 'ramp', n: num(m[1].toLowerCase()) || 1 }); ops.push({ op: 'oppRamp', n: num(m[1].toLowerCase()) || 1 }); }
        else if ((m = p.match(/^banish this (item|character|location) to (.+)$/i))) { const inner = parseOps(m[2]); if (!inner) return null; ops.push({ op: 'banishSelf' }, ...inner); }
        else if (/^remove all damage from this character$/i.test(p)) ops.push({ op: 'healSelf', n: 99 });
        else if ((m = p.match(/^move up to (\d+) damage(?: counters?)? from chosen character(?: of yours)? to this character$/i))) ops.push({ op: 'moveDamageSelf', n: +m[1] });
        else if (/^move all damage(?: counters?)? from chosen character of yours to this character$/i.test(p)) ops.push({ op: 'moveDamageSelf', n: 99 });
        else if ((m = p.match(/^remove up to (\d+) damage from (?:him|her|this character|it)$/i))) ops.push({ op: 'healSelf', n: +m[1] });
        else if ((m = p.match(/^move up to (\d+) damage(?: counters?)? from chosen character(?: of yours)? to chosen opposing character$/i)) || (m = p.match(/^move (\d+) damage(?: counters?)? from chosen character(?: of yours)? to chosen opposing character$/i))) ops.push({ op: 'moveDamage', n: +m[1] });
        else if (/^move (?:him|her|it|this character) to (?:a|another|one of your) locations?(?: of yours)? for free$/i.test(p)) ops.push({ op: 'moveFree', mover: 'self', n: 1 });
        else if (/^move (?:him|her|it|this character) and (?:one|up to 1) of your other characters to the same location for free$/i.test(p)) ops.push({ op: 'moveFree', mover: 'selfAnd', n: 1 });
        else if (/^move a character of yours to a location for free$/i.test(p)) ops.push({ op: 'moveFree', mover: 'chosen', n: 1 });
        else if ((m = p.match(/^move up to (\d+) (?:of your )?characters(?: of yours)? to the same location for free$/i))) ops.push({ op: 'moveFree', mover: 'chosen', n: +m[1] });
        else if (/^move any number of your characters to the same location for free$/i.test(p)) ops.push({ op: 'moveFree', mover: 'chosen', n: 99 });
        else if (/^banish all opposing damaged characters$/i.test(p)) ops.push({ op: 'banishAll', side: 'opp', damaged: true });
        else if (/^banish all characters with ¤ equal to or less than the ¤ (?:he|she|it) had in play$/i.test(p)) ops.push({ op: 'banishAll', side: 'both', kind: 'character', maxStr: 'self' });
        else if ((m = p.match(/^banish all (characters|items|locations)(?: with (\d+) ¤ or less)?$/i))) ops.push({ op: 'banishAll', side: 'both', kind: m[1].toLowerCase().replace(/s$/, ''), maxStr: m[2] ? +m[2] : null });
        else if ((m = p.match(/^exert all your characters not named (.+)$/i))) ops.push({ op: 'exertAll', side: 'own', notNamed: m[1], maxStr: null });
        else if ((m = p.match(/^exert all opposing characters(?: with (\d+) ¤ or less)?$/i))) ops.push({ op: 'exertAll', side: 'opp', maxStr: m[1] ? +m[1] : null });
        else if ((m = p.match(/^deal (\d+) damage to each of your other characters$/i))) ops.push({ op: 'damageOwn', n: +m[1] });
        else if ((m = p.match(/^put (chosen .+?) into your inkwell facedown(?: and exerted)?$/i)) && parseTarget(m[1])) ops.push({ op: 'inkTarget', target: parseTarget(m[1]) });
        else if ((m = p.match(/^put (chosen .+?) on the bottom of (?:their player's|its player's) deck$/i)) && parseTarget(m[1])) ops.push({ op: 'bottomTarget', target: parseTarget(m[1]) });
        else if ((m = p.match(/^choose and discard (?:a|an) (song|character|action|item|location)? ?card to (.+)$/i)) || (m = p.match(/^choose and discard (a) card to (.+)$/i))) {
            const inner = parseOps(m[2]);
            if (!inner) return null;
            ops.push({ op: 'discardThen', kind: /^(song|character|action|item|location)$/i.test(m[1] || '') ? m[1].toLowerCase() : null, ops: inner });
        }
        else if (/^(?:look at chosen opponent's hand|chosen player reveals their hand)$/i.test(p)) ops.push({ op: 'noop' });
        else if ((m = p.match(/^remove up to (\d+) damage from each of your characters$/i))) ops.push({ op: 'healAll', n: +m[1] });
        else if (/^each opponent chooses and banishes one of their characters$/i.test(p)) ops.push({ op: 'oppForce', what: 'banish' });
        else if (/^each opponent chooses and exerts one of their ready characters$/i.test(p)) ops.push({ op: 'oppForce', what: 'exert' });
        else if ((m = p.match(/^deal damage to (chosen .+?) equal to the number of characters you have in play$/i)) && parseTarget(m[1])) ops.push({ op: 'damage', nFrom: 'chars', n: 0, target: parseTarget(m[1]) });
        else if ((m = p.match(/^each opponent gains (\d+) lore$/i))) ops.push({ op: 'oppGainLore', n: +m[1] });
        else if ((m = p.match(/^return up to (\d+) (character|item|action|song) cards?(?: with cost (\d+) or less)?(?: each)? from your discard to your hand$/i))) { for (let k = 0; k < +m[1]; k++) ops.push({ op: 'recur', minStat: null, kind: m[2].toLowerCase(), trait: null, named: null, maxCost: m[3] ? +m[3] : null }); }
        else if ((m = p.match(/^return (?:a|an|another) (?:(\w+) )?(character|item|action|location|song) card(?: named (.+?))?(?: with cost (\d+) or less)?(?: each)?(?: with (\d+) (⛉|¤) or more)? from your discard to your hand$/i))) ops.push({ op: 'recur', minStat: m[5] ? { stat: m[6] === '⛉' ? 'willpower' : 'strength', n: +m[5] } : null, kind: m[2].toLowerCase(), trait: m[1] && !/^(a|an)$/i.test(m[1]) ? m[1].toLowerCase() : null, named: m[3] || null, maxCost: m[4] ? +m[4] : null });
        else if (/^return a card from your discard to your hand$/i.test(p)) ops.push({ op: 'recur', kind: 'card', minStat: null, trait: null, named: null, maxCost: null });
        else if (/^(?:its|their|that character's) player draws a card$/i.test(p)) ops.push({ op: 'drawOwner', n: 1 });
        else if ((m = p.match(/^you and (?:another )?chosen player each draw (a|an|one|two|three|\d+) cards?$/i))) ops.push({ op: 'draw', n: num(m[1].toLowerCase()) }, { op: 'oppDraw', n: num(m[1].toLowerCase()) });
        else if (/^draw cards until you have the same number$/i.test(p)) ops.push({ op: 'drawToMatch' });
        else if (/^banish that character$/i.test(p)) ops.push({ op: 'banishDef' });
        else if (parseTargetedOp(p, ops)) { /* ajouté */ }
        else if ((m = p.match(/^put the top card of your deck into your inkwell facedown and exerted$/i))) ops.push({ op: 'ramp', n: 1 });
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
        color: String(raw.color || '').toLowerCase(),
        inkable: raw.inkwell === true,
        lore: Number(raw.lore) || 0,
        strength: Number(raw.strength) || 0,
        willpower: Number(raw.willpower) || 0,
        moveCost: Number(raw.moveCost) || 0,
        traits: (raw.subtypes || []).map(t => String(t).toLowerCase()),
        isSong: type === 'Action' && (raw.subtypes || []).some(s => /^(song|chanson|lied|canzone)$/i.test(s))
    };
    const { effects, unparsed, keywords, statics, abilities } = parseEffects({ ...raw, type });
    return {
        ...base,
        effects,
        evasive: !!keywords.evasive,
        rush: !!keywords.rush,
        bodyguard: !!keywords.bodyguard,
        ward: !!keywords.ward,
        reckless: !!keywords.reckless,
        vanish: !!keywords.vanish,
        alert: !!keywords.alert,
        statics,
        abilities,
        boost: keywords.boost || 0,
        usesUnder: !!keywords.usesUnder,
        cantReadyHand: keywords.cantReadyHand || 0,
        firstTurnDiscount: keywords.firstTurnDiscount || 0,
        support: !!keywords.support,
        resist: keywords.resist,
        challenger: keywords.challenger,
        entersExerted: !!keywords.entersExerted,
        entersDamage: keywords.entersDamage || 0,
        cannot: keywords.cannot || null,
        singTogether: keywords.singTogether || 0,
        shiftTrait: keywords.shiftTrait || null,
        shiftKind: keywords.shiftKind || null,
        temporary: !!keywords.temporary,
        banishToInk: !!keywords.banishToInk,
        questNow: !!keywords.questNow,
        canChallengeReady: keywords.canChallengeReady || null,
        freeMove: keywords.freeMove || null,
        discountPer: keywords.discountPer || null,
        discountIfs: keywords.discountIfs || null,
        playUnless: keywords.playUnless || null,
        singTogetherOnly: !!keywords.singTogetherOnly,
        allInkable: !!keywords.allInkable,
        actCost: keywords.actCost || 0,
        oppInkExerted: !!keywords.oppInkExerted,
        shieldOpp: !!keywords.shieldOpp,
        mustBeChosen: !!keywords.mustBeChosen,
        oppSingerDamaged: !!keywords.oppSingerDamaged,
        shiftDisc: keywords.shiftDisc || 0,
        shiftDrops: keywords.shiftDrops || 0,
        supercharge: !!keywords.supercharge,
        moveDiscOnce: keywords.moveDiscOnce || 0,
        altPlay: keywords.altPlay || null,
        altShift: keywords.altShift || null,
        shiftZeroIfLeft: !!keywords.shiftZeroIfLeft,
        millPlay: keywords.millPlay || null,
        playOnDiscard: !!keywords.playOnDiscard,
        discPlayExerted: !!keywords.discPlayExerted,
        playDiscardedChar: !!keywords.playDiscardedChar,
        noEvasiveGain: !!keywords.noEvasiveGain,
        anyShiftOnto: !!keywords.anyShiftOnto,
        altNames: keywords.altNames || null,
        oppActionLock: keywords.oppActionLock || null,
        staticDiscounts: keywords.staticDiscounts || null,
        dmgWillpower: !!keywords.dmgWillpower,
        inkFromDiscard: !!keywords.inkFromDiscard,
        strengthIfUndamaged: keywords.strengthIfUndamaged || 0,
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
            card = toEngineCard(cardDB.englishCard(cardDB.getCardById(fullName)));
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
