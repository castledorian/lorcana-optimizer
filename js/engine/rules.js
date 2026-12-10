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
    return { deck, hand: [], inkwell: [], play: [], discard: [], lore: 0, inked: false, played: 0, turns: 0 };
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
    const copyPlayer = pl => ({
        deck: pl.deck.slice(),
        hand: pl.hand.slice(),
        inkwell: pl.inkwell.map(i => ({ card: i.card, ready: i.ready })),
        play: pl.play.map(i => ({ ...i, stack: i.stack.slice() })),
        discard: pl.discard.slice(),
        lore: pl.lore,
        inked: pl.inked
    });
    return { ...s, p: [copyPlayer(s.p[0]), copyPlayer(s.p[1])] };
}

export const opp = i => 1 - i;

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
    }
}

/** Début de tour : redresser, étape de Mise en place (lore des lieux), pioche. */
export function startTurn(s, isFirstTurnOfGame = false) {
    const who = s.active;
    const pl = s.p[who];
    s.turn++;
    pl.inked = false;
    pl.played = 0;
    pl.turns++;
    pl.inkwell.forEach(i => { i.ready = true; });
    pl.play.forEach(i => {
        i.dry = true; i.tmp = null;
        if (!(i.card.cantReadyHand && pl.hand.length >= i.card.cantReadyHand)) i.exerted = false;
    });
    // Lore des lieux
    pl.play.forEach(i => { if (i.card.type === 'Location') addLore(s, who, i.card.lore); });
    // Pioche (le premier joueur saute celle de son premier tour)
    const skipDraw = isFirstTurnOfGame && who === s.first;
    if (!skipDraw) draw(s, who, 1);
    for (const i of pl.play.slice()) triggerEffects(s, who, i.card, 'startTurn', null);
}

export function endTurn(s) {
    if (s.winner !== null) return;
    for (const i of s.p[s.active].play.slice()) triggerEffects(s, s.active, i.card, 'endTurn', null);
    if (s.winner !== null) return;
    s.p[s.active].play.forEach(i => { i.tmp = null; });
    s.active = opp(s.active);
    startTurn(s, false);
}

/* ------------------------------------------------------------------ */
/* Aides                                                                */
/* ------------------------------------------------------------------ */

/** Coût réel d'une carte pour ce joueur (réduction du premier tour du second joueur). */
export function costOf(s, who, c) {
    const pl = s.p[who];
    const off = c.firstTurnDiscount && pl.turns === 1 && who !== s.first ? c.firstTurnDiscount : 0;
    return Math.max(0, c.cost - off);
}

export const readyInk = pl => pl.inkwell.reduce((n, i) => n + (i.ready ? 1 : 0), 0);

function payInk(pl, n) {
    for (const i of pl.inkwell) {
        if (n === 0) break;
        if (i.ready) { i.ready = false; n--; }
    }
}

export const isCharacter = i => i.card.type === 'Character';
export const isLocation = i => i.card.type === 'Location';

export function strengthOf(inst) {
    const bonus = inst.card.strengthIfUndamaged && inst.damage === 0 ? inst.card.strengthIfUndamaged : 0;
    return Math.max(0, inst.card.strength + bonus + (inst.tmp?.strength || 0));
}
export function loreOf(inst) {
    return Math.max(0, inst.card.lore + (inst.tmp?.lore || 0));
}

function findInst(s, who, id) {
    return s.p[who].play.find(i => i.id === id);
}

function banish(s, who, inst) {
    const pl = s.p[who];
    const idx = pl.play.indexOf(inst);
    if (idx < 0) return;
    pl.play.splice(idx, 1);
    pl.discard.push(...inst.stack);
    // Les personnages qui se trouvaient dans ce lieu le quittent
    if (isLocation(inst)) pl.play.forEach(c => { if (c.at === inst.id) c.at = null; });
}

function damage(s, who, inst, n) {
    if (n <= 0) return;
    inst.damage += n;
    if (inst.damage >= inst.card.willpower) banish(s, who, inst);
}

/** Cibles possibles d'un effet « chosen opposing character » (Ward = impossible à cibler). */
export function effectTargets(s, who, filter) {
    return s.p[opp(who)].play.filter(i => isCharacter(i) && !i.card.ward && !i.card.vanish && (!filter || filter(i)));
}

/* ------------------------------------------------------------------ */
/* Effets                                                               */
/* ------------------------------------------------------------------ */

function runOps(s, who, ops, targetId) {
    for (const op of ops) {
        if (s.winner !== null) return;
        switch (op.op) {
            case 'draw': draw(s, who, op.n); break;
            case 'lore': addLore(s, who, op.n); break;
            case 'oppLoseLore': s.p[opp(who)].lore = Math.max(0, s.p[opp(who)].lore - op.n); break;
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
                    pl.discard.push(worst);
                }
                break;
            }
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
            case 'damageAll': {
                for (const t of s.p[opp(who)].play.filter(isCharacter)) damage(s, opp(who), t, op.n);
                break;
            }
            case 'heal': {
                const mine = s.p[who].play.filter(i => isCharacter(i) && i.damage > 0).sort((a, b) => b.damage - a.damage)[0];
                if (mine) mine.damage = Math.max(0, mine.damage - op.n);
                break;
            }
            case 'buffStrength': {
                const mine = s.p[who].play.filter(i => isCharacter(i) && !i.exerted).sort((a, b) => b.card.strength - a.card.strength)[0]
                    || s.p[who].play.filter(isCharacter)[0];
                if (mine) mine.tmp = { ...(mine.tmp || {}), strength: (mine.tmp?.strength || 0) + op.n };
                break;
            }
            case 'ramp': {
                const pl = s.p[who];
                for (let k = 0; k < op.n && pl.deck.length; k++) pl.inkwell.push({ card: pl.deck.shift(), ready: false });
                break;
            }
            case 'exert': {
                const t = targetId != null ? findInst(s, opp(who), targetId) : null;
                if (t) t.exerted = true;
                break;
            }
            case 'damage': case 'banish': case 'bounce': {
                const t = targetId != null ? findInst(s, opp(who), targetId) : null;
                if (!t) break;
                if (op.op === 'damage') damage(s, opp(who), t, op.n);
                else if (op.op === 'banish') banish(s, opp(who), t);
                else { banish(s, opp(who), t); const last = s.p[opp(who)].discard; last.splice(last.length - t.stack.length, t.stack.length); s.p[opp(who)].hand.push(t.card); }
                break;
            }
            default: break;
        }
    }
}

function condOk(s, who, cond, card, trigger) {
    const pl = s.p[who];
    if (cond.handAtLeast != null && pl.hand.length < cond.handAtLeast) return false;
    if (cond.handAtMost != null && pl.hand.length > cond.handAtMost) return false;
    if (cond.named && !pl.play.some(i => isCharacter(i) && i.card.name === cond.named && i.card !== card)) return false;
    if (cond.playedAnother && pl.played < (trigger === 'play' ? 2 : 1)) return false;
    if (cond.oppMoreCards && s.p[opp(who)].hand.length <= pl.hand.length) return false;
    if (cond.charsAtLeast != null && pl.play.filter(isCharacter).length < cond.charsAtLeast) return false;
    return true;
}

function triggerEffects(s, who, card, trigger, targetId) {
    for (const e of card.effects) {
        if (e.trigger !== trigger) continue;
        if (e.cond && !condOk(s, who, e.cond, card, trigger)) continue;
        runOps(s, who, e.ops, targetId);
    }
}

/** Choix de cibles pour les effets d'une carte : une action par cible utile. */
function targetChoices(s, who, card, trigger) {
    const needs = card.effects.some(e => e.trigger === trigger && e.ops.some(o => o.target === 'oppCharacter'));
    if (!needs) return [null];
    const targets = effectTargets(s, who);
    if (targets.length === 0) return [null];
    const seen = new Set();
    const out = [];
    for (const t of targets) {
        const key = `${t.card.id}|${t.damage}|${t.exerted}`;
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
    return isCharacter(inst) && inst.dry && !inst.exerted && (inst.card.singer ?? inst.card.cost) >= song.cost;
}

/** Cibles légales d'un défi pour `attacker` (règles Evasive, Bodyguard, personnages épuisés, lieux). */
export function challengeTargets(s, who, attacker) {
    const enemy = s.p[opp(who)].play;
    const chars = enemy.filter(i => isCharacter(i) && i.exerted && (!i.card.evasive || attacker.card.evasive || attacker.card.alert));
    const guards = chars.filter(i => i.card.bodyguard);
    const targets = guards.length ? guards : chars;
    return targets.concat(enemy.filter(isLocation));
}

export function legalActions(s) {
    if (s.winner !== null) return [];
    const who = s.active;
    const pl = s.p[who];
    const actions = [];
    const ink = readyInk(pl);

    // Encrier : une carte encrable par tour
    if (!pl.inked) {
        const seen = new Set();
        pl.hand.forEach((c, h) => {
            if (c.inkable && !seen.has(c.id)) { seen.add(c.id); actions.push({ t: 'ink', h }); }
        });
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
        if (costOf(s, who, c) <= ink) {
            for (const target of targetChoices(s, who, c, 'play')) actions.push({ t: 'play', h, target });
            if (c.type === 'Character' && c.bodyguard) actions.push({ t: 'play', h, target: null, exerted: true });
        }
        // Shift : sur un de vos personnages portant le même nom
        if (c.type === 'Character' && c.shift != null && c.shift <= ink) {
            const seenBase = new Set();
            for (const base of pl.play) {
                if (!isCharacter(base) || base.card.name !== c.name) continue;
                const key = `${base.card.id}|${base.damage}|${base.exerted}|${base.dry}`;
                if (seenBase.has(key)) continue;
                seenBase.add(key);
                actions.push({ t: 'shift', h, on: base.id });
            }
        }
    });

    // Personnages en jeu
    const seenQuest = new Set();
    const seenChallenge = new Set();
    for (const inst of pl.play) {
        if (!isCharacter(inst) || inst.exerted) continue;
        const ready = inst.dry || inst.card.rush;
        const sig = `${inst.card.id}|${inst.damage}|${inst.dry}|${inst.at}`;
        if (inst.dry && !inst.card.reckless && !seenQuest.has(sig)) {
            seenQuest.add(sig);
            actions.push({ t: 'quest', id: inst.id });
        }
        if (ready && !seenChallenge.has(sig)) {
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
            if (isLocation(loc) && inst.at !== loc.id && loc.card.moveCost <= ink) actions.push({ t: 'move', id: inst.id, loc: loc.id });
        }
    }

    // Fin de tour : interdite tant qu'un personnage Reckless prêt peut encore défier
    const mustChallenge = pl.play.some(i => isCharacter(i) && i.card.reckless && !i.exerted && (i.dry || i.card.rush) && challengeTargets(s, who, i).length > 0);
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
    pl.play.push(inst);
    return inst;
}

export function applyAction(s, a) {
    if (s.winner !== null) return s;
    const who = s.active;
    const pl = s.p[who];
    switch (a.t) {
        case 'ink': {
            const [c] = pl.hand.splice(a.h, 1);
            pl.inkwell.push({ card: c, ready: true });
            pl.inked = true;
            break;
        }
        case 'play': case 'sing': {
            const [c] = pl.hand.splice(a.h, 1);
            pl.played++;
            if (a.t === 'play') payInk(pl, costOf(s, who, c));
            else { const singer = findInst(s, who, a.by); if (singer) singer.exerted = true; }
            if (c.type === 'Action') {
                triggerEffects(s, who, c, 'play', a.target);
                pl.discard.push(c);
            } else {
                putIntoPlay(s, who, c, { exerted: !!a.exerted });
                triggerEffects(s, who, c, 'play', a.target);
            }
            break;
        }
        case 'shift': {
            const [c] = pl.hand.splice(a.h, 1);
            pl.played++;
            payInk(pl, c.shift);
            const base = findInst(s, who, a.on);
            if (base) { putIntoPlay(s, who, c, { shiftOn: base }); triggerEffects(s, who, c, 'play', null); }
            break;
        }
        case 'quest': {
            const inst = findInst(s, who, a.id);
            if (!inst) break;
            inst.exerted = true;
            addLore(s, who, loreOf(inst));
            if (inst.card.support) {
                const mate = pl.play.filter(i => isCharacter(i) && i !== inst).sort((x, y) => y.card.strength - x.card.strength)[0];
                if (mate) mate.tmp = { ...(mate.tmp || {}), strength: (mate.tmp?.strength || 0) + strengthOf(inst) };
            }
            triggerEffects(s, who, inst.card, 'quest', null);
            break;
        }
        case 'challenge': {
            const att = findInst(s, who, a.id);
            const def = findInst(s, opp(who), a.target);
            if (!att || !def) break;
            att.exerted = true;
            const attStr = strengthOf(att) + att.card.challenger;
            const defStr = isLocation(def) ? 0 : strengthOf(def);
            // Dégâts simultanés (Resist réduit les dégâts subis)
            const toDef = Math.max(0, attStr - (def.card.resist || 0));
            const toAtt = Math.max(0, defStr - (att.card.resist || 0));
            damage(s, opp(who), def, toDef);
            damage(s, who, att, toAtt);
            if (!s.p[opp(who)].play.includes(def) && pl.play.includes(att)) triggerEffects(s, who, att.card, 'challengeBanish', null);
            break;
        }
        case 'move': {
            const inst = findInst(s, who, a.id);
            const loc = findInst(s, who, a.loc);
            if (!inst || !loc) break;
            payInk(pl, loc.card.moveCost);
            inst.at = loc.id;
            break;
        }
        case 'end':
            endTurn(s);
            break;
        default:
            throw new Error(`Action inconnue : ${a.t}`);
    }
    return s;
}
