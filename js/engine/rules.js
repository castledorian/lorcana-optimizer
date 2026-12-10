// js/engine/rules.js
// Règles de Disney Lorcana pour deux joueurs : déroulement d'un tour, encrier, jeu des
// cartes, quête, défi, déplacement, chansons, Shift et mots-clés. Le moteur ne décide rien :
// il liste les actions légales (legalActions) et les applique (applyAction).

export const LORE_TO_WIN = 20;
export const HAND_SIZE = 7;

export function shuffle(array, rng) {
    for (let i = array.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [array[i], array[j]] = [array[j], array[i]];
    }
    return array;
}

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

function newPlayer(deck) {
    return { deck, hand: [], inkwell: [], play: [], discard: [], lore: 0, inked: false, played: 0, turns: 0, songs: 0, challenges: 0 };
}

/**
 * Crée une partie : mélange, main de 7 cartes (mulligan décidé par `mulligan`), premier joueur tiré
 * au sort ou imposé. Le premier joueur ne pioche pas à son premier tour.
 */
export function createGame(deckA, deckB, { rng = Math.random, first, mulligan } = {}) {
    const s = {
        rng,
        turn: 0,                 // nombre de tours joués au total
        active: 0,
        first: first ?? (rng() < 0.5 ? 0 : 1),
        winner: null,
        reason: null,
        nextId: 1,
        p: [newPlayer(shuffle(deckA.slice(), rng)), newPlayer(shuffle(deckB.slice(), rng))]
    };
    for (const pl of s.p) {
        pl.hand = pl.deck.splice(0, HAND_SIZE);
        const back = (mulligan ? mulligan(pl.hand) : []) || [];
        if (back.length) {
            back.forEach(card => { const i = pl.hand.indexOf(card); if (i >= 0) pl.deck.push(pl.hand.splice(i, 1)[0]); });
            shuffle(pl.deck, rng);
            while (pl.hand.length < HAND_SIZE && pl.deck.length) pl.hand.push(pl.deck.shift());
        }
    }
    s.active = s.first;
    startTurn(s, true);
    return s;
}

/** Copie profonde de l'état (les cartes elles-mêmes sont immuables et partagées). */
export function cloneState(s) {
    const copyFx = fx => (fx ? { ...fx, kw: fx.kw ? { ...fx.kw } : undefined, cant: fx.cant ? { ...fx.cant } : undefined } : fx);
    const copyPlayer = pl => ({
        ...pl,
        deck: pl.deck.slice(),
        hand: pl.hand.slice(),
        inkwell: pl.inkwell.map(i => ({ card: i.card, ready: i.ready })),
        play: pl.play.map(i => ({ ...i, stack: i.stack.slice(), tmp: copyFx(i.tmp), ext: copyFx(i.ext) })),
        discard: pl.discard.slice()
    });
    return { ...s, p: [copyPlayer(s.p[0]), copyPlayer(s.p[1])] };
}

export const opp = i => 1 - i;

/** Une carte quitte la défausse de `side` (compteur du tour + événement « card leaves your discard »). */
function leftDiscard(s, side) {
    s.discLeft = (s.discLeft || 0) + 1;
    fireEvent(s, side, 'discardLeft', null);
}

function addLore(s, who, n) {
    if (n <= 0) return;
    s.p[who].lore += n;
    if (s.p[who].lore >= LORE_TO_WIN && s.winner === null) { s.winner = who; s.reason = 'lore'; }
}

function draw(s, who, n = 1) {
    const pl = s.p[who];
    for (let i = 0; i < n; i++) {
        if (pl.deck.length === 0) {
            if (s.winner === null) { s.winner = opp(who); s.reason = 'deck'; }
            return;
        }
        pl.hand.push(pl.deck.shift());
        pl.drawnTurn = (pl.drawnTurn || 0) + 1;
        if (pl.drawnTurn === 2 && s.active === who) fireEvent(s, opp(who), 'oppSecondDraw', null);   // Ink Amplifier
    }
}

/** Début de tour : redresser, étape de Mise en place (lore des lieux), pioche. */
export function startTurn(s, isFirstTurnOfGame = false) {
    const who = s.active;
    const pl = s.p[who];
    s.turn++;
    pl.drawnTurn = 0;
    if (s.noChal === who) s.noChal = null;   // « jusqu'au début de votre prochain tour »
    pl.inked = false;
    pl.played = 0;
    pl.songs = 0;
    pl.challenges = 0;
    pl.actions = 0;
    pl.charsPlayed = 0;
    pl.playedTraits = [];
    pl.maxCharCost = 0;
    s.discLeft = 0; s.bannedNames = [];
    pl.songCards = [];
    pl.putUnder = 0;
    pl.dropsGot = 0;
    pl.healed = 0;
    pl.quests = 0;
    s.discBase = [s.p[0].discard.length, s.p[1].discard.length];
    s.chBanished = [false, false];
    s.dmgTurn = [false, false];
    s.bThis = [[], []];
    for (const side of s.p) for (const i of side.play) if (i.ext && i.ext.until === who) i.ext = null;
    for (const side of s.p) if (side.lock && side.lock.until === who) side.lock = null;
    pl.turns++;
    pl.inkwell.forEach(i => { i.ready = true; });
    pl.play.forEach(i => {
        i.dry = true; i.tmp = null; i.fx = null; i.boosted = false; i.usedOnce = false; i.usedAb = null;
        if (!(i.card.cantReadyHand && !i.st?.noStone && pl.hand.length >= i.card.cantReadyHand) && !cant(i, 'ready')) i.exerted = false;
    });
    // Lore des lieux
    pl.play.forEach(i => { if (i.card.type === 'Location') addLore(s, who, i.card.lore); });
    // Pioche (le premier joueur saute celle de son premier tour)
    const skipDraw = isFirstTurnOfGame && who === s.first;
    if (!skipDraw) draw(s, who, 1);
    refreshStatics(s);
    for (const i of pl.play.slice()) triggerEffects(s, who, i.card, 'startTurn', null, i);
}

export function endTurn(s) {
    if (s.winner !== null) return;
    for (const i of s.p[s.active].play.slice()) triggerEffects(s, s.active, i.card, 'endTurn', null, i);
    for (const side of [s.active, opp(s.active)]) for (const i of s.p[side].play.slice()) triggerEffects(s, side, i.card, 'endTurnAny', null, i);   // Goliath - Clan Leader
    // Temporary Shift : en fin de tour, on retire tous les dégâts et seule la carte du dessus retourne en main
    for (const i of s.p[s.active].play.slice()) if (i.tempShift && i.stack.length > 1) { const top = i.stack.pop(); i.card = i.stack[i.stack.length - 1]; i.damage = 0; i.tempShift = false; s.p[s.active].hand.push(top); }
    for (const i of s.p[s.active].play.slice()) if (i.banishEnd) banish(s, s.active, i);
    if (s.winner !== null) return;
    s.p[s.active].discount = null; s.p[s.active].shiftNext = 0; s.p[s.active].nextChar = false; s.p[s.active].moveDiscUsed = null; s.p[s.active].discPlay = null; s.p[s.active].underPlay = null;
    for (const side of s.p) { side.fx = null; side.play.forEach(i => { i.tmp = null; i.fx = null; }); }
    s.active = opp(s.active);
    startTurn(s, false);
}

/* ------------------------------------------------------------------ */
/* Aides                                                                */
/* ------------------------------------------------------------------ */

const pairName = pl => { const cnt = {}; for (const c of pl.hand) cnt[c.name] = (cnt[c.name] || 0) + 1; return Object.keys(cnt).filter(n => cnt[n] >= 2).sort((a, b) => cnt[b] - cnt[a])[0] || null; };
const scost = (s, c) => (c.shiftZeroIfLeft && s.discLeft > 0 ? 0 : c.shift);   // Anna : Shift 0 si une carte a quitté une défausse ce tour

function discountFor(pl, c) {
    const dc = pl.discount;
    if (!dc) return 0;
    if (dc.traits && !dc.traits.some(w => hasTr(c, w))) return 0;
    if (dc.named && c.name !== dc.named) return 0;
    if (dc.kinds) return dc.kinds.includes(c.type.toLowerCase()) ? dc.n : 0;
    return !dc.kind || dc.kind === c.type.toLowerCase() || (dc.kind === 'song' && c.isSong) ? dc.n : 0;
}

/** Coût réel d'une carte pour ce joueur (réduction du premier tour du second joueur). */
/** Coût de déplacement : gratuit si le lieu l'autorise pour ce personnage (« can move here for free »). */
function moveCostFor(inst, loc, pl) {
    const f = loc.card.freeMove;
    if (f && (!f.trait || hasTrI(inst, f.trait)) && (!f.exerted || inst.exerted)) return 0;
    const d = inst.card.moveDiscOnce && !(pl?.moveDiscUsed || {})[inst.id] ? inst.card.moveDiscOnce : 0;   // Raksha : une fois par tour
    return Math.max(0, loc.card.moveCost - d);
}

export function costOf(s, who, c) {
    const pl = s.p[who];
    const off = c.firstTurnDiscount && pl.turns === 1 && who !== s.first ? c.firstTurnDiscount : 0;
    const d = discountFor(pl, c);
    let per = 0;
    if (c.discountPer) {
        const dp = c.discountPer;
        const n = dp.what === 'inkwell' ? pl.inkwell.length
            : dp.what === 'chars' ? pl.play.filter(isCharacter).length
            : dp.what === 'exerted' ? s.p[0].play.concat(s.p[1].play).filter(i => isCharacter(i) && i.exerted).length
            : dp.what === 'locations' ? pl.play.filter(isLocation).length
            : pl.discard.filter(x => (dp.kind === 'song' ? x.isSong : x.type.toLowerCase() === dp.kind) && (!dp.trait || (x.traits || []).includes(dp.trait))).length;
        per += dp.n * n;
    }
    if (c.type === 'Location') for (const src of pl.play) for (const sd of src.card.staticDiscounts || []) if (sd.kind === 'location' && (!sd.needHere || pl.play.some(i => isCharacter(i) && i.at === src.id))) per += sd.n;
    if (c.type === 'Character') for (const src of pl.play) for (const sd of src.card.staticDiscounts || []) if ((!sd.named || sd.named === c.name) && (!sd.trait || hasTr(c, sd.trait))) per += sd.n;
    for (const di of c.discountIfs || []) if (condOk(s, who, di.cond, c, 'hand')) per += di.n;
    return Math.max(0, c.cost - off - d - per);
}

export const readyInk = pl => pl.inkwell.reduce((n, i) => n + (i.ready ? 1 : 0), 0) + (pl.drops || 0);   // les « ink drops » paient 1 ⬡ chacun

function payInk(pl, n) {
    pl.dropsUsed = 0;
    for (const i of pl.inkwell) {
        if (n === 0) break;
        if (i.ready) { i.ready = false; n--; }
    }
    // Il manque de l'encre prête : on retire des ink drops (ils cessent d'exister)
    while (n > 0 && (pl.drops || 0) > 0) { pl.drops--; pl.dropsUsed++; n--; }
}

/** Mot-clé effectif : imprimé sur la carte ou donné par un effet (ce tour / jusqu'au prochain tour). */
export function kw(inst, name) {
    if (name === 'rush' && inst.st?.noRush) return false;   // Flash - Efficient Clerk
    if (name === 'evasive' && inst.card.noEvasiveGain) return inst.card.evasive || false;   // Buzz Lightyear - Grounded
    return inst.card[name] || inst.tmp?.kw?.[name] || inst.ext?.kw?.[name] || inst.st?.kw?.[name] || false;
}

/** Restriction temporaire : « ne peut pas quêter / défier / se redresser ». */
export const cant = (inst, what) => !!(inst.st?.cant?.[what] || inst.tmp?.cant?.[what] || inst.ext?.cant?.[what] || inst.card.cannot?.[what]);

/** Valeur numérique d'un mot-clé (Resist, Challenger) : carte + statiques + effets. */
const hasTrI = (i, w) => hasTr(i.card, w) || (i.st?.traits || []).includes(w) || (i.tmp?.traits || []).includes(w) || (i.ext?.traits || []).includes(w);
const hasTr = (c, w) => (c.traits || []).includes(w) || (c.color || '').split('-').includes(w);
export const willpowerOf = inst => inst.card.willpower + (inst.st?.willpower || 0) + (inst.tmp?.willpower || 0) + (inst.ext?.willpower || 0);
export const numKw = (inst, name) => (inst.card[name] || 0) + (inst.st?.[name] || 0) + (inst.tmp?.[name] || 0) + (inst.ext?.[name] || 0);

const singVal = i => (i.card.singer ?? ((i.st?.singer || 0) > i.card.cost ? i.st.singer : i.card.cost)) + (i.st?.singBonus || 0) + (i.tmp?.singBonus || 0);
export const isCharacter = i => i.card.type === 'Character';
export const isLocation = i => i.card.type === 'Location';

export function strengthOf(inst) {
    const bonus = inst.card.strengthIfUndamaged && inst.damage === 0 ? inst.card.strengthIfUndamaged : 0;
    const total = inst.card.strength + bonus + (inst.tmp?.strength || 0) + (inst.ext?.strength || 0) + (inst.st?.strength || 0);
    return Math.max(0, inst.st?.floorStr ? Math.max(total, inst.card.strength + bonus) : total);   // Elisa Maza : jamais sous la valeur imprimée
}
export function loreOf(inst) {
    return Math.max(0, inst.card.lore + (inst.tmp?.lore || 0) + (inst.ext?.lore || 0) + (inst.st?.lore || 0));
}

function findInst(s, who, id) {
    return s.p[who].play.find(i => i.id === id);
}

function banish(s, who, inst) {
    const pl = s.p[who];
    const idx = pl.play.indexOf(inst);
    if (idx < 0) return;
    if (inst.card.banishToInk && isCharacter(inst) && !inst.bouncing) {   // « would be banished → encrier à la place » (remplacement)
        pl.play.splice(idx, 1);
        pl.discard.push(...inst.stack.slice(0, -1));
        pl.inkwell.push({ card: inst.card, ready: false });
        return;
    }
    pl.play.splice(idx, 1);
    pl.discard.push(...inst.stack);
    s.bannedNames = (s.bannedNames || []).concat([inst.card.name]);   // copie : cloneState est superficiel
    if (inst.card.type === 'Item') { fireEvent(s, 0, 'itemBanished', inst, who); fireEvent(s, 1, 'itemBanished', inst, who); }
    if (!isCharacter(inst) && !inst.leaving) { inst.leaving = true; triggerEffects(s, who, inst.card, 'banished', null, inst); }
    if (isCharacter(inst) && !inst.leaving) {
        inst.leaving = true;
        s.bThis = (s.bThis || [[], []]).map((l, k) => (k === who ? l.concat([inst.card.traits || []]) : l));
        triggerEffects(s, who, inst.card, 'banished', null, inst);
        fireEvent(s, who, 'allyBanished', inst);
        fireEvent(s, 0, 'charBanished', inst, who); fireEvent(s, 1, 'charBanished', inst, who);
        if (s.inChallenge) { s.chBanished = (s.chBanished || [false, false]).map((v, k) => v || k === who); triggerEffects(s, who, inst.card, 'banishedChallenge', null, inst); }
        if (s.challengeDefender === inst) { triggerEffects(s, who, inst.card, 'challengedBanished', null, inst); fireEvent(s, who, 'allyChallengedBanished', inst); }
    }
    // Les personnages qui se trouvaient dans ce lieu le quittent
    if (isLocation(inst)) pl.play.forEach(c => { if (c.at === inst.id) c.at = null; });
}

function damage(s, who, inst, n, reduced = false) {
    if (!reduced) n -= numKw(inst, 'resist');   // Resist réduit aussi les dégâts d'effets (sauf « can't be reduced by Resist »)
    if (n <= 0 || inst.st?.noDamage) return;
    if (inst.st?.noDmgUnlessCh && !(s.inChallenge && s.challengeDefender === inst)) return;
    if (inst.ext?.shieldOnce) { inst.ext = { ...inst.ext, shieldOnce: false }; return; }   // Rapunzel - Ready for Adventure
    if (inst.card.shieldOpp && s.active !== who && inst.shieldTurn !== s.turn) { inst.shieldTurn = s.turn; return; }   // Lilo - Bundled Up
    inst.damage += n;
    s.dmgTurn = (s.dmgTurn || [false, false]).map((v, k) => v || k === who);
    if (inst.damage >= willpowerOf(inst)) banish(s, who, inst);
    else if (s.actionSrc === opp(who) && !s.inActDmg && isCharacter(inst)) { s.inActDmg = true; fireEvent(s, opp(who), 'actionDamagedOpp', inst, who); s.inActDmg = false; }   // Merida
}

/** Cibles possibles d'un effet « chosen opposing character » (Ward = impossible à cibler). */
export function effectTargets(s, who, filter) {
    return s.p[opp(who)].play.filter(i => isCharacter(i) && !kw(i, 'ward') && !kw(i, 'vanish') && (!filter || filter(i)));
}

function findAny(s, id) {
    for (let side = 0; side < 2; side++) {
        const inst = s.p[side].play.find(i => i.id === id);
        if (inst) return { inst, side };
    }
    return null;
}

/** Instances que `spec` peut viser pour le joueur `who` (Ward et Vanish protègent les cartes adverses). */
export function specCandidates(s, who, spec) {
    const sides = spec.side === 'opp' ? [opp(who)] : spec.side === 'own' ? [who] : [who, opp(who)];
    const out = [];
    for (const side of sides) {
        for (const i of s.p[side].play) {
            const type = i.card.type;
            if (spec.kind === 'character' && type !== 'Character') continue;
            if (spec.kind === 'item' && type !== 'Item') continue;
            if (spec.kinds && !spec.kinds.includes(type.toLowerCase())) continue;
            if (spec.kind === 'location' && type !== 'Location') continue;
            if (side !== who && type === 'Character' && (kw(i, 'ward') || kw(i, 'vanish'))) continue;
            if (spec.damaged && !(i.damage > 0)) continue;
            if (spec.exerted && !i.exerted) continue;
            if (spec.ready && i.exerted) continue;
            if (spec.maxStrength != null && strengthOf(i) > spec.maxStrength) continue;
            if (spec.minStrength != null && strengthOf(i) < spec.minStrength) continue;
            if (spec.maxCost != null && i.card.cost > spec.maxCost) continue;
            if (spec.named && i.card.name !== spec.named) continue;
            if (spec.trait && !hasTrI(i, spec.trait)) continue;
            if (spec.hasUnder && !(i.under > 0)) continue;
            if (spec.hasBoost && !i.card.boost) continue;
            if (spec.hasKw && !(spec.hasKw === 'singer' ? i.card.singer != null : kw(i, spec.hasKw)) && !(spec.orItem && type === 'Item')) continue;
            if (spec.traitsAny && !spec.traitsAny.some(t => hasTrI(i, t))) continue;
            out.push(i);
        }
    }
    // John Smith - Undaunted Protector : l'adversaire doit choisir ce personnage s'il le peut
    const forced = out.filter(i => i.card.mustBeChosen && !s.p[who].play.includes(i));
    return forced.length ? forced : out;
}

/** Valeur d'une instance pour trier les cibles quand le choix n'est pas laissé à la recherche. */
function targetWorth(i) {
    return (i.card.lore || 0) * 3 + (i.card.strength || 0) + (i.card.willpower || 0) * 0.5 + (i.card.cost || 0) * 0.3 - (i.damage || 0) * 0.2;
}

/** Choix automatique d'une cible (déclencheurs sans action de ciblage) : la plus nuisible à l'adversaire, ou la plus utile à soi. */
function autoTarget(s, who, op) {
    const list = specCandidates(s, who, op.target).filter(i => !op.exclude || !op.exclude.has(i));
    if (!list.length) return null;
    const harmful = ['damage', 'banish', 'bounce', 'inkTarget', 'bottomTarget', 'exert'].includes(op.op) || (op.op === 'buff' && (op.strength < 0 || op.lore < 0));
    if (op.gainLoreEqual) return list.slice().sort((x, y) => loreOf(y) - loreOf(x))[0];   // « gain lore equal to … » : le plus gros ◊
    const mine = list.filter(i => s.p[who].play.includes(i));
    const theirs = list.filter(i => !s.p[who].play.includes(i));
    const ownHarm = harmful && op.target?.side === 'own';   // « renvoyez / sacrifiez un de VOS personnages » : on prend le moins précieux
    const pool = ownHarm ? mine : harmful ? (theirs.length ? theirs : []) : (mine.length ? mine : []);
    if (!pool.length) return null;
    if (ownHarm) return pool.slice().sort((a, b) => targetWorth(a) - targetWorth(b))[0];
    if (op.op === 'heal') return pool.slice().sort((a, b) => b.damage - a.damage)[0];
    if (op.op === 'ready') return pool.filter(i => i.exerted).sort((a, b) => targetWorth(b) - targetWorth(a))[0] || null;
    return pool.slice().sort((a, b) => targetWorth(b) - targetWorth(a))[0];
}

/* ------------------------------------------------------------------ */
/* Effets                                                               */
/* ------------------------------------------------------------------ */

function runOps(s, who, ops, targetId, self = null, lastIn = null) {
    let lastTarget = lastIn;
    let lastOk = true;
    for (const op of ops) {
        if (s.winner !== null) return;
        if (op.op !== 'ifDone') lastOk = true;
        switch (op.op) {
            case 'draw': draw(s, who, op.n); break;
            case 'inkFromHand': {
                const pl = s.p[who];
                const cand = pl.hand.filter(c => c.inkable).sort((a, b) => b.cost - a.cost)[0];
                lastOk = !!cand;
                if (cand) { pl.hand.splice(pl.hand.indexOf(cand), 1); pl.inkwell.push({ card: cand, ready: false }); }
                break;
            }
            case 'oppGainLore': addLore(s, opp(who), op.n); break;
            case 'drawAll': draw(s, 0, op.n); draw(s, 1, op.n); break;
            case 'loreAll': addLore(s, 0, op.n); addLore(s, 1, op.n); break;
            case 'oppDiscardKind': {
                const o = s.p[opp(who)];
                const ok = c => (op.kind === 'non-character' ? c.type !== 'Character' : op.kind === 'song' ? c.isSong : c.type.toLowerCase() === op.kind);
                const list = o.hand.filter(ok).sort((a, b) => (b.cost + b.lore) - (a.cost + a.lore));
                lastOk = list.length > 0;
                if (list.length) { const c = op.mine ? list[0] : list[list.length - 1]; o.hand.splice(o.hand.indexOf(c), 1); o.discard.push(c); }
                break;
            }
            case 'grantSelf': {
                if (!self) break;
                const slot = op.duration === 'next' ? 'ext' : 'tmp';
                const cur = self[slot] || (slot === 'ext' ? { until: who } : {});
                cur.kw = { ...(cur.kw || {}), [op.kw]: true };
                self[slot] = cur;
                break;
            }
            case 'buffAll': case 'buffSelf': {
                const list = op.op === 'buffSelf' ? (self ? [self] : []) : s.p[op.side === 'opp' ? opp(who) : who].play.filter(i => (isCharacter(i) || (op.locs && isLocation(i))) && !(op.other && i === self) && (!op.damaged || i.damage > 0) && (!op.trait || hasTr(i.card, op.trait)) && (!op.withKw || (op.withKw === 'singer' ? i.card.singer != null : kw(i, op.withKw))));
                const slot = op.duration === 'next' ? 'ext' : 'tmp';
                for (const t of list) {
                    const cur = t[slot] || (t[slot] = slot === 'ext' ? { until: who } : {});
                    if (op.resist) cur.resist = (cur.resist || 0) + op.resist;
                    if (op.challenger) cur.challenger = (cur.challenger || 0) + op.challenger;
                    if (op.ccr) cur.ccr = { trait: null };
                    if (op.strength) cur.strength = (cur.strength || 0) + op.strength;
                    if (op.lore) cur.lore = (cur.lore || 0) + op.lore;
                    if (op.kw) cur.kw = { ...(cur.kw || {}), ...op.kw };
                }
                break;
            }
            case 'healSelf': if (self) self.damage = Math.max(0, self.damage - op.n); break;
            case 'lorePerRemoved': addLore(s, who, s.removed || 0); break;
            case 'drops': {
                const sides = op.both ? [0, 1] : [who];
                for (const sd of sides) gainDrops(s, sd, op.n);
                break;
            }
            case 'drawPerRemoved': draw(s, who, (s.removed || 0) * (op.n || 1)); break;
            case 'discountPerRemoved': if (s.removed > 0) s.p[who].discount = { n: s.removed * op.n, kind: op.kind }; break;
            case 'nextCharBodyguard': s.p[who].nextChar = true; break;
            case 'discountShift': s.p[who].shiftNext = op.n; break;
            case 'discountNext': s.p[who].discount = { n: op.n, kind: op.kind, kinds: op.kinds || null, traits: op.traits || null, named: op.named || null }; break;
            case 'payAuto': {
                // Paiement facultatif hors « quand vous jouez » : approximation = on paie dès qu'on a l'encre prête
                if (readyInk(s.p[who]) < op.cost) break;
                const t0 = op.ops.find(o => o.target);
                if (t0 && !specCandidates(s, who, t0.target).length) break;
                payInk(s.p[who], op.cost);
                runOps(s, who, op.ops, targetId, self);
                break;
            }
            case 'payThen': {
                if (!s.payNow) break;
                payInk(s.p[who], op.cost);
                s.payNow = false;
                runOps(s, who, op.ops, targetId, self);
                break;
            }
            case 'revealTop': {
                const pl = s.p[who];
                const c = pl.deck.shift();
                if (!c) break;
                const ok = (!op.kind || (op.kind === 'song' ? c.isSong : c.type.toLowerCase() === op.kind)) && (!op.trait || (c.traits || []).includes(op.trait)) && (op.maxCost == null || c.cost <= op.maxCost || (op.named && c.name === op.named)) && (!op.named || op.maxCost != null || c.name === op.named);
                if (ok) pl.hand.push(c); else pl.deck.push(c);
                lastOk = ok;
                break;
            }
            case 'scry': {
                const pl = s.p[who];
                const top = pl.deck.splice(0, op.n);
                const val = c => c.lore + c.strength + c.cost + (c.type === 'Character' ? 2 : 0);
                top.sort((a, b) => val(b) - val(a));
                const keep = top.slice(0, op.top).filter(c => op.n > 1 || val(c) >= 6); // une carte seule : on la garde si elle est bonne
                const rest = top.filter(c => !keep.includes(c));
                pl.deck.unshift(...keep);
                if (op.rest === 'discard') pl.discard.push(...rest); else pl.deck.push(...rest);
                break;
            }
            case 'scryOpp': {
                // On regarde la carte du dessus de l'adversaire : une bonne carte part au fond, une mauvaise reste
                const o = s.p[opp(who)]; const c = o.deck[0];
                if (c && (c.lore + c.strength + c.cost + (c.type === 'Character' ? 2 : 0)) >= 6) o.deck.push(o.deck.shift());
                break;
            }
            case 'ifElse': {
                const tgt = targetId != null ? findAny(s, targetId)?.inst : null;
                const ok = op.cond.targetNamed ? tgt?.card.name === op.cond.targetNamed : condOk(s, who, op.cond, self?.card, null, self);
                const r = runOps(s, who, ok ? op.ops : op.else, targetId, self, lastIn);
                if (r) lastOk = true;
                break;
            }
            case 'choose': {
                const score = ops => ops.reduce((v, o) => {
                    if (o.op === 'lore') return v + o.n * 3;
                    if (o.op === 'draw') return v + o.n * 2.2;
                    if (o.target && typeof o.target === 'object') return v + (autoTarget(s, who, o) ? (['damage', 'banish', 'bounce', 'inkTarget', 'exert'].includes(o.op) ? 4 : 1.5) : -5);
                    return v + 1;
                }, 0);
                if (op.bothIf && condOk(s, who, op.bothIf, self?.card, null, self)) { for (const o of op.options) { const r2 = runOps(s, who, o, targetId, self, lastIn); if (r2) lastOk = true; } break; }
                const best = op.options.slice().sort((a, b) => score(b) - score(a))[0];
                const r = runOps(s, who, best, targetId, self, lastIn);
                if (r) lastOk = true;
                break;
            }
            case 'if': {
                if (condOk(s, who, op.cond, self?.card, null, self)) { const r = runOps(s, who, op.ops, targetId, self, lastIn); if (r) lastOk = true; }
                else if (op.elseOps) { const r = runOps(s, who, op.elseOps, targetId, self, lastIn); if (r) lastOk = true; }
                else lastOk = false;
                break;
            }
            case 'returnSelf': {
                const pl = s.p[who];
                if (self && pl.play.includes(self)) { pl.play.splice(pl.play.indexOf(self), 1); pl.hand.push(self.card); break; }
                const idx = pl.discard.lastIndexOf(self?.card);
                if (idx >= 0) pl.hand.push(pl.discard.splice(idx, 1)[0]);
                break;
            }
            case 'lore': addLore(s, who, op.n); break;
            case 'oppLoseLore': { const o = s.p[opp(who)]; const had = o.lore; o.lore = Math.max(0, o.lore - op.n); s.loreLost = had - o.lore; break; }
            case 'drawUntilOpp': { const d = s.p[opp(who)].hand.length - s.p[who].hand.length; if (d > 0) draw(s, who, d); break; }
            case 'handBottomDraw': {   // Aladdin & Genie : approximation, on renvoie au plus 2 des cartes les moins utiles
                const pl = s.p[who]; let k = 0;
                const score = c => c.cost + c.lore + (c.inkable ? 0 : 3);
                while (k < 2 && pl.hand.length > 1) { const w = pl.hand.reduce((a, b) => (score(b) < score(a) ? b : a)); pl.hand.splice(pl.hand.indexOf(w), 1); pl.deck.push(w); k++; }
                draw(s, who, k + 1); break;
            }
            case 'discardBottomOrBanish': {   // Mamá Imelda
                const pl = s.p[who];
                if (pl.discard.length >= op.n) { for (let k = 0; k < op.n; k++) pl.deck.push(pl.discard.shift()); }
                else if (self) banish(s, who, self);
                break;
            }
            case 'readyHere': {   // Darkwing Tower : redresse un personnage de ce lieu, qui ne pourra plus quêter
                const t = self ? s.p[who].play.filter(i => isCharacter(i) && i.at === self.id && i.exerted).sort((a, b) => loreOf(b) - loreOf(a))[0] : null;
                if (!t) { lastOk = false; break; }
                t.exerted = false; const cur = t.tmp || (t.tmp = {}); cur.cant = { ...(cur.cant || {}), quest: true };
                break;
            }
            case 'handTo': {   // Goliath - Clan Leader : le joueur dont c'est le tour ajuste sa main à N cartes
                const pl = s.p[s.active]; const score = c => c.cost + c.lore + (c.inkable ? 0 : 3);
                while (pl.hand.length > op.n) { const w = pl.hand.reduce((a, b) => (score(b) < score(a) ? b : a)); pl.hand.splice(pl.hand.indexOf(w), 1); pl.discard.push(w); }
                if (pl.hand.length < op.n) draw(s, s.active, op.n - pl.hand.length);
                break;
            }
            case 'drawIfNameMatch': {   // Rapunzel - Outgoing Artist : on révèle un personnage de la main dont le nom correspond à un autre personnage en jeu
                const names = new Set(s.p[0].play.concat(s.p[1].play).filter(i => isCharacter(i) && i !== self).map(i => i.card.name));
                if (s.p[who].hand.some(c => c.type === 'Character' && names.has(c.name))) draw(s, who, 1);
                break;
            }
            case 'shiftFromDiscard': {   // Metamorphosis : Shift gratuit depuis la défausse (Shift de base uniquement : même nom ou classification)
                const pl = s.p[who]; let best = null;
                for (const c of pl.discard) {
                    if (c.type !== 'Character' || c.shift == null || c.shiftKind) continue;
                    const base = pl.play.filter(i => isCharacter(i) && (c.shiftTrait ? hasTrI(i, c.shiftTrait) : i.card.name === c.name || i.card.anyShiftOnto || (i.card.altNames || []).includes(c.name))).sort((a, b) => b.card.cost - a.card.cost)[0];
                    if (base && (!best || c.cost > best.c.cost)) best = { c, base };
                }
                lastOk = !!best;
                if (!best) break;
                pl.discard.splice(pl.discard.indexOf(best.c), 1); leftDiscard(s, who);
                const prevTop = best.base.card;
                putIntoPlay(s, who, best.c, { shiftOn: best.base }); best.base.shiftedNow = true;
                triggerEffects(s, who, best.c, 'play', null, best.base); best.base.shiftedNow = false;
                fireEvent(s, who, 'cardPlayed', best.base);
                break;
            }
            case 'inkSelf': {   // Closet Door Portal : cette carte va dans l'encrier, face cachée et épuisée
                const pl = s.p[who];
                if (self && pl.play.includes(self)) { pl.play.splice(pl.play.indexOf(self), 1); pl.discard.push(...self.stack.slice(0, -1)); pl.inkwell.push({ card: self.card, ready: false }); }
                break;
            }
            case 'lootLoc': {   // Tiana - Party Hostess : on défausse de préférence un lieu, qu'on rejoue gratuitement
                const pl = s.p[who]; draw(s, who, 2);
                if (!pl.hand.length) break;
                const score = c => c.cost + c.lore + (c.inkable ? 0 : 3);
                const w = pl.hand.find(c => c.type === 'Location') || pl.hand.reduce((a, b) => (score(b) < score(a) ? b : a));
                pl.hand.splice(pl.hand.indexOf(w), 1); pl.discard.push(w); discardTrig(s, who, w);
                if (w.type === 'Location' && pl.discard.includes(w)) { pl.discard.splice(pl.discard.indexOf(w), 1); leftDiscard(s, who); const placed = putIntoPlay(s, who, w, {}); triggerEffects(s, who, w, 'play', null, placed); fireEvent(s, who, 'cardPlayed', placed); }
                break;
            }
            case 'familyScattered': {   // l'adversaire choisit ses 3 personnages les moins utiles : le meilleur en main, le suivant sur le deck, le dernier dessous
                const o = s.p[opp(who)];
                const worth = i => i.card.cost + strengthOf(i) + loreOf(i);
                const three = o.play.filter(isCharacter).sort((a, b) => worth(a) - worth(b)).slice(0, 3).sort((a, b) => worth(b) - worth(a));
                const dest = ['hand', 'top', 'bottom'];
                three.forEach((i, k) => {
                    o.play.splice(o.play.indexOf(i), 1); o.discard.push(...i.stack.slice(0, -1));
                    if (dest[k] === 'hand') o.hand.push(i.card); else if (dest[k] === 'top') o.deck.unshift(i.card); else o.deck.push(i.card);
                });
                lastOk = three.length > 0;
                break;
            }
            case 'scarSac': {   // Scar - Finally King : on sacrifie l'allié le plus fort (≥ 3 ¤) pour piocher autant, puis on défausse 2 cartes
                const pl = s.p[who];
                const al = pl.play.filter(i => isCharacter(i) && i !== self && hasTrI(i, 'ally')).sort((a, b) => strengthOf(b) - strengthOf(a))[0];
                if (!al || strengthOf(al) < 3) { lastOk = false; break; }
                draw(s, who, strengthOf(al));
                const score = c => c.cost + c.lore + (c.inkable ? 0 : 3);
                for (let k = 0; k < 2 && pl.hand.length; k++) { const w = pl.hand.reduce((a, b) => (score(b) < score(a) ? b : a)); pl.hand.splice(pl.hand.indexOf(w), 1); pl.discard.push(w); }
                banish(s, who, al);
                break;
            }
            case 'nameReveal': {   // Bruno Madrigal : on nomme la carte la plus fréquente du paquet (pari), puis on révèle vraiment le dessus
                const pl = s.p[who]; const top = pl.deck[0]; if (!top) break;
                const freq = {}; for (const c of pl.deck) freq[c.name] = (freq[c.name] || 0) + 1;
                const guess = Object.keys(freq).sort((a, b) => freq[b] - freq[a])[0];
                if (top.name === guess) { pl.deck.shift(); pl.hand.push(top); addLore(s, who, op.lore); }
                break;
            }
            case 'discPlayTurn': s.p[who].discPlay = { names: [] }; break;
            case 'hadesDeal': {   // Hades : l'adversaire met sa carte sous le paquet si elle est bon marché (≤ 2), sinon on pioche 2
                const t = effectTargets(s, who).sort((a, b) => strengthOf(b) - strengthOf(a))[0];
                if (!t) { lastOk = false; break; }
                if (t.card.cost <= 2) { const o = s.p[opp(who)]; o.play.splice(o.play.indexOf(t), 1); o.discard.push(...t.stack.slice(0, -1)); o.deck.push(t.card); }
                else draw(s, who, 2);
                break;
            }
            case 'snowmanChoice': {   // l'adversaire choisit : +3 lore pour nous, ou mettre son personnage le moins utile sous le paquet (s'il vaut ≤ 2 de coût)
                const o = s.p[opp(who)]; const ch = o.play.filter(isCharacter).sort((a, b) => a.card.cost - b.card.cost)[0];
                if (ch && ch.card.cost <= 2) { o.play.splice(o.play.indexOf(ch), 1); o.discard.push(...ch.stack.slice(0, -1)); o.deck.push(ch.card); }
                else addLore(s, who, 3);
                break;
            }
            case 'horsemanDraw': {
                let actions = 0;
                for (const side of [who, opp(who)]) {
                    const pl = s.p[side]; draw(s, side, 3);
                    for (let k = 0; k < 3 && pl.hand.length; k++) { const c = pl.hand.splice(Math.floor(s.rng() * pl.hand.length), 1)[0]; if (c.type === 'Action') actions++; pl.discard.push(c); }
                }
                const t = actions ? effectTargets(s, who).sort((a, b) => strengthOf(b) - strengthOf(a))[0] : null;
                if (t) damage(s, opp(who), t, 2 * actions, true);
                break;
            }
            case 'chernabog': {
                const t = effectTargets(s, who).sort((a, b) => strengthOf(b) - strengthOf(a))[0];
                if (!t) { lastOk = false; break; }
                const o = s.p[opp(who)];
                o.play.splice(o.play.indexOf(t), 1); o.discard.push(...t.stack.slice(0, -1)); o.deck.push(t.card); shuffle(o.deck, s.rng);
                const cand = o.discard.filter(c => c.type === 'Character').sort((a, b) => b.cost - a.cost)[0];
                if (cand) { o.discard.splice(o.discard.indexOf(cand), 1); leftDiscard(s, opp(who)); const placed = putIntoPlay(s, opp(who), cand, {}); triggerEffects(s, opp(who), cand, 'play', null, placed); fireEvent(s, opp(who), 'cardPlayed', placed); }
                break;
            }
            case 'playLocFree': {   // Fergus : un lieu de coût ≤ N depuis la main ou la défausse, gratuitement
                const pl = s.p[who];
                const zone = [...pl.hand.filter(c => c.type === 'Location' && c.cost <= op.maxCost), ...pl.discard.filter(c => c.type === 'Location' && c.cost <= op.maxCost)].sort((x, y) => y.cost - x.cost)[0];
                if (!zone) { lastOk = false; break; }
                if (pl.hand.includes(zone)) pl.hand.splice(pl.hand.indexOf(zone), 1); else { pl.discard.splice(pl.discard.indexOf(zone), 1); leftDiscard(s, who); }
                const loc = putIntoPlay(s, who, zone, {});
                triggerEffects(s, who, zone, 'play', null, loc); fireEvent(s, who, 'cardPlayed', loc);
                break;
            }
            case 'peopleComeHere': {
                const pl = s.p[who];
                const zone = [...pl.hand.filter(c => c.type === 'Location'), ...pl.discard.filter(c => c.type === 'Location')].sort((a, b) => b.cost - a.cost)[0];
                if (!zone) { lastOk = false; break; }
                if (pl.hand.includes(zone)) pl.hand.splice(pl.hand.indexOf(zone), 1); else { pl.discard.splice(pl.discard.indexOf(zone), 1); leftDiscard(s, who); }
                const loc = putIntoPlay(s, who, zone, {});
                triggerEffects(s, who, zone, 'play', null, loc); fireEvent(s, who, 'cardPlayed', loc);
                for (const sid of s.singers || []) { const g = findInst(s, who, sid); if (g && pl.play.includes(g)) { g.at = loc.id; } }
                break;
            }
            case 'moveTwoToLoc': {   // The Game's Afoot! : jusqu'à 2 personnages rejoignent le même lieu, qui gagne Resist +2
                const pl = s.p[who];
                const loc = pl.play.filter(isLocation).sort((a, b) => b.card.lore - a.card.lore)[0];
                if (!loc) { lastOk = false; break; }
                const chs = pl.play.filter(i => isCharacter(i) && i.at !== loc.id).sort((a, b) => strengthOf(b) - strengthOf(a)).slice(0, 2);
                for (const ch of chs) { ch.at = loc.id; fireEvent(s, who, 'charMoved', ch); }
                loc.ext = { ...(loc.ext || { until: who }), resist: ((loc.ext && loc.ext.resist) || 0) + 2 };
                break;
            }
            case 'readyChosenNoQuest': {   // Jukebox
                const t = s.p[who].play.filter(i => isCharacter(i) && i.exerted).sort((a, b) => loreOf(b) - loreOf(a))[0];
                if (!t) { lastOk = false; break; }
                t.exerted = false; const cur = t.tmp || (t.tmp = {}); cur.cant = { ...(cur.cant || {}), quest: true };
                break;
            }
            case 'thisIsBusiness': {   // l'adversaire choisit : (a) défausse sa meilleure carte et gagne 2 gouttes, sinon (b) on pioche et on gagne 2 gouttes
                const o = s.p[opp(who)];
                const cheap = !o.hand.length || Math.max(...o.hand.map(c => c.cost)) <= 2;
                if (cheap && o.hand.length) { const best = o.hand.reduce((a, b) => (b.cost + b.lore > a.cost + a.lore ? b : a)); o.hand.splice(o.hand.indexOf(best), 1); o.discard.push(best); }
                if (cheap) gainDrops(s, opp(who), 2);
                else { draw(s, who, 1); gainDrops(s, who, 2); }
                break;
            }
            case 'questRecycle': {   // Anna : lore = ◊ du meilleur personnage de la défausse, qui part sous le paquet
                const pl = s.p[who]; const c = pl.discard.filter(x => x.type === 'Character').sort((a, b) => b.lore - a.lore)[0];
                if (!c || c.lore <= 0) { lastOk = false; break; }
                pl.discard.splice(pl.discard.indexOf(c), 1); leftDiscard(s, who); pl.deck.push(c); addLore(s, who, c.lore);
                break;
            }
            case 'minnieInk': {   // on récupère la carte la plus chère de l'encrier tant que l'encrier dépasse 7 cartes, puis tout est épuisé
                const pl = s.p[who];
                if (pl.inkwell.length > 7) { const best = pl.inkwell.reduce((a, b) => (b.card.cost + b.card.lore > a.card.cost + a.card.lore ? b : a)); pl.inkwell.splice(pl.inkwell.indexOf(best), 1); pl.hand.push(best.card); }
                for (const i of pl.inkwell) i.ready = false;
                break;
            }
            case 'discountPair': if (s.pairName) s.p[who].discount = { n: op.n, kind: null, kinds: null, traits: null, named: s.pairName }; break;
            case 'returnUnder': { if (self && self.underCards?.length) { s.p[who].hand.push(...self.underCards); self.underCards = []; self.under = 0; } else lastOk = false; break; }
            case 'shieldOnceSubj': { const sub = s.evSubject; if (sub) sub.ext = { ...(sub.ext || { until: who }), shieldOnce: true }; break; }
            case 'fairyGodmother': {
                const t = effectTargets(s, who).sort((a, b) => strengthOf(b) - strengthOf(a))[0];
                if (!t) { lastOk = false; break; }
                banish(s, opp(who), t);
                const o = s.p[opp(who)]; const top = o.deck[0];
                if (top) { if (top.type === 'Character' || top.type === 'Item') { o.deck.shift(); const placed = putIntoPlay(s, opp(who), top, {}); triggerEffects(s, opp(who), top, 'play', null, placed); fireEvent(s, opp(who), 'cardPlayed', placed); } else o.deck.push(o.deck.shift()); }
                break;
            }
            case 'jackJack': {
                const pl = s.p[who]; const c = pl.deck.shift(); if (!c) break;
                pl.discard.push(c);
                if (c.type === 'Character' && self) self.tmp = { ...(self.tmp || {}), strength: (self.tmp?.strength || 0) + 2 };
                else if ((c.type === 'Action' || c.type === 'Item') && self) self.tmp = { ...(self.tmp || {}), lore: (self.tmp?.lore || 0) + 2 };
                else if (c.type === 'Location') { const t = effectTargets(s, who).sort((a, b) => strengthOf(b) - strengthOf(a))[0]; if (t) banish(s, opp(who), t); }
                break;
            }
            case 'putDiscardUnder': {   // The Black Cauldron
                const pl = s.p[who]; const c = pl.discard.filter(x => x.type === 'Character').sort((a, b) => b.cost - a.cost)[0];
                if (!c || !self) { lastOk = false; break; }
                pl.discard.splice(pl.discard.indexOf(c), 1); leftDiscard(s, who);
                self.underCards = (self.underCards || []).concat([c]); self.under = (self.under || 0) + 1;
                break;
            }
            case 'playUnderTurn': if (self) s.p[who].underPlay = self.id; break;
            case 'tuiLook': {   // Chief Tui : on met la carte du dessus sous le paquet si elle est trop chère (≥ 7)
                const pl = s.p[who]; const top = pl.deck[0];
                if (top && top.cost >= 7) pl.deck.push(pl.deck.shift());
                break;
            }
            case 'banChallenges': s.noChal = who; break;
            case 'drawLoreLost': draw(s, who, s.loreLost || 0); break;
            case 'oppDiscard': {
                const o = s.p[opp(who)];
                for (let k = 0; k < op.n && o.hand.length; k++) o.discard.push(o.hand.splice(Math.floor(s.rng() * o.hand.length), 1)[0]);
                break;
            }
            case 'loot': {
                draw(s, who, op.n);
                const pl = s.p[who];
                if (pl.hand.length) {
                    // On défausse la carte la moins utile : non encrable et chère d'abord, sinon la moins chère
                    const score = c => (c.inkable ? 10 : 0) + (c.type === 'Character' ? c.lore * 2 + c.strength : 3) - c.cost * 0.3;
                    const worst = pl.hand.reduce((a, b) => (score(b) < score(a) ? b : a));
                    pl.hand.splice(pl.hand.indexOf(worst), 1);
                    pl.discard.push(worst); discardTrig(s, who, worst);
                }
                break;
            }
            case 'dig': {
                const pl = s.p[who];
                const top = pl.deck.splice(0, op.nFromUnder ? (self?.under || 0) : op.n);
                const worth = c => (c.type === 'Character' ? c.lore * 3 + c.strength + c.willpower * 0.5 : 4) - c.cost * 0.2 + (c.inkable ? 0 : 1);
                const picked = [];
                const doneGrp = new Set();
                for (const t of op.take) {
                    if (t.grp && doneGrp.has(t.grp)) continue;
                    const ok = c => !picked.includes(c) && (!t.named || c.name === t.named) && (!t.kind || (t.kind === 'song' ? c.isSong : c.type.toLowerCase() === t.kind))
                        && (!t.trait || (c.traits || []).includes(t.trait)) && (!t.singer || c.singer != null) && (t.maxCost == null || c.cost <= t.maxCost);
                    const cands = top.filter(ok).sort((a, b) => worth(b) - worth(a)).slice(0, t.max);
                    picked.push(...cands);
                    if (t.grp && cands.length) doneGrp.add(t.grp);
                }
                lastOk = picked.length > 0;
                for (const c of picked) {
                    top.splice(top.indexOf(c), 1);
                    if (!op.play) { pl.hand.push(c); continue; }
                    if (c.type === 'Action') { if (c.isSong) { pl.songs++; fireEvent(s, who, 'songPlayed', null); fireEvent(s, opp(who), 'oppSongPlayed', null); } fireEvent(s, who, 'actionPlayed', null); triggerEffects(s, who, c, 'play', null); pl.discard.push(c); }
                    else { const placed = putIntoPlay(s, who, c, {}); triggerEffects(s, who, c, 'play', null, placed); fireEvent(s, who, 'cardPlayed', placed); }
                }
                if (op.rest === 'discard') { pl.discard.push(...top); if (top.length) fireEvent(s, who, 'milled', null); }
                else if (op.rest === 'inkwell') { for (const c of top) pl.inkwell.push({ card: c, ready: false }); }
                else pl.deck.push(...top);
                break;
            }
            case 'ifDone': if (lastOk) runOps(s, who, op.ops, targetId, self, lastTarget); break;
            case 'revealBoth': {
                const enter = (side, c) => { const placed = putIntoPlay(s, side, c, {}); triggerEffects(s, side, c, 'play', null, placed); fireEvent(s, side, 'cardPlayed', placed); };
                if (op.mode === 'charToHand') {
                    for (const side of [who, opp(who)]) { const pl = s.p[side]; const c = pl.deck.shift(); if (!c) continue; if (c.type === 'Character') pl.hand.push(c); else pl.deck.push(c); }
                } else if (op.mode === 'compass') {   // John Smith's Compass
                    const pl = s.p[who]; const c = pl.deck.shift(); if (c) { if (c.type === 'Character' && (c.cost <= 3 || c.name.startsWith('Pocahontas'))) pl.hand.push(c); else pl.deck.push(c); }
                } else if (op.mode === 'highest') {
                    const rev = [who, opp(who)].map(side => ({ side, c: s.p[side].deck.shift() })).filter(r => r.c);
                    const top = Math.max(...rev.map(r => r.c.cost));
                    for (const r of rev) { if (r.c.cost === top) s.p[r.side].hand.push(r.c); else s.p[r.side].deck.push(r.c); }
                } else if (op.mode === 'playChar') {
                    for (const side of [who, opp(who)]) shuffle(s.p[side].deck, s.rng);
                    for (const side of [who, opp(who)]) { const c = s.p[side].deck.shift(); if (!c) continue; if (c.type === 'Character') enter(side, c); else s.p[side].deck.push(c); }
                } else if (op.mode === 'top3ink' || op.mode === 'top2ink') {   // choix automatique : la 1re carte va à l'encre, la suivante reste dessus, la dernière dessous
                    const pl = s.p[who]; const n = op.mode === 'top3ink' ? 3 : 2; const top = pl.deck.splice(0, n);
                    if (!top.length) break;
                    pl.inkwell.push({ card: top.shift(), ready: false });
                    if (top.length) pl.deck.unshift(top.shift());
                    if (top.length) pl.deck.push(top.shift());
                } else if (op.mode === 'drawBottom') { const pl = s.p[who]; const c = pl.deck.pop(); if (c) pl.hand.push(c);
                } else if (op.mode === 'selfToBottom') { const pl = s.p[who]; if (self) { const k = pl.discard.lastIndexOf(self.card); if (k >= 0) { pl.discard.splice(k, 1); pl.deck.push(self.card); } }
                } else if (op.mode === 'topCharExerted') {   // Simba - King in the Making
                    const pl = s.p[who]; const c = pl.deck.shift(); if (!c) break;
                    if (c.type === 'Character') { const placed = putIntoPlay(s, who, c, { exerted: true }); triggerEffects(s, who, c, 'play', null, placed); fireEvent(s, who, 'cardPlayed', placed); }
                    else pl.deck.push(c);
                } else if (op.mode === 'namedToHand') {   // Charles Muntz : si le dessus est le personnage nommé → main + lore ; sinon il reste dessus
                    const pl = s.p[who]; const c = pl.deck[0];
                    if (c && c.type === 'Character' && c.name === op.named) { pl.hand.push(pl.deck.shift()); addLore(s, who, op.lore); }
                } else if (op.mode === 'selfPlayTop') {   // Dash Parr : jouer la carte du dessus (coûts payés) ; sinon défausse (approximation : coût payé si possible)
                    const pl = s.p[who]; const c = pl.deck[0]; if (!c) break;
                    if (c.cost <= readyInk(pl)) {
                        pl.deck.shift(); payInk(pl, c.cost);
                        if (c.type === 'Action') { fireEvent(s, who, 'actionPlayed', null); triggerEffects(s, who, c, 'play', null); pl.discard.push(c); }
                        else enter(who, c);
                    }
                    else pl.discard.push(pl.deck.shift());
                } else if (op.mode === 'prophetic') {
                    const pl = s.p[who]; shuffle(pl.deck, s.rng);
                    const c = pl.deck.shift(); if (!c) break;
                    if (c.type === 'Action') {
                        if (c.isSong) { pl.songs++; fireEvent(s, who, 'songPlayed', null); fireEvent(s, opp(who), 'oppSongPlayed', null); }
                        fireEvent(s, who, 'actionPlayed', null);
                        triggerEffects(s, who, c, 'play', null);
                        pl.discard.push(c);
                    } else { pl.deck.push(c); const o = s.p[opp(who)]; o.lore = Math.max(0, o.lore - 1); addLore(s, who, 1); }
                }
                break;
            }
            case 'mostDiscard': {   // Search for Clues : le(s) joueur(s) avec le plus de cartes en main défaussent
                const a = s.p[who].hand.length, b = s.p[opp(who)].hand.length;
                if (a >= b) runOps(s, who, [{ op: 'discardOwn', n: op.n }], null, null);
                if (b >= a) runOps(s, who, [{ op: 'oppDiscard', n: op.n }], null, null);
                break;
            }
            case 'discardOwn': {
                const pl = s.p[who];
                lastOk = pl.hand.length > 0;
                for (let k = 0; k < op.n && pl.hand.length; k++) {
                    const score = c => (c.inkable ? 10 : 0) + (c.type === 'Character' ? c.lore * 2 + c.strength : 3) - c.cost * 0.3;
                    const worst = pl.hand.reduce((a, b) => (score(b) < score(a) ? b : a));
                    pl.hand.splice(pl.hand.indexOf(worst), 1);
                    pl.discard.push(worst); discardTrig(s, who, worst);
                }
                break;
            }
            case 'recur': {
                const pl = s.p[who];
                const ok = c => (!op.singerOnly || c.singer != null) && (!op.playedThis || (pl.songCards || []).includes(c)) && (op.kind === 'card' || (op.kind === 'song' ? c.isSong : c.type.toLowerCase() === op.kind)) && (!op.trait || (c.traits || []).includes(op.trait)) && (!op.named || c.name === op.named) && (op.maxCost == null || c.cost <= op.maxCost) && (!op.minStat || c[op.minStat.stat] >= op.minStat.n);
                const cands = pl.discard.filter(ok).sort((a, b) => (b.cost + b.lore) - (a.cost + a.lore));
                lastOk = cands.length > 0;
                s.lastRecurred = cands[0] || null;
                if (cands.length) { const got = pl.discard.splice(pl.discard.lastIndexOf(cands[0]), 1)[0]; if (op.toDeckTop) pl.deck.unshift(got); else pl.hand.push(got); leftDiscard(s, who); }
                break;
            }
            case 'restrict': {
                let found = null;
                if (op.ref === 'last') found = lastTarget;
                else {
                    if (targetId != null) { found = findAny(s, targetId); if (found && !specCandidates(s, who, op.target).includes(found.inst)) found = null; }
                    if (!found) { const auto = autoTarget(s, who, { ...op, op: 'exert' }); if (auto) found = { inst: auto, side: s.p[0].play.includes(auto) ? 0 : 1 }; }
                }
                if (!found) break;
                const slot = op.duration === 'next' ? 'ext' : 'tmp';
                const cur = found.inst[slot] || (slot === 'ext' ? { until: who } : {});
                cur.cant = { ...(cur.cant || {}), [op.what]: true };
                found.inst[slot] = cur;
                break;
            }
            case 'tutor': {   // recherche dans tout le deck : meilleure carte correspondante en main, puis mélange
                const pl = s.p[who];
                const pool = pl.deck.filter(c => (!op.kind || (op.kind === 'song' ? c.isSong : c.type.toLowerCase() === op.kind)) && (!op.trait || (c.traits || []).includes(op.trait)));
                if (pool.length) { const best = pool.reduce((a, b) => ((b.lore + b.strength + b.cost) > (a.lore + a.strength + a.cost) ? b : a)); pl.deck.splice(pl.deck.indexOf(best), 1); pl.hand.push(best); }
                lastOk = pool.length > 0;
                shuffle(pl.deck, s.rng);
                break;
            }
            case 'discardToInk': {   // Kida : chaque joueur encre jusqu'à N cartes de sa défausse (exercées)
                for (const side of [who, opp(who)]) {
                    const pl = s.p[side];
                    for (let k = 0; k < op.n && pl.discard.length; k++) { pl.inkwell.push({ card: pl.discard.shift(), ready: false }); leftDiscard(s, side); }
                }
                break;
            }
            case 'rampOwnerOfLast': {   // Clarabelle : le propriétaire de la carte bannie encre la carte du dessus de son deck
                if (!lastTarget) break;
                const pl = s.p[lastTarget.side];
                if (pl.deck.length) pl.inkwell.push({ card: pl.deck.shift(), ready: false });
                break;
            }
            case 'oppReadyLimit': {   // Marshmallow : l'adversaire ne peut redresser qu'un seul personnage (le plus fort, par hypothèse)
                const chars = s.p[opp(who)].play.filter(isCharacter).sort((a, b) => strengthOf(b) - strengthOf(a));
                for (const t of chars.slice(1)) { const cur = t.ext || { until: who }; cur.cant = { ...(cur.cant || {}), ready: true }; t.ext = cur; }
                break;
            }
            case 'handToInkDraw': {   // Cinderella - Dream Come True : encre la carte inkable la moins utile de la main pour piocher
                const pl = s.p[who];
                const c = pl.hand.filter(h => h.inkable).sort((a, b) => (a.lore + a.strength + a.cost) - (b.lore + b.strength + b.cost))[0];
                if (!c) { lastOk = false; break; }
                pl.hand.splice(pl.hand.indexOf(c), 1); pl.inkwell.push({ card: c, ready: true }); draw(s, who, 1);
                break;
            }
            case 'banishTotal': {   // Leviathan : bannit des personnages adverses (les plus forts d'abord) dont la force totale ≤ max
                let left = op.max;
                for (const t of s.p[opp(who)].play.filter(i => isCharacter(i) && !kw(i, 'ward') && !kw(i, 'vanish')).sort((a, b) => strengthOf(b) - strengthOf(a))) {
                    if (strengthOf(t) <= left) { left -= strengthOf(t); banish(s, opp(who), t); }
                }
                break;
            }
            case 'locBottomLore': {   // Goldie O'Gilt : un lieu de la défausse adverse va au fond de son deck → +1 lore
                const o = s.p[opp(who)]; const k = o.discard.findIndex(c => c.type === 'Location');
                if (k < 0) { lastOk = false; break; }
                o.deck.push(o.discard.splice(k, 1)[0]); addLore(s, who, 1);
                break;
            }
            case 'ccrLastIfTrait': if (lastTarget && hasTrI(lastTarget.inst, op.trait)) { const cur = lastTarget.inst.tmp || (lastTarget.inst.tmp = {}); cur.ccr = { trait: null }; } break;
            case 'oppDiscardOrDrop': {   // Shere Khan : l'adversaire défausse s'il a une carte (choix qui minimise sa perte), sinon j'obtiens 1 ink drop
                if (s.p[opp(who)].hand.length) runOps(s, who, [{ op: 'oppDiscard', n: 1 }], null, null);
                else gainDrops(s, who, 1);
                break;
            }
            case 'moveEachDamageToOpp': {   // Morgana Macawber : 1 dégât de chaque autre personnage vers un adverse (celui qu'on peut achever)
                const targets = effectTargets(s, who);
                const all = s.p[0].play.concat(s.p[1].play).filter(isCharacter);
                const cnt = t => all.filter(i => i !== t && i !== self && i.damage > 0).length;
                const t = targets.slice().sort((a, b) => (willpowerOf(b) - b.damage <= cnt(b) ? 1 : 0) - (willpowerOf(a) - a.damage <= cnt(a) ? 1 : 0) || cnt(b) - cnt(a))[0];
                if (!t) { lastOk = false; break; }
                let n = 0;
                for (const i of all) if (i !== t && i !== self && i.damage > 0) { i.damage -= 1; n++; }
                if (n) damage(s, opp(who), t, n, true);
                lastOk = n > 0;
                break;
            }
            case 'moveDamageToOpp': {   // Goliath - Transformed Warrior : déplace jusqu'à N dégâts de ce personnage vers un adverse (celui qu'on peut achever d'abord)
                if (!self || !(self.damage > 0) || self.damage < (op.min || 0)) { lastOk = false; break; }
                const n = Math.min(op.n, self.damage);
                const targets = effectTargets(s, who);
                const t = targets.filter(i => willpowerOf(i) - i.damage <= n).sort((a, b) => strengthOf(b) - strengthOf(a))[0] || targets.sort((a, b) => strengthOf(b) - strengthOf(a))[0];
                if (!t) { lastOk = false; break; }
                self.damage -= n; damage(s, opp(who), t, n, true);
                break;
            }
            case 'millDamageItems': {   // Quackerjack : met N cartes en défausse ; 1 dégât par objet milled sur le personnage adverse le plus fort
                const pl = s.p[who]; let items = 0;
                for (let k = 0; k < op.n && pl.deck.length; k++) { const c = pl.deck.shift(); if (c.type === 'Item') items++; pl.discard.push(c); }
                if (pl.discard.length) fireEvent(s, who, 'milled', null);
                const t = effectTargets(s, who).sort((a, b) => strengthOf(b) - strengthOf(a))[0];
                if (items && t) damage(s, opp(who), t, items * op.dmg);
                break;
            }
            case 'drawSubjUnder': { const sub = s.evSubject; if (sub && sub.under > 0) draw(s, who, sub.under); break; }   // Donald Duck - Fred Honeywell
            case 'underTransfer': {   // Mickey - Bob Cratchit : les cartes dessous passent sous un autre personnage (le plus avancé en cartes dessous)
                if (!self || !(self.under > 0)) { lastOk = false; break; }
                const dest = s.p[who].play.filter(i => i !== self && (isCharacter(i) || isLocation(i))).sort((a, b) => (b.under || 0) - (a.under || 0))[0];
                if (!dest) { lastOk = false; break; }
                dest.underCards = (dest.underCards || []).concat(self.underCards || []); dest.under = (dest.under || 0) + self.under;
                self.underCards = []; self.under = 0;
                break;
            }
            case 'underEachWard': {   // Scrooge McDuck - Reformed Ebenezer
                const pl = s.p[who]; let any = false;
                for (const t of pl.play.filter(i => isCharacter(i) && i !== self)) {
                    if (!pl.deck.length) break;
                    t.underCards = (t.underCards || []).concat([pl.deck.shift()]); t.under = (t.under || 0) + 1; any = true;
                    const cur = t.ext || { until: who }; cur.kw = { ...(cur.kw || {}), ward: true }; t.ext = cur;
                    pl.putUnder = (pl.putUnder || 0) + 1; fireEvent(s, who, 'putUnder', t);
                }
                lastOk = any;
                break;
            }
            case 'selfUnderBoost': {   // Roo - Little Helper : se glisse sous un personnage/lieu avec Boost
                const pl = s.p[who];
                const dest = pl.play.filter(i => i !== self && i.card.boost && (isCharacter(i) || isLocation(i))).sort((a, b) => (b.under || 0) - (a.under || 0))[0];
                if (!self || !dest || !pl.play.includes(self)) { lastOk = false; break; }
                pl.play.splice(pl.play.indexOf(self), 1);
                dest.underCards = (dest.underCards || []).concat([self.card]); dest.under = (dest.under || 0) + 1;
                pl.putUnder = (pl.putUnder || 0) + 1; fireEvent(s, who, 'putUnder', dest);
                break;
            }
            case 'inkSubj': {   // Motunui : le personnage banni (dans le lieu) est encré exercé par son contrôleur
                const sub = s.evSubject; if (!sub) break;
                for (const side of [0, 1]) { const d = s.p[side].discard; const k = d.lastIndexOf(sub.card); if (k >= 0) { d.splice(k, 1); s.p[who].inkwell.push({ card: sub.card, ready: false }); break; } }
                break;
            }
            case 'underToHandBanishSelf': {   // Graveyard of Christmas Future : reprend les cartes dessous (si ≥ 1) puis bannit le lieu
                if (!self || !(self.under > 0)) { lastOk = false; break; }
                s.p[who].hand.push(...(self.underCards || [])); self.underCards = []; self.under = 0;
                banish(s, who, self);
                break;
            }
            case 'drawAtLocLore': { const loc = self && self.at != null ? s.p[who].play.find(i => i.id === self.at) : null; if (loc) draw(s, who, loc.card.lore); break; }
            case 'moveOtherToSelfLoc': {   // Goofy - Set for Adventure
                const pl = s.p[who];
                const ch = pl.play.filter(i => isCharacter(i) && i !== self && self && i.at !== self.at).sort((a, b) => strengthOf(b) - strengthOf(a))[0];
                if (!ch || !self || self.at == null) { lastOk = false; break; }
                ch.at = self.at; fireEvent(s, who, 'charMoved', ch);
                break;
            }
            case 'moveToPlayedLoc': {   // Carl Fredricksen - On the Move : déplace ce personnage (et 1 autre) vers le lieu qui vient d'être joué
                const loc = s.evSubject; const pl = s.p[who];
                if (!loc || !self || !isLocation(loc)) { lastOk = false; break; }
                const moved = [self];
                const other = pl.play.filter(i => isCharacter(i) && i !== self && i.at !== loc.id).sort((a, b) => strengthOf(b) - strengthOf(a))[0];
                if (other && op.others) moved.push(other);
                for (const m of moved) { m.at = loc.id; fireEvent(s, who, 'charMoved', m); }
                break;
            }
            case 'moveFromHere': {   // Carl's House : un personnage présent ici part vers un autre de vos lieux
                const pl = s.p[who];
                const dest = pl.play.filter(i => isLocation(i) && i !== self).sort((a, b) => b.card.lore - a.card.lore)[0];
                const ch = self && dest ? pl.play.filter(i => isCharacter(i) && i.at === self.id).sort((a, b) => strengthOf(b) - strengthOf(a))[0] : null;
                if (!ch) { lastOk = false; break; }
                ch.at = dest.id; fireEvent(s, who, 'charMoved', ch);
                break;
            }
            case 'discardOrBanishSelf': {   // Containment Unit : défausse une carte si possible, sinon bannit l'objet
                if (s.p[who].hand.length) runOps(s, who, [{ op: 'discardOwn', n: 1 }], null, null);
                else if (self) banish(s, who, self);
                break;
            }
            case 'chDmgSplash': {   // Wasabi / Mulan - Elite Archer : dégâts supplémentaires sur d'autres personnages adverses (les plus fragiles d'abord)
                const amount = op.mode === 'strength' ? (self ? strengthOf(self) : 0) : (s.chDmgAmount || 0);
                const foes = effectTargets(s, who).filter(i => i !== s.chDmgDef).sort((a, b) => (willpowerOf(a) - a.damage) - (willpowerOf(b) - b.damage));
                for (const t of foes.slice(0, op.count)) damage(s, opp(who), t, amount, true);
                break;
            }
            case 'chooserDiscard': { if (s.chooser != null) runOps(s, s.chooser, [{ op: 'discardOwn', n: 1 }], null, null); break; }   // Flynn Rider : le joueur qui a choisi défausse
            case 'damageSelf': { if (self) damage(s, who, self, op.n, true); break; }
            case 'search': {
                const pl = s.p[who];
                const top = pl.deck.splice(0, op.n);
                const wanted = c => !op.kind || (op.kind === 'song' ? c.isSong : c.type.toLowerCase() === op.kind);
                const pool = top.filter(wanted);
                if (pool.length) {
                    const best = pool.reduce((a, b) => ((b.lore + b.strength + b.cost) > (a.lore + a.strength + a.cost) ? b : a));
                    top.splice(top.indexOf(best), 1);
                    pl.hand.push(best);
                }
                pl.deck.push(...top); // le reste au fond du deck
                break;
            }
            case 'playFree': {
                const pl = s.p[who];
                const zone = op.from === 'discard' ? pl.discard : pl.hand;
                const ok = c => (op.kind === 'card' ? c.type !== 'Action' : op.kind === 'song' ? c.isSong : c.type.toLowerCase() === op.kind) && c.cost <= op.maxCost && (!op.trait || (c.traits || []).includes(op.trait)) && (!op.sameAsLast || (lastTarget && lastTarget.inst.card.name === c.name));
                const maxC = op.maxCostSac != null ? (s.sacCost || 0) + op.maxCostSac : op.maxCostFromLast ? (lastTarget ? lastTarget.inst.card.cost : -1) : op.maxCost;
                const cand = zone.filter(c => ok(c) && c.cost <= maxC).sort((a, b) => b.cost - a.cost)[0];
                lastOk = !!cand;
                if (cand) {
                    zone.splice(zone.indexOf(cand), 1);
                    if (op.from === 'discard') leftDiscard(s, who);
                    if (cand.type === 'Action') {   // action jouée gratuitement : ses effets, puis défausse (ou fond du deck)
                        if (cand.isSong) { s.p[who].songs++; fireEvent(s, who, 'songPlayed', null); fireEvent(s, opp(who), 'oppSongPlayed', null); }
                        fireEvent(s, who, 'actionPlayed', null);
                        triggerEffects(s, who, cand, 'play', null);
                        if (op.thenBottom) s.p[who].deck.push(cand); else s.p[who].discard.push(cand);
                        break;
                    }
                    const placed = putIntoPlay(s, who, cand, {});
                    if (op.rush) placed.tmp = { ...(placed.tmp || {}), kw: { ...(placed.tmp?.kw || {}), rush: true } };
                    if (op.banishEnd) placed.banishEnd = true;   // Mystical Inkcaster
                    triggerEffects(s, who, cand, 'play', null, placed);
                    fireEvent(s, who, 'cardPlayed', placed);
                }
                break;
            }
            case 'moveDamageSelf': {
                if (!self) break;
                const src = s.p[who].play.filter(i => isCharacter(i) && i !== self && i.damage > 0).sort((a, b) => b.damage - a.damage)[0];
                if (!src) { lastOk = false; break; }
                const room = Math.max(0, willpowerOf(self) - self.damage - 1);   // jamais jusqu'à la mort de ce personnage
                const n = Math.min(op.n, src.damage, room);
                if (n <= 0) break;
                src.damage -= n; self.damage += n;
                break;
            }
            case 'moveDamage': {
                const all = s.p[0].play.concat(s.p[1].play).filter(isCharacter);
                const src = all.filter(i => i.damage > 0).sort((a, b) => (s.p[who].play.includes(b) ? 1 : 0) - (s.p[who].play.includes(a) ? 1 : 0) || b.damage - a.damage)[0];
                const targets = s.p[opp(who)].play.filter(isCharacter);
                if (!src || !targets.length) { lastOk = false; break; }
                const n = Math.min(op.n, src.damage);
                const dst = targets.slice().sort((a, b) => ((willpowerOf(b) - b.damage <= n) - (willpowerOf(a) - a.damage <= n)) || targetWorth(b) - targetWorth(a))[0];
                const side = s.p[who].play.includes(src) ? who : opp(who);
                src.damage -= n;
                damage(s, opp(who), dst, n, true);
                break;
            }
            case 'banishAll': {
                const sides = op.side === 'opp' ? [opp(who)] : [0, 1];
                for (const sd of sides) for (const t of s.p[sd].play.slice()) {
                    if (op.kind ? t.card.type.toLowerCase() !== op.kind : !isCharacter(t)) continue;
                    if (op.damaged && !(t.damage > 0)) continue;
                    if (op.maxStr != null && strengthOf(t) > (op.maxStr === 'self' ? (self ? strengthOf(self) : 0) : op.maxStr)) continue;
                    if (op.maxStr === 'self' && t === self) continue;
                    banish(s, sd, t);
                }
                break;
            }
            case 'moveFree': {
                const pl = s.p[who];
                const locs = pl.play.filter(isLocation).sort((x, y) => (y.card.lore || 0) - (x.card.lore || 0) || (y.card.willpower || 0) - (x.card.willpower || 0));
                if (!locs.length) break;
                const chars = pl.play.filter(isCharacter);
                const pool = op.mover === 'self' ? (self && isCharacter(self) ? [self] : [])
                    : op.mover === 'selfAnd' ? (self ? [self] : []).concat(chars.filter(i => i !== self).sort((x, y) => loreOf(y) - loreOf(x)).slice(0, op.n))
                    : chars.slice().sort((x, y) => loreOf(y) - loreOf(x));
                const loc = locs.find(l => pool.some(i => i.at !== l.id));
                if (!loc) break;
                let moved = 0;
                for (const i of pool) {
                    if (i.at === loc.id) continue;
                    if (op.mover === 'chosen' && moved >= op.n) break;
                    i.at = loc.id; moved++;
                    if (op.mover === 'selfAnd' && i !== self) s.movedOther = i;
                    triggerEffects(s, who, i.card, 'selfMoved', null, i);
                    triggerEffects(s, who, loc.card, 'moveHere', null, loc);
                    fireEvent(s, who, 'charMoved', i);
                }
                break;
            }
            case 'shuffleSelfIn': if (self && s.p[who].play.includes(self)) { const pl = s.p[who]; pl.play.splice(pl.play.indexOf(self), 1); const d = pl.deck; d.splice(Math.floor(s.rng() * (d.length + 1)), 0, self.card); } break;
            case 'noChDamage': s.chNoDmg = true; break;
            case 'gatherDamage': {
                if (!lastTarget) break;
                const dst = lastTarget.inst; let sum = 0;
                for (const sd of [0, 1]) for (const i of s.p[sd].play) if (isCharacter(i) && i !== dst && i.damage > 0) { sum += i.damage; i.damage = 0; }
                if (sum) { dst.damage += sum; if (dst.damage >= willpowerOf(dst)) banish(s, lastTarget.side, dst); }
                break;
            }
            case 'banishSame': {
                if (!lastTarget) break;
                const nm = lastTarget.inst.card.name, ty = lastTarget.inst.card.type;
                for (const sd of [0, 1]) for (const i of s.p[sd].play.slice()) if (i.card.name === nm && (i.card.type === 'Item' || i.card.type === 'Location') && i !== lastTarget.inst) banish(s, sd, i);
                break;
            }
            case 'exertInk': for (const c of s.p[who].inkwell) c.ready = false; break;
            case 'healSubj': { const sub = s.evSubject; if (sub) { const had = sub.damage; sub.damage = Math.max(0, sub.damage - op.n); if (had > sub.damage) s.p[who].healed = (s.p[who].healed || 0) + 1; } break; }
            case 'grantSubj': { const sub = s.evSubject; if (sub) { const slot = op.duration === 'next' ? 'ext' : 'tmp'; const cur = sub[slot] || (slot === 'ext' ? { until: who } : {}); cur.kw = { ...(cur.kw || {}), [op.kw]: true }; sub[slot] = cur; } break; }
            case 'damageSubj': { const sub = s.evSubject; if (sub) damage(s, s.p[0].play.includes(sub) ? 0 : 1, sub, op.n); break; }
            case 'loreUnlessPay': { const o = s.p[opp(who)]; if (readyInk(o) >= op.cost) payInk(o, op.cost); else addLore(s, who, op.n); break; }   // l'adversaire paie s'il le peut
            case 'buffMoved': { const o = s.movedOther; if (o) { const cur = o.tmp || (o.tmp = {}); if (op.strength) cur.strength = (cur.strength || 0) + op.strength; if (op.lore) cur.lore = (cur.lore || 0) + op.lore; } s.movedOther = null; break; }
            case 'exertSubj': if (s.evSubject) s.evSubject.exerted = true; break;
            case 'loreBoth': addLore(s, 0, op.n); addLore(s, 1, op.n); break;
            case 'drawUntilBoth': for (let sd = 0; sd < 2; sd++) { const need = op.n - s.p[sd].hand.length; if (need > 0) draw(s, sd, need); } break;
            case 'shuffleCharsIn': for (let sd = 0; sd < 2; sd++) { const pl2 = s.p[sd]; const chars = pl2.discard.filter(c => c.type === 'Character'); pl2.discard = pl2.discard.filter(c => c.type !== 'Character'); pl2.deck.push(...chars); shuffle(pl2.deck, s.rng); } break;
            case 'drawOwner': draw(s, lastTarget ? lastTarget.side : who, op.n); break;
            case 'tmpFx': if (lastTarget) lastTarget.inst.fx = [...(lastTarget.inst.fx || []), { trigger: op.trigger, ops: op.ops, once: !!op.once }]; break;
            case 'plFx': s.p[who].fx = [...(s.p[who].fx || []), { trigger: op.trigger, ops: op.ops }]; break;
            case 'grantFxAll': for (const i of s.p[who].play) if (isCharacter(i) && (!op.trait || hasTrI(i, op.trait))) i.fx = [...(i.fx || []), { trigger: op.trigger, ops: op.ops, once: false }]; break;
            case 'oppDraw': draw(s, opp(who), op.n); break;
            case 'drawToMatch': { const need = s.p[opp(who)].hand.length - s.p[who].hand.length; if (need > 0) draw(s, who, need); break; }
            case 'banishDef': if (s.chDef && s.p[opp(who)].play.includes(s.chDef)) { banish(s, opp(who), s.chDef); s.chNoDmgAll = true; } break;
            case 'exertSelf': if (self) self.exerted = true; break;
            case 'exertAll': for (const t of s.p[op.side === 'own' ? who : opp(who)].play.filter(isCharacter)) if ((op.maxStr == null || strengthOf(t) <= op.maxStr) && !(op.notNamed && t.card.name === op.notNamed)) t.exerted = true; break;
            case 'oppDamageOne': {
                // L'adversaire choisit : il minimise sa perte (un personnage qui survit, le moins cher)
                const cs = s.p[opp(who)].play.filter(isCharacter);
                if (!cs.length) break;
                const survives = cs.filter(c => willpowerOf(c) - (c.damage || 0) > op.n);
                const pool = survives.length ? survives : cs;
                pool.sort((a, b) => a.card.cost - b.card.cost);
                damage(s, opp(who), pool[0], op.n);
                break;
            }
            case 'damageOwn': for (const t of s.p[who].play.filter(i => isCharacter(i) && i !== self)) damage(s, who, t, op.n); break;
            case 'oppRamp': { const o = s.p[opp(who)]; for (let k = 0; k < op.n && o.deck.length; k++) o.inkwell.push({ card: o.deck.shift(), ready: false }); break; }
            case 'noop': break;
            case 'oppDiscardPerUnder': {
                const o = s.p[opp(who)]; const n = self ? (self.under || 0) : 0;
                for (let k = 0; k < n && o.hand.length; k++) { const w = o.hand.slice().sort((x, y) => (x.cost + x.lore + (x.inkable ? 0 : 3)) - (y.cost + y.lore + (y.inkable ? 0 : 3)))[0]; o.hand.splice(o.hand.indexOf(w), 1); o.discard.push(w); }
                break;
            }
            case 'oppDiscardNonChar': { const o = s.p[opp(who)]; const keep = []; for (const c of o.hand) { if (c.type === 'Character') keep.push(c); else o.discard.push(c); } o.hand = keep; break; }
            case 'clearUnder': {
                const found = targetId != null ? findAny(s, targetId) : null;
                const t = found?.inst || (() => { const a = autoTarget(s, who, { ...op, op: 'exert' }); return a; })();
                if (!t) { lastOk = false; break; }
                const owner = s.p[0].play.includes(t) ? s.p[0] : s.p[1];
                if (t.underCards && t.underCards.length) { owner.deck.push(...t.underCards); t.underCards = []; }
                t.under = 0;
                break;
            }
            case 'underToInk': { const pl = s.p[who]; for (const t of pl.play) { if (t.underCards && t.underCards.length) { for (const c of t.underCards) pl.inkwell.push({ card: c, ready: false }); t.underCards = []; t.under = 0; } } break; }
            case 'colorsOfWind': {
                const cols = new Set();
                for (const pl of s.p) { const top = pl.deck[0]; if (top) for (const k of (top.color || '').split('-')) if (k) cols.add(k); }
                if (cols.size) draw(s, who, cols.size);
                break;
            }
            case 'pocoLoco': {
                const mine = s.p[who].play.filter(isCharacter).sort((x, y) => targetWorth(x) - targetWorth(y));
                const cheap = mine.filter(i => i.card.cost <= 3)[0];
                const other = mine.filter(i => i !== cheap)[0];
                if (!cheap || !other) { lastOk = false; break; }
                for (const t of [cheap, other]) { t.bouncing = true; banish(s, who, t); const dd = s.p[who].discard; dd.splice(dd.length - t.stack.length, t.stack.length); s.p[who].hand.push(t.card); }
                break;
            }
            case 'oneAndOnly': {
                const all = s.p.flatMap((pl, side) => pl.play.filter(isCharacter).map(i => ({ i, side })));
                const names = [...new Set(all.map(x => x.i.card.name))];
                let best = null;
                for (const nm of names) {
                    const group = all.filter(x => x.i.card.name === nm);
                    const keepOpts = group.map(k => ({ keep: k, lost: group.filter(x => x !== k) }));
                    for (const o of keepOpts) {
                        const val = o.lost.reduce((a, x) => a + (x.side === who ? -targetWorth(x.i) : targetWorth(x.i)), 0);
                        if (!best || val > best.val) best = { val, lost: o.lost };
                    }
                }
                if (!best || best.val <= 0) { lastOk = false; break; }
                for (const x of best.lost) if (s.p[x.side].play.includes(x.i)) banish(s, x.side, x.i);
                break;
            }
            case 'eachInkTwo': {
                for (const pl of s.p) {
                    const list = pl.play.filter(isCharacter).sort((x, y) => targetWorth(x) - targetWorth(y)).slice(0, 2);
                    for (const t of list) { t.bouncing = true; const side = s.p[0] === pl ? 0 : 1; banish(s, side, t); const dd = pl.discard; dd.splice(dd.length - t.stack.length, t.stack.length); pl.inkwell.push({ card: t.card, ready: false }); }
                }
                break;
            }
            case 'chooseBound': {
                const pl = s.p[who];
                if (op.kind === 'anyChar') { const foe = effectTargets(s, who).sort((a, b) => strengthOf(b) - strengthOf(a))[0]; if (foe && self) self.boundId = foe.id; else lastOk = false; break; }   // Containment Unit : le plus fort personnage adverse
                const list = pl.play.filter(i => op.kind === 'location' ? isLocation(i) : isCharacter(i));
                const best = list.slice().sort((x, y) => (op.kind === 'location' ? 0 : (y.card.lore + y.card.willpower / 4) - (x.card.lore + x.card.willpower / 4)))[0];
                if (best && self) self.boundId = best.id; else lastOk = false;
                break;
            }
            case 'ifSang': if (s.singers && s.singers.length) runOps(s, who, op.ops, targetId, self, lastTarget); break;
            case 'readySingers': {
                if (s.singers && s.singers.length >= op.min) for (const sid of s.singers) { const g = findInst(s, who, sid); if (g) { g.exerted = false; g.tmp = { ...(g.tmp || {}), cant: { ...(g.tmp?.cant || {}), quest: true } }; } }
                break;
            }
            case 'buffLastIfUnder': if (lastTarget && lastTarget.inst.under > 0) { const slot = op.duration === 'next' ? 'ext' : 'tmp'; const cur = lastTarget.inst[slot] || (lastTarget.inst[slot] = slot === 'ext' ? { until: who } : {}); cur.resist = (cur.resist || 0) + op.resist; } break;
            case 'drawBanishedUnder': if (lastTarget && s.p[lastTarget.side] === s.p[who]) draw(s, who, lastTarget.inst.under > 0 ? op.nUnder : op.n); break;
            case 'playRecurredIfNamed': {
                const c = s.lastRecurred; const pl = s.p[who];
                if (c && c.name === op.named && pl.hand.includes(c)) { pl.hand.splice(pl.hand.indexOf(c), 1); const placed = putIntoPlay(s, who, c, {}); triggerEffects(s, who, c, 'play', null, placed); fireEvent(s, who, 'cardPlayed', placed); }
                break;
            }
            case 'drawIfLastTrait': if (lastTarget && hasTrI(lastTarget.inst, op.trait)) draw(s, who, op.n); break;
            case 'drawLastLore': if (lastTarget) draw(s, who, lastTarget.inst.card.lore + (lastTarget.inst.st?.lore || 0)); break;
            case 'rampLastOwner': if (lastTarget) { const pl2 = s.p[lastTarget.side]; if (pl2.deck.length) pl2.inkwell.push({ card: pl2.deck.shift(), ready: true }); } break;
            case 'underToHand': if (self && self.under) { s.p[who].hand.push(...(self.underCards || [])); self.underCards = []; self.under = 0; } break;
            case 'drawPerInk': { const cs = new Set(); for (const c of s.p[who].play) if (c.card.type === 'Character') for (const k of (c.card.color || '').split('-')) if (k) cs.add(k); if (cs.size) draw(s, who, cs.size); break; }
            case 'healSpread': {
                let left = op.n, total = 0;
                for (const t of s.p[who].play.filter(i => isCharacter(i) && i.damage > 0).sort((x, y) => y.damage - x.damage)) { const d = Math.min(left, t.damage); t.damage -= d; left -= d; total += d; if (!left) break; }
                s.removed = total; lastOk = total > 0; if (total) s.p[who].healed = (s.p[who].healed || 0) + total;
                break;
            }
            case 'noop': break;
            case 'drawPerUnder': if (self && self.under) draw(s, who, self.under); break;
            case 'readySubj': { const sub = s.evSubject; if (sub) { sub.exerted = false; const cur = sub.tmp || (sub.tmp = {}); cur.cant = { ...(cur.cant || {}), ...(op.cant || {}) }; } break; }
            case 'readySelf': if (self) { self.exerted = false; if (op.noQuest) { const cur = self.tmp || (self.tmp = {}); cur.cant = { ...(cur.cant || {}), quest: true }; } } break;
            case 'selfToInk': {
                const pl = s.p[who];
                const idx = self ? pl.discard.lastIndexOf(self.card) : -1;
                if (idx >= 0) pl.inkwell.push({ card: pl.discard.splice(idx, 1)[0], ready: false }); else lastOk = false;
                break;
            }
            case 'inkReadyAll': for (const i of s.p[who].inkwell) i.ready = true; break;
            case 'lockOpp': { const o = s.p[opp(who)]; o.lock = { actions: true, items: !!op.items, until: who }; break; }
            case 'discardHand': { const pl = s.p[who]; pl.discard.push(...pl.hand); pl.hand = []; break; }
            case 'inkExertAll': for (const i of s.p[who].inkwell) i.ready = false; break;
            case 'loseLoreSelf': s.p[who].lore = Math.max(0, s.p[who].lore - op.n); break;
            case 'readyOthers': for (const i of s.p[who].play.filter(x => isCharacter(x) && x !== self && (!op.trait || hasTrI(x, op.trait)))) { i.exerted = false; if (op.noQuest) { const cur = i.tmp || (i.tmp = {}); cur.cant = { ...(cur.cant || {}), quest: true }; } } break;
            case 'discardRandom': { const pl = s.p[who]; if (pl.hand.length) { const k = Math.floor(s.rng() * pl.hand.length); pl.discard.push(pl.hand.splice(k, 1)[0]); } break; }
            case 'sacrificeThen': {
                const v = s.p[who].play.filter(i => isCharacter(i) && i !== self).sort((x, y) => targetWorth(x) - targetWorth(y))[0];
                if (!v) { lastOk = false; break; }
                banish(s, who, v);
                runOps(s, who, op.ops, targetId, self, lastIn);
                break;
            }
            case 'putUnder': {
                const pl = s.p[who];
                const targets = op.subj ? (s.evSubject ? [s.evSubject] : []) : op.boost ? pl.play.filter(i => i.card.boost && (isCharacter(i) || isLocation(i))) : (self ? [self] : []);
                if (!targets.length || !pl.deck.length) { lastOk = false; break; }
                const t = targets.slice().sort((a, b) => (b.under || 0) - (a.under || 0))[0];
                t.underCards = (t.underCards || []).concat([pl.deck.shift()]);
                t.under = (t.under || 0) + 1;
                pl.putUnder = (pl.putUnder || 0) + 1;
                fireEvent(s, who, 'putUnder', t);
                break;
            }
            case 'loreSelfStrength': if (self) addLore(s, who, Math.min(op.max, strengthOf(self))); break;
            case 'moveOwnToLoc': {   // Touch the Sky : un personnage (le plus fort sans lieu) rejoint le meilleur lieu, pioche = ◊ du lieu
                const pl = s.p[who];
                const locs = pl.play.filter(isLocation).sort((a, b) => b.card.lore - a.card.lore);
                const ch = pl.play.filter(i => isCharacter(i) && !i.at).sort((a, b) => strengthOf(b) - strengthOf(a))[0];
                if (!locs.length || !ch) { lastOk = false; break; }
                ch.at = locs[0].id; fireEvent(s, who, 'charMoved', ch);
                if (op.draw) draw(s, who, locs[0].card.lore);
                break;
            }
            case 'moveSelf': {
                const locs = s.p[who].play.filter(i => isLocation(i) && i.id !== self?.at && (!op.namePrefix || i.card.name.startsWith(op.namePrefix))).sort((a, b) => b.card.lore - a.card.lore);
                if (self && locs.length) { self.at = locs[0].id; fireEvent(s, who, 'charMoved', self); } else lastOk = false;
                break;
            }
            case 'mill': { const pl = s.p[who]; let n = 0; const got = []; for (let k = 0; k < op.n && pl.deck.length; k++) { const c = pl.deck.shift(); pl.discard.push(c); got.push(c); n++; } if (n) fireEvent(s, who, 'milled', null);
                for (const c of got) if (c.millPlay && pl.discard.includes(c) && pl.play.some(i => i.card.type === 'Item' && i.card.name === c.millPlay.item)) { pl.discard.splice(pl.discard.indexOf(c), 1); leftDiscard(s, who); const placed = putIntoPlay(s, who, c, {}); triggerEffects(s, who, c, 'play', null, placed); fireEvent(s, who, 'cardPlayed', placed); }   // The Torn Corner
                break; }
            case 'banishChallenger': { const a = s.challengeAttacker; if (a) { const side = s.p[0].play.includes(a) ? 0 : s.p[1].play.includes(a) ? 1 : -1; if (side >= 0) banish(s, side, a); } break; }
            case 'oppDiscardBottom': {
                // « chosen player » : on cible la défausse adverse (empêche ses récupérations), la meilleure carte d'abord
                const o = s.p[opp(who)];
                for (let k = 0; k < op.n && o.discard.length; k++) {
                    const best = o.discard.reduce((a, b) => ((b.cost + b.lore) > (a.cost + a.lore) ? b : a));
                    o.discard.splice(o.discard.indexOf(best), 1); o.deck.push(best);
                }
                break;
            }
            case 'bottomAll': {
                const o = opp(who);
                for (const t of s.p[o].play.filter(i => isCharacter(i) && strengthOf(i) <= op.maxStr)) { banish(s, o, t); const d = s.p[o].discard; d.splice(d.length - t.stack.length, t.stack.length); s.p[o].deck.push(t.card); }
                break;
            }
            case 'inkAll': {
                for (const sd of [0, 1]) for (const t of s.p[sd].play.filter(i => isCharacter(i) && i.card.cost <= op.maxCost)) { banish(s, sd, t); const d = s.p[sd].discard; d.splice(d.length - t.stack.length, t.stack.length); s.p[sd].inkwell.push({ card: t.card, ready: false }); }
                break;
            }
            case 'playUnderChars': {
                const pl = s.p[who];
                for (const c of (self ? self.stack.slice(0, -1) : []).filter(c => c.type === 'Character')) {
                    const i = pl.discard.lastIndexOf(c);
                    if (i < 0) continue;
                    pl.discard.splice(i, 1);
                    const placed = putIntoPlay(s, who, c, {});
                    triggerEffects(s, who, c, 'play', null, placed);
                    fireEvent(s, who, 'cardPlayed', placed);
                }
                break;
            }
            case 'discardOrBanishSelf': {
                // Choix : on défausse la carte la moins utile si on en a une, sinon on bannit
                const pl = s.p[who];
                if (pl.hand.length) { const w = pl.hand.slice().sort((a, b) => (a.cost + a.lore + (a.inkable ? 0 : 3)) - (b.cost + b.lore + (b.inkable ? 0 : 3)))[0]; pl.hand.splice(pl.hand.indexOf(w), 1); pl.discard.push(w); discardTrig(s, who, w); }
                else if (self) banish(s, who, self);
                break;
            }
            case 'inkFromDiscard': {
                const pl = s.p[who];
                if (!pl.discard.length) break;
                const c = pl.discard.slice().sort((a, b) => (a.cost + a.lore) - (b.cost + b.lore))[0];   // la moins utile
                pl.discard.splice(pl.discard.indexOf(c), 1); pl.inkwell.push({ card: c, ready: false });
                break;
            }
            case 'subjToInk': case 'subjToHand': {
                // « that card » : la carte (personnage banni) qui vient d'aller dans la défausse de son propriétaire
                const sub = s.evSubject; if (!sub) break;
                const owner = s.p[0].discard.includes(sub.card) ? 0 : s.p[1].discard.includes(sub.card) ? 1 : -1;
                if (owner !== who) break;
                const d = s.p[who].discard; d.splice(d.lastIndexOf(sub.card), 1);
                if (op.op === 'subjToInk') s.p[who].inkwell.push({ card: sub.card, ready: false }); else s.p[who].hand.push(sub.card);
                break;
            }
            case 'discardToDeck': {
                const pl = s.p[who];
                const ok = c => (!op.kind || (op.kind === 'song' ? c.isSong : c.type.toLowerCase() === op.kind)) && (!op.trait || hasTr(c, op.trait));
                const cands = pl.discard.filter(ok).sort((a, b) => (op.where === 'top' ? (b.cost + b.lore) - (a.cost + a.lore) : (a.cost + a.lore) - (b.cost + b.lore)));   // dessus : la meilleure ; fond : la moins utile
                const picked = cands.slice(0, op.n);
                lastOk = picked.length >= (op.n === 99 ? 1 : op.n);
                for (const c of picked) { pl.discard.splice(pl.discard.indexOf(c), 1); if (op.where === 'top') pl.deck.unshift(c); else pl.deck.push(c); }
                break;
            }
            case 'selfTopdeck': if (self) { const pl = s.p[who]; const i = pl.play.indexOf(self); if (i >= 0) { pl.play.splice(i, 1); pl.deck.unshift(self.card); } } break;
            case 'banishSelf': if (self) banish(s, who, self); break;
            case 'discardMatch': {
                const pl = s.p[who];
                const list = pl.hand.filter(c => (c.type === 'Character' && hasTr(c, op.trait)) || c.type.toLowerCase() === op.kind);
                if (!list.length) { lastOk = false; break; }
                const worst = list.slice().sort((a, b) => (a.cost + a.lore + (a.inkable ? 0 : 3)) - (b.cost + b.lore + (b.inkable ? 0 : 3)))[0];
                pl.hand.splice(pl.hand.indexOf(worst), 1); pl.discard.push(worst); discardTrig(s, who, worst);
                lastOk = true;
                break;
            }
            case 'discardThen': {
                const pl = s.p[who];
                const ok = c => (!op.kind || (op.kind === 'song' ? c.isSong : c.type.toLowerCase() === op.kind)) && (!op.anyTraits || op.anyTraits.some(t => hasTr(c, t)));
                const list = pl.hand.filter(ok);
                if (!list.length) { lastOk = false; break; }
                const worst = list.slice().sort((a, b) => (a.cost + a.lore + (a.inkable ? 0 : 3)) - (b.cost + b.lore + (b.inkable ? 0 : 3)))[0];
                pl.hand.splice(pl.hand.indexOf(worst), 1); pl.discard.push(worst); discardTrig(s, who, worst);
                runOps(s, who, op.ops, targetId, self, lastIn);
                break;
            }
            case 'healAll': {
                for (const t of s.p[who].play.filter(isCharacter)) t.damage = Math.max(0, t.damage - op.n);
                break;
            }
            case 'oppForce': {
                const o = opp(who);
                const pool = s.p[o].play.filter(i => isCharacter(i) && (op.what === 'banish' || !i.exerted));
                lastOk = pool.length > 0;
                if (pool.length) {
                    const t = pool.slice().sort((a, b) => targetWorth(a) - targetWorth(b))[0]; // l'adversaire sacrifie son moins bon personnage
                    if (op.what === 'banish') banish(s, o, t); else t.exerted = true;
                }
                break;
            }
            case 'damageAll': {
                for (const t of s.p[opp(who)].play.filter(i => isCharacter(i) || (op.locs && isLocation(i)))) if ((!op.damagedOnly || t.damage > 0) && (!op.onlyKw || kw(t, op.onlyKw))) damage(s, opp(who), t, op.n, !!op.pierce);
                break;
            }
            case 'ramp': {
                const pl = s.p[who];
                for (let k = 0; k < op.n && pl.deck.length; k++) pl.inkwell.push({ card: pl.deck.shift(), ready: !!op.ready });
                break;
            }
            case 'damage': case 'byDamage': case 'banish': case 'bounce': case 'inkTarget': case 'bottomTarget': case 'exert': case 'ready': case 'heal': case 'buff': case 'grant': {
                if (op.times > 1 && !op.ref) {
                    const used = new Set();
                    for (let k = 0; k < op.times; k++) {
                        const auto = autoTarget(s, who, { ...op, exclude: used });
                        if (!auto) break;
                        used.add(auto);
                        runOps(s, who, [{ ...op, times: 1 }], auto.id, self, lastIn);
                    }
                    break;
                }
                if (op.op === 'heal') s.removed = 0;
                let found = null;
                if (op.ref === 'last' && lastTarget) found = lastTarget;
                else if (targetId != null) {
                    found = findAny(s, targetId);
                    if (found && !specCandidates(s, who, op.target).includes(found.inst)) found = null;
                    if (found && op.exclSelf && found.inst === self) found = null;
                }
                if (!found && op.ref !== 'last') {
                    const auto = autoTarget(s, who, op.exclSelf && self ? { ...op, exclude: new Set([self]) } : op);
                    if (auto) found = { inst: auto, side: s.p[0].play.includes(auto) ? 0 : 1 };
                }
                if (!found) { lastOk = false; break; }
                lastTarget = found;
                const { inst: t, side } = found;
                if (t.card.effects && t.card.effects.some(e => e.trigger === 'chosen')) { const prevCh = s.chooser; s.chooser = who; fireEvent(s, side, 'chosen', t); s.chooser = prevCh; }   // Flynn Rider / Tod : « chosen for an action or ability »
                if (op.op === 'damage') damage(s, side, t, op.nFrom === 'chars' ? s.p[who].play.filter(isCharacter).length : (op.nIfDamaged && t.damage > 0 ? op.nIfDamaged : op.n), !!op.pierce);
                else if (op.op === 'byDamage') {
                    const d = t.damage;
                    if (op.kind === 'oppLose') { const o = s.p[opp(who)]; o.lore = Math.max(0, o.lore - Math.min(d, op.max)); }
                    else { draw(s, who, d); banish(s, side, t); }
                }
                else if (op.op === 'banish') banish(s, side, t);
                else if (op.op === 'bounce') { t.bouncing = true; banish(s, side, t); const last = s.p[side].discard; last.splice(last.length - t.stack.length, t.stack.length); s.p[side].hand.push(t.card); }
                else if (op.op === 'inkTarget') { banish(s, side, t); const dd = s.p[side].discard; dd.splice(dd.length - t.stack.length, t.stack.length); s.p[side].inkwell.push({ card: t.card, ready: false }); }
                else if (op.op === 'bottomTarget') { banish(s, side, t); const dd = s.p[side].discard; dd.splice(dd.length - t.stack.length, t.stack.length); s.p[side].deck.push(...t.stack); }
                else if (op.op === 'exert') { if (op.needReady && t.exerted) { lastOk = false; lastTarget = null; break; } const was = t.exerted; t.exerted = true; if (!was) fireEvent(s, opp(side), 'oppExerted', t); }
                else if (op.op === 'ready') t.exerted = false;
                else if (op.op === 'heal') { const had = t.damage; t.damage = Math.max(0, t.damage - (op.nIfNamed && t.card.name === op.nIfNamed.name ? op.nIfNamed.n : op.n)); s.removed = had - t.damage; lastOk = had > t.damage; if (had > t.damage) { s.p[who].healed = (s.p[who].healed || 0) + 1; if (s.p[who].play.includes(t)) fireEvent(s, who, 'healed', t); } }
                else {
                    const slot = op.duration === 'next' ? 'ext' : 'tmp';
                    const cur = t[slot] || (slot === 'ext' ? { until: who } : {});
                    if (op.op === 'buff') {
                        if (op.ccr) cur.ccr = { trait: null };
                        if (op.noChDmg) cur.noChDmg = true;
                        if (op.singBonus) cur.singBonus = (cur.singBonus || 0) + op.singBonus;
                        if (op.gainLoreEqual) addLore(s, who, loreOf(t));
                        if (op.strengthFrom === 'selfWillpower' && self) cur.strength = (cur.strength || 0) + willpowerOf(self);
                        if (op.strengthFrom === 'willpower') cur.strength = (cur.strength || 0) + willpowerOf(t);
                        if (op.strengthPerSong) cur.strength = (cur.strength || 0) + op.strengthPerSong * s.p[who].discard.filter(c => c.isSong).length;
                        if (op.strengthIfNamed && s.p[who].play.some(i => i.card.name === op.strengthIfNamed.name)) cur.strength = (cur.strength || 0) + op.strengthIfNamed.strength;
                        else if (op.strength) cur.strength = (cur.strength || 0) + op.strength;
                        if (op.lore) cur.lore = (cur.lore || 0) + op.lore;
                        if (op.resist) cur.resist = (cur.resist || 0) + op.resist;
                        if (op.challenger) cur.challenger = (cur.challenger || 0) + op.challenger;
                    } else if (op.trait) cur.traits = [...(cur.traits || []), op.trait];
                    else cur.kw = { ...(cur.kw || {}), [op.kw]: true };
                    t[slot] = cur;
                }
                break;
            }
            default: break;
        }
    }
}

function condOk(s, who, cond, card, trigger, inst = null) {
    const pl = s.p[who];
    if (cond.hasTraits && !cond.hasTraits.every(tr => pl.play.some(i => isCharacter(i) && hasTrI(i, tr)))) return false;
    if (cond.oppDamagedThis && !(s.dmgTurn && s.dmgTurn[opp(who)])) return false;
    if (cond.namedItems && pl.play.filter(i => i.card.type === 'Item' && i.card.name === cond.namedItems.name).length < cond.namedItems.n) return false;
    if (cond.charHereKw && !(inst && pl.play.some(i => isCharacter(i) && i.at === inst.id && kw(i, cond.charHereKw)))) return false;
    if (cond.myTurn && s.active !== who) return false;
    if (cond.banishedThis) {
        const b = s.bThis || [[], []];
        const lists = cond.banishedThis.own ? [b[who]] : b;
        if (!lists.some(l => l.some(tr => !cond.banishedThis.trait || tr.includes(cond.banishedThis.trait)))) return false;
    }
    if (cond.playedTrait && !(pl.playedTraits || []).includes(cond.playedTrait)) return false;
    if (cond.anyQuested && !(s.p[s.active].quests > 0)) return false;
    if (cond.healedThisTurn && !(pl.healed > 0)) return false;
    if (cond.charStat && !pl.play.some(i => isCharacter(i) && !(cond.charStat.other && i.card === card) && (cond.charStat.stat === 'willpower' ? willpowerOf(i) : strengthOf(i)) >= cond.charStat.n)) return false;
    if (cond.anyUnder && !pl.play.some(i => (isCharacter(i) || isLocation(i)) && i.under > 0)) return false;
    if (cond.discardTraitAtLeast && pl.discard.filter(c => c.type === 'Character' && (c.traits || []).includes(cond.discardTraitAtLeast.trait)).length < cond.discardTraitAtLeast.n) return false;
    if (cond.discardNamed && !pl.discard.some(c => c.type === 'Character' && c.name === cond.discardNamed)) return false;
    if (cond.charsPlayedAtLeast != null && !((pl.charsPlayed || 0) >= cond.charsPlayedAtLeast)) return false;
    if (cond.exertedAtLeast != null && pl.play.filter(i => isCharacter(i) && i.exerted).length < cond.exertedAtLeast) return false;
    if (cond.discardedAtLeast != null && !(pl.discard.length - (s.discBase?.[who] ?? pl.discard.length) >= cond.discardedAtLeast)) return false;
    if (cond.anyTraits) {
        const sides = cond.anySide ? [pl, s.p[opp(who)]] : [pl];
        if (!sides.some(side => side.play.some(i => isCharacter(i) && !(cond.other && i.card === card) && (i.card.traits || []).some(t => cond.anyTraits.includes(t))))) return false;
    }
    if (cond.oppExerted && !s.p[opp(who)].play.some(i => isCharacter(i) && i.exerted)) return false;
    if (cond.itemsAtLeast != null && pl.play.filter(i => i.card.type === 'Item').length < cond.itemsAtLeast) return false;
    if (cond.questedThisTurn && !(pl.quests > 0)) return false;
    if (cond.oppMoreInk && !(s.p[opp(who)].inkwell.length > pl.inkwell.length)) return false;
    if (cond.inkAtLeast != null && pl.inkwell.length < cond.inkAtLeast) return false;
    if (cond.noDamage && !(inst && inst.damage === 0)) return false;
    if (cond.hasDamage && !(inst && inst.damage > 0)) return false;
    if (cond.selfStrengthAtLeast != null && !(inst && inst.card.strength + (inst.tmp?.strength || 0) >= cond.selfStrengthAtLeast)) return false;
    if (cond.hasItem && !pl.play.some(i => i.card.type === 'Item')) return false;
    if (cond.oppDamaged && !s.p[opp(who)].play.some(i => isCharacter(i) && i.damage > 0)) return false;
    if (cond.inkAllExerted && pl.inkwell.some(i => i.ready)) return false;
    if (cond.songDiscardAtLeast != null && pl.discard.filter(c => c.isSong).length < cond.songDiscardAtLeast) return false;
    if (cond.oppMoreLore && !(s.p[opp(who)].lore > pl.lore)) return false;
    if (cond.oppMoreChars && !(s.p[opp(who)].play.filter(isCharacter).length > pl.play.filter(isCharacter).length)) return false;
    if (cond.playedActionThisTurn && !(pl.actions > 0)) return false;
    if (cond.playedAtLeast != null && !(pl.played >= cond.playedAtLeast)) return false;
    if (cond.banishedInChallenge === 'any' && !(s.chBanished && (s.chBanished[0] || s.chBanished[1]))) return false;
    if (cond.banishedInChallenge === 'opp' && !(s.chBanished && s.chBanished[opp(who)])) return false;
    if (cond.oppTurn && s.active === who) return false;
    if (cond.noChallenge && pl.challenges > 0) return false;
    if (cond.oppLoreAtMost != null && s.p[opp(who)].lore > cond.oppLoreAtMost) return false;
    if (cond.oppReadyAtLeast != null && s.p[opp(who)].play.filter(i => isCharacter(i) && !i.exerted).length < cond.oppReadyAtLeast) return false;
    if (cond.songNameInDiscard) { const last = (pl.songCards || []).slice(-1)[0]; if (!last || !pl.discard.some(c => c !== last && c.name === last.name)) return false; }
    if (cond.exertedHere && !(inst && s.p.some(q => q.play.some(i => isCharacter(i) && i.at === inst.id && i.exerted)))) return false;
    if (cond.charHere && !(inst && pl.play.some(i => isCharacter(i) && i.at === inst.id))) return false;
    if (cond.oneHere && !(inst && pl.play.filter(i => isCharacter(i) && i.at === inst.id).length === 1)) return false;
    if (cond.atLocation && !(inst && inst.at != null)) return false;
    if (cond.handAtLeast != null && pl.hand.length < cond.handAtLeast) return false;
    if (cond.handAtMost != null && pl.hand.length > cond.handAtMost) return false;
    if (cond.namedAll && !cond.namedAll.every(n => pl.play.some(i => isCharacter(i) && i.card.name === n))) return false;
    if (cond.anyDamaged && !pl.play.some(i => isCharacter(i) && i.damage > 0)) return false;
    if (cond.charStrAtLeast && !pl.play.some(i => isCharacter(i) && strengthOf(i) >= cond.charStrAtLeast)) return false;
    if (cond.namedExerted && !pl.play.some(i => isCharacter(i) && i.exerted && i.card.name === cond.namedExerted)) return false;
    if (cond.named && !pl.play.some(i => isCharacter(i) && i.card.name === cond.named && i.card !== card)) return false;
    if (cond.playedAnother && pl.played < (trigger === 'play' ? 2 : 1)) return false;
    if (cond.oppMoreCards && s.p[opp(who)].hand.length <= pl.hand.length) return false;
    if (cond.underAtLeast) {
        const self = inst || pl.play.find(i => i.card === card);
        if (!self || !(self.under >= cond.underAtLeast)) return false;
    }
    if (cond.playedSong && !(pl.songs > 0)) return false;
    if (cond.noChallengedThisTurn && pl.challenges > 0) return false;
    if (cond.challengedThisTurn && !(pl.challenges > 0)) return false;
    if (cond.usedShift && !(inst && inst.shiftedNow)) return false;
    if (cond.selfExerted && !(inst && inst.exerted)) return false;
    if (cond.discardAtLeast != null && pl.discard.length < cond.discardAtLeast) return false;
    if (cond.charWithKw && !pl.play.some(i => isCharacter(i) && !(cond.other && i.card === card) && (cond.charWithKw === 'singer' ? i.card.singer != null : kw(i, cond.charWithKw)))) return false;
    if (cond.hadCharUnder && !(inst && inst.stack.slice(0, -1).some(c => c.type === 'Character'))) return false;
    if (cond.hasDrop && !(pl.drops > 0)) return false;
    if (cond.gotDropTurn && !(pl.dropsGot > 0)) return false;
    if (cond.removedDrop && !s.dropRemoved) return false;
    if (cond.removedSome && !(s.removed > 0)) return false;
    if (cond.beingChallenged && !(inst && s.beingChallenged === inst)) return false;
    if (cond.defStrMax != null && !(s.chDef && strengthOf(s.chDef) <= cond.defStrMax)) return false;
    if (cond.defTrait && !(s.chDef && hasTrI(s.chDef, cond.defTrait))) return false;
    if (cond.not && condOk(s, who, cond.not, card, trigger, inst)) return false;
    if (cond.putUnderTurn && !(pl.putUnder > 0)) return false;
    if (cond.othersStatAtLeast && pl.play.filter(i => isCharacter(i) && i.card !== card && (cond.othersStatAtLeast.stat === 'strength' ? strengthOf(i) : willpowerOf(i)) >= cond.othersStatAtLeast.min).length < cond.othersStatAtLeast.n) return false;
    if (cond.songInDiscard && !pl.discard.some(c => c.isSong)) return false;
    if (cond.oppSongInDiscard && !s.p[opp(who)].discard.some(c => c.isSong)) return false;
    if (cond.moreInk && !(pl.inkwell.length > s.p[opp(who)].inkwell.length)) return false;
    if (cond.namedItem && !pl.play.some(i => i.card.type === 'Item' && i.card.name === cond.namedItem)) return false;
    if (cond.playedCostAtLeast && !((pl.maxCharCost || 0) >= cond.playedCostAtLeast)) return false;
    if (cond.highestCost) { const mine = Math.max(-1, ...pl.play.filter(isCharacter).map(i => i.card.cost)); const theirs = Math.max(-1, ...s.p[opp(who)].play.filter(isCharacter).map(i => i.card.cost)); if (!(mine >= 0 && mine >= theirs)) return false; }
    if (cond.newItemName) { const sub = s.evSubject; if (!sub || pl.play.some(i => i !== sub && i.card.type === 'Item' && i.card.name === sub.card.name)) return false; }
    if (cond.singTogetherSong && !s.stSong) return false;
    if (cond.discardLeftAny && !(s.discLeft > 0)) return false;
    if (cond.bannedNamed && !(s.bannedNames || []).includes(cond.bannedNamed)) return false;
    if (cond.traitAtLeast && pl.play.filter(i => isCharacter(i) && hasTrI(i, cond.traitAtLeast.trait)).length < cond.traitAtLeast.n) return false;
    if (cond.otherTraitAtLeast && pl.play.filter(i => isCharacter(i) && i.card !== card && hasTrI(i, cond.otherTraitAtLeast.trait)).length < cond.otherTraitAtLeast.n) return false;
    if (cond.otherTrait && !pl.play.some(i => isCharacter(i) && i.card !== card && hasTrI(i, cond.otherTrait))) return false;
    if (cond.trait && !pl.play.some(i => isCharacter(i) && hasTrI(i, cond.trait))) return false;
    if (cond.otherCharsAtLeast != null && pl.play.filter(i => isCharacter(i) && i.card !== card).length < cond.otherCharsAtLeast) return false;
    if (cond.hasLocation && !pl.play.some(isLocation)) return false;
    if (cond.namedLocation && !pl.play.some(i => isLocation(i) && i.card.name === cond.namedLocation)) return false;
    if (cond.charsAtLeast != null && pl.play.filter(isCharacter).length < cond.charsAtLeast) return false;
    return true;
}

/** Recalcule les bonus des capacités statiques (« tant que… ») de tous les personnages en jeu. */
const abilitiesOf = inst => (inst.st?.abilities ? (inst.card.abilities || []).concat(inst.st.abilities) : (inst.card.abilities || []));
export function refreshStatics(s) {
    for (const side of s.p) for (const i of side.play) i.st = null;
    for (let who = 0; who < 2; who++) {
        const pl = s.p[who];
        for (const src of pl.play) {
            const statics = src.card.statics;
            if (!statics || !statics.length) continue;
            for (const st of statics) {
                if (st.cond && !condOk(s, who, st.cond, src.card, null, src)) continue;
                if (st.whenChallenged && !(s.p[s.active].challenges > 0)) continue;
                const targets = st.scope === 'self' ? [src]
                    : st.scope === 'here' ? pl.play.filter(i => isCharacter(i) && i.at === src.id && (!st.trait || (i.card.traits || []).includes(st.trait)))
                    : st.scope === 'namedItems' ? pl.play.filter(i => i.card.type === 'Item' && i.card.name === st.named)
                    : st.scope === 'named' ? pl.play.filter(i => isCharacter(i) && i.card.name === st.named)
                    : st.scope === 'oppDamaged' ? s.p[opp(who)].play.filter(i => isCharacter(i) && i.damage > 0)
                    : st.scope === 'anyTrait' ? s.p.flatMap(x => x.play).filter(i => isCharacter(i) && (!st.traits || st.traits.some(tr => hasTrI(i, tr))))
                    : st.scope === 'sameLoc' ? pl.play.filter(i => isCharacter(i) && src.at != null && i.at === src.at)
                    : st.scope === 'oppItems' ? s.p[opp(who)].play.filter(i => i.card.type === 'Item')
                    : st.scope === 'allNotNamed' ? pl.play.filter(i => isCharacter(i) && i.card.name !== st.notNamed)
                    : st.scope === 'oppAll' ? s.p[opp(who)].play.filter(isCharacter)
                    : st.scope === 'everyone' ? s.p[0].play.concat(s.p[1].play).filter(isCharacter)
                    : st.scope === 'locations' ? pl.play.filter(isLocation)
                    : st.scope === 'bound' ? pl.play.filter(i => i.id === src.boundId)
                    : st.scope === 'boundAny' ? s.p[0].play.concat(s.p[1].play).filter(i => i.id === src.boundId)
                    : st.scope === 'locationsTrait' ? pl.play.filter(i => isLocation(i) && hasTrI(i, st.trait))
                    : st.scope === 'items' ? pl.play.filter(i => i.card.type === 'Item')
                    : st.scope === 'filter' ? pl.play.filter(i => isCharacter(i) && !(st.other && i === src) && (st.filter === 'atLoc' ? !!i.at : (st.filter === 'singer' ? i.card.singer != null : kw(i, st.filter))))
                    : st.scope === 'trait' ? pl.play.filter(i => isCharacter(i) && hasTrI(i, st.trait) && !(st.other && i === src) && (!st.exerted || i.exerted) && (st.minStr == null || i.card.strength + (i.st?.strength || 0) >= st.minStr))
                    : pl.play.filter(i => isCharacter(i) && (st.scope === 'all' || i !== src));
                for (const t of targets.filter(i => st.maxCostFilter == null || i.card.cost <= st.maxCostFilter)) {
                    const cur = t.st || (t.st = { strength: 0, lore: 0, willpower: 0, resist: 0, challenger: 0, kw: {} });
                    const per = p => (!p ? 0 : p.n * (p.what === 'hand' ? pl.hand.length : p.what === 'oppHand' ? s.p[opp(who)].hand.length : p.what === 'inkTypes' ? new Set(pl.play.filter(isCharacter).flatMap(i => (i.card.color || '').split('-').filter(Boolean))).size : p.what === 'charsHere' ? pl.play.filter(i => isCharacter(i) && i.at === src.id).length : p.what === 'location' ? pl.play.filter(isLocation).length : p.what === 'itemNames' ? new Set(pl.play.filter(i => i.card.type === 'Item').map(i => i.card.name)).size : p.what === 'otherLocation' ? pl.play.filter(i => isLocation(i) && i !== src).length : p.what === 'otherSinger' ? pl.play.filter(i => isCharacter(i) && i !== src && (i.card.singer != null || i.st?.singer)).length : p.what === 'otherTrait' ? pl.play.filter(i => isCharacter(i) && i !== src && hasTrI(i, p.trait)).length : pl.play.filter(i => isCharacter(i) && i !== src).length));
                    cur.strength += (st.strength || 0) + (st.strengthPerUnder || 0) * (src.under || 0) + per(st.strengthPer);
                    cur.lore += (st.lore || 0) + (st.lorePerUnder || 0) * (src.under || 0) + per(st.lorePer);
                    cur.willpower += (st.willpower || 0) + (st.willpowerPerUnder || 0) * (src.under || 0);
                    if (st.noDamage) cur.noDamage = true;
                    if (st.noDmgUnlessCh) cur.noDmgUnlessCh = true;
                    if (st.noStone) cur.noStone = true;
                    if (st.noRush) cur.noRush = true;
                    if (st.floorStr) cur.floorStr = true;
                    if (st.noChallengeDmg) cur.noChallengeDmg = true;
                    if (st.grantEffects) cur.effects = (cur.effects || []).concat(st.grantEffects);
                    if (st.grantAbilities) cur.abilities = (cur.abilities || []).concat(st.grantAbilities);
                    if (st.singBonus) cur.singBonus = (cur.singBonus || 0) + st.singBonus;
                    if (st.grantTraits) cur.traits = (cur.traits || []).concat(st.grantTraits);
                    cur.resist += (st.resist || 0) + per(st.resistPer);
                    if (st.cant) cur.cant = { ...(cur.cant || {}), ...st.cant };
                    if (st.singer) cur.singer = Math.max(cur.singer || 0, st.singer);
                    cur.challenger += st.challenger || 0;
                    if (st.ccr) cur.ccr = st.ccr;
                    Object.assign(cur.kw, st.kw);
                }
            }
        }
    }
}

/** Événement vu par toutes les cartes de `who` en jeu (« Whenever one of your characters quests… »). */
/** Donne n ink drops ; SUPERCHARGE (Baymax) : la carte du dessus du paquet va plutôt dans la réserve d'encre, face cachée et épuisée. */
function gainDrops(s, who, n) {
    const pl = s.p[who];
    for (let k = 0; k < n; k++) {
        if (pl.play.some(i => i.card.supercharge) && pl.deck.length) { pl.inkwell.push({ card: pl.deck.shift(), ready: false }); fireEvent(s, who, 'inkAdded', null); }
        else { pl.drops = (pl.drops || 0) + 1; pl.dropsGot = (pl.dropsGot || 0) + 1; }
    }
}

function fireEvent(s, who, name, subject = null, subjSide = who) {
    for (const fx of s.p[who].fx || []) if (fx.trigger === name) { s.evSubject = subject; runOps(s, who, fx.ops, null, null); s.evSubject = null; }   // « For the rest of this turn, whenever … »
    for (const src of s.p[who].play.slice()) {
        const effects = src.card.effects;
        if (!effects || !effects.length) continue;
        for (const e of effects) {
            if (e.trigger !== name) continue;
            if (e.myTurn && s.active !== who) continue;
            if (e.oppTurn && s.active === who) continue;
            if (e.once && src.usedOnce) continue;
            if (e.limit && src.usedLimTurn === s.turn && src.usedLim >= e.limit) continue;
            const f = e.filter || {};
            if (f.other && subject === src) continue;
            if (f.self && subject !== src) continue;
            if (f.byOpp && s.chooser === who) continue;
            if (f.here && !(subject && subject.at === src.id)) continue;
            if (f.side === 'opp' && subjSide === who) continue;
            if (f.trait && !(subject && hasTrI(subject, f.trait))) continue;
            if (f.inChallenge && !s.inChallenge) continue;
            if (f.maxPaid != null && !(s.paid != null && s.paid <= f.maxPaid)) continue;
            if (f.paidKind === 'noncharacter' && s.paidType === 'Character') continue;
            if (f.paidKind === 'character' && s.paidType !== 'Character') continue;
            if (f.maxCost != null && !(subject && subject.card.cost <= f.maxCost)) continue;
            if (f.minStr != null && !(subject && strengthOf(subject) >= f.minStr)) continue;
            if (f.kinds && subject && !f.kinds.includes(subject.card.type.toLowerCase())) continue;
            if (f.hasUnder && !(subject && subject.under > 0)) continue;
            if (f.nthAction && (s.p[who].actions || 0) !== f.nthAction) continue;
            if (f.hasBoost && !(subject && subject.card.boost)) continue;
            if (f.exerted && !(subject && subject.exerted)) continue;
            if (f.kind && subject && subject.card.type.toLowerCase() !== f.kind) continue;
            if (e.cond) { const prevEv = s.evSubject; s.evSubject = subject; const okc = condOk(s, who, e.cond, src.card, name, src); s.evSubject = prevEv; if (!okc) continue; }
            if (e.once) src.usedOnce = true;
            if (e.limit) { if (src.usedLimTurn !== s.turn) { src.usedLimTurn = s.turn; src.usedLim = 0; } src.usedLim++; }
            s.evSubject = subject;
            runOps(s, who, e.ops, null, src);
            s.evSubject = null;
        }
    }
}

/** « During your turn, when you discard this card, you may play it from your discard » (Mother Gothel, Look What You've Done). */
function discardTrig(s, who, c) {
    if (!c || s.active !== who) return;
    if (!c.playOnDiscard && !(c.type === 'Character' && s.p[who].play.some(i => i.card.playDiscardedChar))) return;   // Rapunzel & Flynn Rider
    const pl = s.p[who];
    const i = pl.discard.lastIndexOf(c); if (i < 0) return;
    pl.discard.splice(i, 1);
    if (c.type === 'Action') { fireEvent(s, who, 'actionPlayed', null); triggerEffects(s, who, c, 'play', null); pl.discard.push(c); return; }
    const placed = putIntoPlay(s, who, c, {});
    triggerEffects(s, who, c, 'play', null, placed); fireEvent(s, who, 'cardPlayed', placed);
}

function triggerEffects(s, who, card, trigger, targetId, inst = null) {
    for (const e of inst?.st?.effects ? card.effects.concat(inst.st.effects) : card.effects) {
        if (e.trigger !== trigger) continue;
        if (trigger === 'banished' && inst?.bouncing && !e.leaves) continue;   // renvoyée en main : pas « bannie »
        if (e.myTurn && s.active !== who) continue;
        if (e.oppTurn && s.active === who) continue;
        if (e.once && inst?.usedOnce) continue;
        if (e.cond && !condOk(s, who, e.cond, card, trigger, inst)) continue;
        if (e.once && inst) inst.usedOnce = true;
        runOps(s, who, e.ops, targetId, inst);
    }
    if (inst && inst.fx && inst.fx.length) {   // effets temporaires accordés (« Whenever they challenge… this turn »)
        const keep = [];
        for (const fx of inst.fx) {
            if (fx.trigger !== trigger) { keep.push(fx); continue; }
            if (!fx.once) keep.push(fx);
            runOps(s, who, fx.ops, targetId, inst);
        }
        inst.fx = keep;
    }
}

/** Choix de cibles pour les effets d'une carte : une action par cible utile. */
function targetChoices(s, who, card, trigger) {
    let op = null;
    for (const e of card.effects) {
        if (e.trigger !== trigger || (e.cond && !condOk(s, who, e.cond, card, trigger))) continue;
        const flat = e.ops.flatMap(o => (o.op === 'payThen' ? o.ops : o.op === 'ifElse' ? o.else : [o]));
        op = flat.find(o => o.target && typeof o.target === 'object');
        if (op) break;
    }
    if (!op) return [null];
    const targets = specCandidates(s, who, op.target).filter(i => i.card !== card);
    if (targets.length === 0) return [null];
    const seen = new Set();
    const out = [];
    for (const t of targets) {
        const key = `${t.card.id}|${t.damage}|${t.exerted}|${s.p[who].play.includes(t) ? 'm' : 'o'}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(t.id);
    }
    return out;
}

/* ------------------------------------------------------------------ */
/* Actions légales                                                      */
/* ------------------------------------------------------------------ */

function canSing(inst, song) {
    return isCharacter(inst) && inst.dry && !inst.exerted && !cant(inst, 'sing') && !inst.card.singTogetherOnly && singVal(inst) >= song.cost;
}

/** Cibles légales d'un défi pour `attacker` (règles Evasive, Bodyguard, personnages épuisés, lieux). */
export function challengeTargets(s, who, attacker) {
    const enemy = s.p[opp(who)].play;
    const cr = attacker.card.canChallengeReady || attacker.tmp?.ccr || attacker.ext?.ccr || attacker.st?.ccr;
    const chars = enemy.filter(i => isCharacter(i) && (i.exerted || (cr && (!cr.trait || (i.card.traits || []).includes(cr.trait)))) && !cant(i, 'challenged') && (!kw(i, 'evasive') || kw(attacker, 'evasive') || kw(attacker, 'alert')));
    const guards = chars.filter(i => kw(i, 'bodyguard'));
    const targets = guards.length ? guards : chars;
    return targets.concat(enemy.filter(i => isLocation(i) && !cant(i, 'challenged') && !(i.st?.cant?.challengedByCost != null && attacker.card.cost <= i.st.cant.challengedByCost)));
}

export function legalActions(s) {
    if (s.winner !== null) return [];
    const who = s.active;
    const pl = s.p[who];
    const actions = [];
    const ink = readyInk(pl);

    // Jouer des personnages depuis la défausse (Remember Me jusqu'à la fin du tour ; The Horned King tant qu'il est épuisé) : ils entrent épuisés
    if (pl.discPlay || pl.play.some(i => i.card.discPlayExerted && i.exerted)) {
        const seenD = new Set();
        pl.discard.forEach((c, d) => {
            if (c.type !== 'Character' || seenD.has(c.id) || costOf(s, who, c) > ink || (pl.discPlay && pl.discPlay.names.includes(c.name))) return;
            seenD.add(c.id);
            actions.push({ t: 'playDisc', d });
        });
    }
    if (pl.underPlay != null) {   // The Black Cauldron : personnages sous l'objet jouables ce tour
        const holder = pl.play.find(i => i.id === pl.underPlay);
        if (holder) (holder.underCards || []).forEach((c, k) => { if (c.type === 'Character' && costOf(s, who, c) <= ink) actions.push({ t: 'playUnder', id: holder.id, k }); });
    }
    // Encrier : une carte encrable par tour
    if (!pl.inked) {
        const seen = new Set();
        const allInk = pl.play.some(i => i.card.allInkable);
        pl.hand.forEach((c, h) => {
            if ((c.inkable || allInk) && !seen.has(c.id)) { seen.add(c.id); actions.push({ t: 'ink', h }); }
        });
        if (pl.play.some(i => i.card.inkFromDiscard)) pl.discard.forEach((c, h) => { if (c.inkable && !seen.has('d' + c.id)) { seen.add('d' + c.id); actions.push({ t: 'ink', h, from: 'discard' }); } });
    }

    // Jouer des cartes
    const seenPlay = new Set();
    pl.hand.forEach((c, h) => {
        if (seenPlay.has(c.id)) return;
        seenPlay.add(c.id);
        if (c.type === 'Action' && c.isSong) {
            const singers = pl.play.filter(i => canSing(i, c));
            const seenSinger = new Set();
            for (const sg of singers) {
                const key = `${sg.card.id}|${sg.damage}`;
                if (seenSinger.has(key)) continue;
                seenSinger.add(key);
                for (const target of targetChoices(s, who, c, 'play')) actions.push({ t: 'sing', h, by: sg.id, target });
            }
        }
        if (c.type === 'Action' && c.isSong && c.singTogether) {
            const pool = pl.play.filter(i => isCharacter(i) && i.dry && !i.exerted);
            const val = singVal;
            const groups = new Map();
            const build = order => {
                const team = []; let sum = 0;
                for (const i of order) { if (sum >= c.singTogether) break; team.push(i); sum += val(i); }
                if (sum >= c.singTogether && team.length > 1) groups.set(team.map(i => i.id).sort().join(','), team);
            };
            build(pool.slice().sort((a, b) => val(b) - val(a)));        // le moins de chanteurs possible
            build(pool.slice().sort((a, b) => targetWorth(a) - targetWorth(b))); // les moins utiles d'abord
            for (const team of groups.values()) for (const target of targetChoices(s, who, c, 'play')) actions.push({ t: 'sing', h, by: team[0].id, team: team.slice(1).map(i => i.id), target });
        }
        const locked = (pl.lock && ((c.type === 'Action' && pl.lock.actions) || (c.type === 'Item' && pl.lock.items))) || (c.type === 'Action' && s.p[opp(who)].play.some(i => i.card.oppActionLock && c.cost >= i.card.oppActionLock.minCost && condOk(s, opp(who), i.card.oppActionLock.cond, i.card, null, i)));
        const blocked = c.playUnless && !condOk(s, who, c.playUnless, c, 'hand');
        if (!locked && !blocked && costOf(s, who, c) <= ink) {
            const payCost = c.effects.reduce((m, e) => (e.trigger === 'play' ? e.ops.reduce((x, o) => (o.op === 'payThen' ? o.cost : x), m) : m), null);
            for (const target of targetChoices(s, who, c, 'play')) {
                actions.push({ t: 'play', h, target });
                if (payCost != null && costOf(s, who, c) + payCost <= ink) actions.push({ t: 'play', h, target, pay: true });
            }
            if (c.type === 'Character' && c.bodyguard) actions.push({ t: 'play', h, target: null, exerted: true });
        }
        if (c.altPlay && !locked && !blocked && pl.discard.filter(d => d.type === 'Character' && hasTr(d, c.altPlay.trait)).length >= c.altPlay.n) {
            for (const target of targetChoices(s, who, c, 'play')) actions.push({ t: 'play', h, target, alt: true });   // Hand-in-the-Box : coût alternatif
        }
        if (c.type === 'Character' && c.altShift && pl.discard.filter(d => d.type === 'Character').length >= c.altShift.n) {
            const [n1, n2] = String(c.name).split(' & ');
            for (const base of pl.play) if (isCharacter(base) && (base.card.name === n1 || base.card.name === n2)) actions.push({ t: 'shift', h, on: base.id, alt: true });   // Maleficent & Diablo
        }
        if (c.type === 'Character' && c.shiftDrops && (pl.drops || 0) >= c.shiftDrops) {
            const seenD = new Set();
            for (const base of pl.play) if (isCharacter(base) && base.card.name === c.name) { const k = `${base.card.id}|${base.damage}|${base.exerted}|${base.dry}`; if (!seenD.has(k)) { seenD.add(k); actions.push({ t: 'shift', h, on: base.id, drops: true }); } }   // Baymax : Shift = retirer 2 ink drops
        }
        // Shift : sur un de vos personnages portant le même nom (ou la même classification) ; Duo / Combo : sur deux personnages nommés
        if (c.type === 'Character' && c.shift != null && scost(s, c) - Math.max(0, ...pl.play.map(i => i.card.shiftDisc || 0)) - (pl.shiftNext || 0) <= ink) {
            const seenBase = new Set();
            const keyOf = base => `${base.card.id}|${base.damage}|${base.exerted}|${base.dry}`;
            if (c.shiftKind) {
                const [n1, n2] = String(c.name).split(' & ');
                const A = pl.play.filter(i => isCharacter(i) && i.card.name === n1), B = pl.play.filter(i => isCharacter(i) && i.card.name === n2);
                const seen = new Set();
                for (const a of A) for (const b of B) { const k = keyOf(a) + '+' + keyOf(b); if (!seen.has(k)) { seen.add(k); actions.push({ t: 'shift', h, on: a.id, on2: b.id }); } }
                if (c.shiftKind === 'combo') for (const x of A.concat(B)) { const k = keyOf(x); if (!seen.has(k)) { seen.add(k); actions.push({ t: 'shift', h, on: x.id }); } }
            } else {
                for (const base of pl.play) {
                    if (!isCharacter(base) || (c.shiftTrait ? !hasTrI(base, c.shiftTrait) : base.card.name !== c.name && !base.card.anyShiftOnto && !(base.card.altNames || []).includes(c.name))) continue;
                    if (scost(s, c) - (base.card.shiftDisc || 0) - (pl.shiftNext || 0) > ink) continue;
                    const key = keyOf(base);
                    if (seenBase.has(key)) continue;
                    seenBase.add(key);
                    actions.push({ t: 'shift', h, on: base.id });
                }
            }
        }
    });

    // Personnages en jeu
    const seenQuest = new Set();
    const seenChallenge = new Set();
    for (const inst of pl.play) {
        if (!isCharacter(inst) || inst.exerted) continue;
        const ready = inst.dry || kw(inst, 'rush');
        const sig = `${inst.card.id}|${inst.damage}|${inst.dry}|${inst.at}`;
        const payOk = !inst.card.actCost || readyInk(pl) >= inst.card.actCost;
        if (payOk && (inst.dry || inst.card.questNow) && !kw(inst, 'reckless') && !cant(inst, 'quest') && !seenQuest.has(sig)) {
            seenQuest.add(sig);
            actions.push({ t: 'quest', id: inst.id });
        }
        if (payOk && ready && !cant(inst, 'challenge') && s.noChal == null && !seenChallenge.has(sig)) {
            seenChallenge.add(sig);
            const seenT = new Set();
            for (const tg of challengeTargets(s, who, inst)) {
                const key = `${tg.card.id}|${tg.damage}`;
                if (seenT.has(key)) continue;
                seenT.add(key);
                actions.push({ t: 'challenge', id: inst.id, target: tg.id });
            }
        }
        // Déplacement vers un lieu
        for (const loc of pl.play) {
            if (isLocation(loc) && inst.at !== loc.id && !cant(inst, 'move') && moveCostFor(inst, loc, pl) <= ink) actions.push({ t: 'move', id: inst.id, loc: loc.id });
        }
    }

    // Capacités activées (⟳) : épuiser, payer, appliquer l'effet
    for (const inst of pl.play) {
        const list = abilitiesOf(inst);
        if (!list.length) continue;
        list.forEach((ab, k) => {
            if (ab.cost > ink) return;
            if (ab.exert !== false && (inst.exerted || (isCharacter(inst) && !inst.dry))) return;
            if (ab.oncePerTurn && inst.usedAb && inst.usedAb[k]) return;
            if (ab.discard && !pl.hand.length) return;
            if (ab.sacrifice && !pl.play.some(i => isCharacter(i) && i !== inst)) return;
            if (ab.sacItem && !pl.play.some(i => i.card.type === 'Item' && i !== inst)) return;
            if (ab.revealPair && !pairName(pl)) return;
            const op = ab.ops.find(o => o.target && typeof o.target === 'object');
            if (!op) { actions.push({ t: 'activate', id: inst.id, k, target: null }); return; }
            const seenT = new Set();
            const cands = specCandidates(s, who, op.target).filter(i => i !== inst);
            if (!cands.length) return;
            for (const t of cands) {
                const key = `${t.card.id}|${t.damage}|${t.exerted}|${s.p[who].play.includes(t) ? 'm' : 'o'}`;
                if (seenT.has(key)) continue;
                seenT.add(key);
                actions.push({ t: 'activate', id: inst.id, k, target: t.id });
            }
        });
    }

    // Boost : payer N d'encre pour glisser la carte du dessus du deck sous le personnage (une fois par tour)
    const seenBoost = new Set();
    for (const inst of pl.play) {
        if (!isCharacter(inst) || !inst.card.boost || !inst.card.usesUnder || inst.boosted || inst.card.boost > ink || !pl.deck.length) continue;
        const key = `${inst.card.id}|${inst.under || 0}`;
        if (seenBoost.has(key)) continue;
        seenBoost.add(key);
        actions.push({ t: 'boost', id: inst.id });
    }

    // Fin de tour : interdite tant qu'un personnage Reckless prêt peut encore défier
    const mustChallenge = pl.play.some(i => isCharacter(i) && kw(i, 'reckless') && !i.exerted && (i.dry || kw(i, 'rush')) && challengeTargets(s, who, i).length > 0);
    if (!mustChallenge) actions.push({ t: 'end' });
    return actions;
}

/* ------------------------------------------------------------------ */
/* Application d'une action (modifie `s`)                              */
/* ------------------------------------------------------------------ */

function newInst(s, card, exerted = false) {
    return { id: s.nextId++, card, damage: 0, exerted, dry: false, at: null, stack: [card], tmp: null };
}

function putIntoPlay(s, who, card, { exerted = false, shiftOn = null } = {}) {
    const pl = s.p[who];
    if (shiftOn) {
        shiftOn.card = card;
        shiftOn.stack.push(card);
        return shiftOn;
    }
    const inst = newInst(s, card, exerted || card.entersExerted);
    if (card.type === 'Item' || card.type === 'Location') inst.dry = true;
    if (card.entersDamage) inst.damage = card.entersDamage;
    if (card.type === 'Character' && card.singer != null && s.p[opp(who)].play.some(i => i.card.oppSingerDamaged)) inst.damage = Math.max(inst.damage || 0, 1);   // Lady Tremaine
    if (card.type === 'Character' && pl.nextChar) { pl.nextChar = false; inst.exerted = true; inst.ext = { until: who, kw: { bodyguard: true } }; }   // Powhatan's Staff
    pl.play.push(inst);
    return inst;
}

export function applyAction(s, a) {
    const before = [s.p[0].inkwell.length, s.p[1].inkwell.length];
    const r = applyActionInner(s, a);
    for (const side of [0, 1]) if (r.p[side].inkwell.length > before[side]) fireEvent(r, side, 'inkAdded', null);   // Chief Tui (une fois l'action résolue)
    return r;
}

function applyActionInner(s, a) {
    if (s.winner !== null) return s;
    const who = s.active;
    const pl = s.p[who];
    switch (a.t) {
        case 'ink': {
            const [c] = (a.from === 'discard' ? pl.discard : pl.hand).splice(a.h, 1);
            if (a.from === 'discard') leftDiscard(s, who);
            pl.inkwell.push({ card: c, ready: !s.p[opp(who)].play.some(i => i.exerted && i.card.oppInkExerted) });
            pl.inked = true;
            fireEvent(s, who, 'inked', null);
            break;
        }
        case 'play': case 'sing': {
            const [c] = pl.hand.splice(a.h, 1);
            pl.played++;
            if (c.type === 'Action') pl.actions = (pl.actions || 0) + 1;
            s.singers = null; s.stSong = a.t === 'sing' && !!c.singTogether;
            if (c.isSong) pl.songCards = (pl.songCards || []).concat([c]);
            if (a.alt) { for (let k = 0; k < c.altPlay.n; k++) { const j = pl.discard.findIndex(d => d.type === 'Character' && hasTr(d, c.altPlay.trait)); if (j >= 0) pl.deck.push(pl.discard.splice(j, 1)[0]); } }
            s.paid = a.t === 'play' ? (a.alt ? 0 : costOf(s, who, c)) : null; s.paidType = c.type;
            s.dropRemoved = false;
            if (a.t === 'play') { if (!a.alt) payInk(pl, costOf(s, who, c)); s.dropRemoved = pl.dropsUsed > 0; if (discountFor(pl, c)) pl.discount = null; if (s.dropRemoved) fireEvent(s, who, 'dropRemoved', null); }
            else { s.singers = [a.by, ...(a.team || [])]; const singer = findInst(s, who, a.by); if (singer) { singer.exerted = true; triggerEffects(s, who, singer.card, 'sing', null, singer); } for (const id of a.team || []) { const m = findInst(s, who, id); if (m) { m.exerted = true; triggerEffects(s, who, m.card, 'sing', null, m); } } }
            s.payNow = !!a.pay;
            if (c.type === 'Action') {
                if (c.isSong) { pl.songs++; fireEvent(s, who, 'songPlayed', null); fireEvent(s, opp(who), 'oppSongPlayed', null); }
                fireEvent(s, who, 'actionPlayed', null);
                s.actionSrc = who; triggerEffects(s, who, c, 'play', a.target); s.actionSrc = null;
                pl.discard.push(c);
            } else {
                const placed = putIntoPlay(s, who, c, { exerted: !!a.exerted });
                if (c.type === 'Character') { pl.maxCharCost = Math.max(pl.maxCharCost || 0, c.cost); pl.charsPlayed = (pl.charsPlayed || 0) + 1; pl.playedTraits = (pl.playedTraits || []).concat(c.traits || []); }
                triggerEffects(s, who, c, 'play', a.target, placed);
                fireEvent(s, who, 'cardPlayed', placed);
            }
            if (s.paid != null) fireEvent(s, who, 'paidPlay', null);
            s.paid = null; s.dropRemoved = false;
            s.payNow = false;
            break;
        }
        case 'playUnder': {
            const holder = findInst(s, who, a.id); if (!holder) break;
            const [c] = holder.underCards.splice(a.k, 1); holder.under = Math.max(0, (holder.under || 1) - 1);
            pl.played++; payInk(pl, costOf(s, who, c));
            const placed = putIntoPlay(s, who, c, {});
            pl.maxCharCost = Math.max(pl.maxCharCost || 0, c.cost); pl.charsPlayed = (pl.charsPlayed || 0) + 1;
            triggerEffects(s, who, c, 'play', null, placed); fireEvent(s, who, 'cardPlayed', placed);
            break;
        }
        case 'playDisc': {
            const [c] = pl.discard.splice(a.d, 1);
            leftDiscard(s, who);
            pl.played++;
            payInk(pl, costOf(s, who, c));
            if (pl.discPlay) pl.discPlay.names.push(c.name);
            const placed = putIntoPlay(s, who, c, { exerted: true });
            pl.maxCharCost = Math.max(pl.maxCharCost || 0, c.cost); pl.charsPlayed = (pl.charsPlayed || 0) + 1;
            triggerEffects(s, who, c, 'play', null, placed);
            fireEvent(s, who, 'cardPlayed', placed);
            break;
        }
        case 'shift': {
            const [c] = pl.hand.splice(a.h, 1);
            pl.played++;
            const base = findInst(s, who, a.on);
            if (a.drops) { pl.drops -= c.shiftDrops; pl.dropsUsed = (pl.dropsUsed || 0) + c.shiftDrops; fireEvent(s, who, 'dropRemoved', null); }
            else             if (a.alt) { for (let k = 0; k < c.altShift.n; k++) { const j = pl.discard.findIndex(d => d.type === 'Character'); if (j >= 0) pl.deck.push(pl.discard.splice(j, 1)[0]); } }
            else { payInk(pl, Math.max(0, scost(s, c) - (base?.card.shiftDisc || 0) - (pl.shiftNext || 0))); pl.shiftNext = 0; }
            if (base) {
                const base2 = a.on2 != null ? findInst(s, who, a.on2) : null;
                if (base2) { pl.play.splice(pl.play.indexOf(base2), 1); base.stack.unshift(...base2.stack); }   // Duo / Combo : les deux passent dessous
                if (c.temporary) base.tempShift = true;
            }
            const prevTop = base ? base.card : null;
            if (base) { putIntoPlay(s, who, c, { shiftOn: base }); base.shiftedNow = true; triggerEffects(s, who, c, 'play', null, base); base.shiftedNow = false; fireEvent(s, who, 'cardPlayed', base); if (prevTop && prevTop.effects && prevTop.effects.some(e => e.trigger === 'shiftedOn')) triggerEffects(s, who, prevTop, 'shiftedOn', null, base); }
            break;
        }
        case 'quest': {
            const inst = findInst(s, who, a.id);
            if (!inst) break;
            if (inst.card.actCost) payInk(pl, inst.card.actCost);
            inst.exerted = true;
            addLore(s, who, loreOf(inst));
            if (kw(inst, 'support')) {
                const mate = pl.play.filter(i => isCharacter(i) && i !== inst).sort((x, y) => y.card.strength - x.card.strength)[0];
                if (mate) fireEvent(s, who, 'chosenSupport', mate);
                if (mate) mate.tmp = { ...(mate.tmp || {}), strength: (mate.tmp?.strength || 0) + strengthOf(inst) };
            }
            pl.quests = (pl.quests || 0) + 1;
            triggerEffects(s, who, inst.card, 'selfExert', null, inst); fireEvent(s, opp(who), 'oppExerted', inst);
            triggerEffects(s, who, inst.card, 'quest', null, inst);
            fireEvent(s, who, 'allyQuest', inst);
            fireEvent(s, opp(who), 'oppQuest', inst, who);
            break;
        }
        case 'challenge': {
            const att = findInst(s, who, a.id);
            const def = findInst(s, opp(who), a.target);
            if (!att || !def) break;
            if (att.card.actCost) payInk(pl, att.card.actCost);
            att.exerted = true;
            s.beingChallenged = def; refreshStatics(s);   // « While being challenged, … »
            const attStr = (s.p[who].play.some(i => i.card.dmgWillpower) ? willpowerOf(att) : strengthOf(att)) + numKw(att, 'challenger');
            const defStr = isLocation(def) ? 0 : (s.p[opp(who)].play.some(i => i.card.dmgWillpower) ? willpowerOf(def) : strengthOf(def));
            // Dégâts simultanés (Resist réduit les dégâts subis)
            const toDef = Math.max(0, attStr - numKw(def, 'resist'));
            const toAtt = Math.max(0, defStr - numKw(att, 'resist'));
            s.beingChallenged = null;
            pl.challenges++;
            s.chDef = def; s.chNoDmg = false;
            triggerEffects(s, who, att.card, 'selfExert', null, att); fireEvent(s, opp(who), 'oppExerted', att);
            triggerEffects(s, who, att.card, 'challenge', null, att);
            s.chDef = null;
            const toAttFinal = (s.chNoDmg || s.chNoDmgAll || att.tmp?.noChDmg || att.st?.noChallengeDmg) ? 0 : toAtt; const toDefFinal = (s.chNoDmgAll || def.st?.noChallengeDmg) ? 0 : toDef; s.chNoDmg = false; s.chNoDmgAll = false;
            fireEvent(s, who, 'allyChallenge', att);
            fireEvent(s, opp(who), 'oppChallenge', att, who);
            fireEvent(s, opp(who), 'allyChallenged', def);
            triggerEffects(s, opp(who), def.card, 'challenged', null, def);
            s.inChallenge = true;
            s.challengeDefender = def; s.challengeAttacker = att;
            damage(s, opp(who), def, toDefFinal, true);
            damage(s, who, att, toAttFinal, true);
            if (toDefFinal > 0 && s.p[who].play.includes(att) && att.card.effects?.some(e => e.trigger === 'dealtChDamage')) { s.chDmgAmount = toDefFinal; s.chDmgDef = def; triggerEffects(s, who, att.card, 'dealtChDamage', null, att); s.chDmgDef = null; }
            s.inChallenge = false;
            s.challengeDefender = null; s.challengeAttacker = null;
            if (isLocation(def) && !s.p[opp(who)].play.includes(def)) { fireEvent(s, who, 'locChBanished', def); fireEvent(s, opp(who), 'locChBanished', def); }
            if (!s.p[opp(who)].play.includes(def) && pl.play.includes(att)) { triggerEffects(s, who, att.card, 'challengeBanish', null, att); fireEvent(s, who, 'allyBanishChallenge', att); }
            break;
        }
        case 'activate': {
            const inst = findInst(s, who, a.id);
            const ab = inst ? abilitiesOf(inst)[a.k] : null;
            if (!inst || !ab) break;
            if (ab.exert !== false) inst.exerted = true;
            if (ab.oncePerTurn) inst.usedAb = { ...(inst.usedAb || {}), [a.k]: true };
            payInk(pl, ab.cost);
            if (ab.discard && pl.hand.length) { const w = pl.hand.slice().sort((x, y) => (x.cost + x.lore + (x.inkable ? 0 : 3)) - (y.cost + y.lore + (y.inkable ? 0 : 3)))[0]; pl.hand.splice(pl.hand.indexOf(w), 1); pl.discard.push(w); discardTrig(s, who, w); }
            if (ab.sacrifice) { const v = pl.play.filter(i => isCharacter(i) && i !== inst).sort((x, y) => targetWorth(x) - targetWorth(y))[0]; if (v) { s.sacCost = v.card.cost; banish(s, who, v); } }
            if (ab.revealPair) s.pairName = pairName(pl);
            if (ab.sacItem) { const v = pl.play.filter(i => i.card.type === 'Item' && i !== inst).sort((x, y) => targetWorth(x) - targetWorth(y))[0]; if (v) banish(s, who, v); }
            if (ab.selfDamage) damage(s, who, inst, ab.selfDamage, true);
            if (ab.banishSelf) banish(s, who, inst);
            if (ab.exert !== false) triggerEffects(s, who, inst.card, 'selfExert', null, inst);
            runOps(s, who, ab.ops, a.target, inst);
            break;
        }
        case 'boost': {
            const inst = findInst(s, who, a.id);
            if (!inst || !pl.deck.length) break;
            payInk(pl, inst.card.boost);
            inst.underCards = (inst.underCards || []).concat([pl.deck.shift()]);
            inst.under = (inst.under || 0) + 1;
            inst.boosted = true;
            pl.putUnder = (pl.putUnder || 0) + 1;
            fireEvent(s, who, 'putUnder', inst);
            fireEvent(s, who, 'boostUsed', inst);
            break;
        }
        case 'move': {
            const inst = findInst(s, who, a.id);
            const loc = findInst(s, who, a.loc);
            if (!inst || !loc) break;
            payInk(pl, moveCostFor(inst, loc, pl)); if (inst.card.moveDiscOnce) (pl.moveDiscUsed ||= {})[inst.id] = true;
            inst.at = loc.id;
            triggerEffects(s, who, inst.card, 'selfMoved', null, inst);
            triggerEffects(s, who, loc.card, 'moveHere', null, loc);
            fireEvent(s, who, 'charMoved', inst);
            break;
        }
        case 'end':
            endTurn(s);
            break;
        default:
            throw new Error(`Action inconnue : ${a.t}`);
    }
    refreshStatics(s);
    return s;
}
