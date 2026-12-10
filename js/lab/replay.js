// js/lab/replay.js
// Rejoue une partie simulée en gardant le journal des actions, pour comprendre pourquoi un deck gagne ou perd.
import { playMatch } from '../engine/match.js';

const nameOf = c => (c && (c.name || c.fullName)) || '?';
const inst = (s, who, id) => s.p[who].play.find(i => i.id === id) || s.p[1 - who].play.find(i => i.id === id);

/** Phrase lisible pour une action, décrite AVANT son application (les index de main sont encore valides). */
export function describeAction(s, a) {
    const who = s.active, pl = s.p[who];
    const hand = h => nameOf(pl.hand[h]);
    switch (a.t) {
        case 'ink': return a.from === 'discard' ? `met ${nameOf(pl.discard[a.h])} (défausse) dans l’encrier` : `encre ${hand(a.h)}`;
        case 'play': return `joue ${hand(a.h)}${a.alt ? ' (coût alternatif)' : ''}${a.target != null && inst(s, who, a.target) ? ` sur ${nameOf(inst(s, who, a.target).card)}` : ''}`;
        case 'playDisc': return `joue ${nameOf(pl.discard[a.d])} depuis la défausse`;
        case 'shift': return `Shift ${hand(a.h)} sur ${nameOf(inst(s, who, a.on)?.card)}`;
        case 'sing': return `${nameOf(inst(s, who, a.by)?.card)} chante ${hand(a.h)}`;
        case 'quest': return `${nameOf(inst(s, who, a.id)?.card)} part en quête`;
        case 'challenge': return `${nameOf(inst(s, who, a.id)?.card)} défie ${nameOf(inst(s, 1 - who, a.target)?.card)}`;
        case 'move': return `${nameOf(inst(s, who, a.id)?.card)} rejoint ${nameOf(inst(s, who, a.loc)?.card)}`;
        case 'activate': return `active la capacité de ${nameOf(inst(s, who, a.id)?.card)}`;
        case 'boost': return `Boost sur ${nameOf(inst(s, who, a.id)?.card)}`;
        case 'playUnder': return `joue une carte sous ${nameOf(inst(s, who, a.id)?.card)}`;
        case 'end': return 'termine son tour';
        default: return a.t;
    }
}

/** Instantané du plateau d'un joueur. */
function snapshot(s, who) {
    const pl = s.p[who];
    return {
        lore: pl.lore, hand: pl.hand.length, deck: pl.deck.length, ink: pl.inkwell.length,
        board: pl.play.map(i => ({ name: nameOf(i.card), damage: i.damage || 0, exerted: !!i.exerted }))
    };
}

/**
 * Joue une partie et renvoie { result, log } ; log = liste de { turn, who, text, lore:[a,b], snap:[j0, j1] } (snap après l'action).
 */
export function replayMatch(deckA, deckB, opts = {}) {
    const log = [];
    let pending = null;
    const flush = s => { if (pending) { pending.lore = [s.p[0].lore, s.p[1].lore]; pending.snap = [snapshot(s, 0), snapshot(s, 1)]; log.push(pending); pending = null; } };
    const result = playMatch(deckA, deckB, {
        ...opts,
        onAction: (s, a) => { flush(s); pending = { turn: s.turn, who: s.active, text: describeAction(s, a) }; }
    });
    // La dernière action n'a pas de suite : on complète avec l'état final reconstitué grâce au résultat
    if (pending) { pending.lore = result.lore; pending.snap = null; log.push(pending); pending = null; }
    return { result, log };
}

/** Moments clés : changements de lore ≥ 2 en une action et premier tour où un joueur mène. */
export function keyMoments(log) {
    const out = [];
    for (let i = 1; i < log.length; i++) {
        const dl = [log[i].lore[0] - log[i - 1].lore[0], log[i].lore[1] - log[i - 1].lore[1]];
        for (const w of [0, 1]) if (dl[w] >= 2) out.push({ index: i, text: `+${dl[w]} lore pour le joueur ${w + 1}`, entry: log[i] });
    }
    return out;
}
