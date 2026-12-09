// js/engine/ai.js
// Joueur automatique : à chaque tour, explore toutes les suites d'actions légales (arbre de
// recherche avec élagage des doublons et budget de nœuds), évalue la position obtenue en fin
// de tour et joue la meilleure suite. Aucune information cachée n'est utilisée (ni la main
// adverse, ni l'ordre du deck).
import { cloneState, applyAction, legalActions, opp, isCharacter, isLocation, strengthOf, loreOf, readyInk, LORE_TO_WIN, HAND_SIZE } from './rules.js';

const WIN = 1e6;

/* ------------------------------------------------------------------ */
/* Évaluation d'une position du point de vue de `me`                   */
/* ------------------------------------------------------------------ */

const loreValue = l => l * 10 + (l > 14 ? (l - 14) * 6 : 0);

function charValue(i) {
    const c = i.card;
    const hp = Math.max(1, c.willpower - i.damage);
    let v = loreOf(i) * 3.2 + strengthOf(i) * 1.1 + hp * 0.9;
    if (c.evasive) v += 1.5 + c.lore * 0.8;
    if (c.bodyguard) v += 1.2;
    if (c.ward) v += 2;
    if (c.resist) v += c.resist * 1.2;
    if (c.challenger) v += c.challenger * 0.6;
    if (c.rush) v += 0.5;
    if (c.support) v += 0.5;
    if (c.reckless) v -= 1.5;
    return v * (0.55 + 0.45 * (hp / Math.max(1, c.willpower)));
}

/** Lore que l'adversaire peut marquer à son prochain tour (tous ses personnages seront secs et prêts). */
function nextTurnPotential(s, who) {
    const pl = s.p[who];
    let lore = 0;
    for (const i of pl.play) {
        if (isCharacter(i) && !i.card.reckless) lore += loreOf(i);
        if (isLocation(i)) lore += i.card.lore;
    }
    return lore;
}

/** Chaque encre vaut beaucoup jusqu'à 7 (courbe de jeu), puis de moins en moins. */
function inkValue(n) {
    let v = 0;
    for (let k = 1; k <= Math.min(n, 10); k++) v += k <= 7 ? 6 : 2;
    return v;
}

export function evaluate(s, me) {
    if (s.winner === me) return WIN - s.turn;
    if (s.winner === opp(me)) return -WIN + s.turn;
    const you = s.p[me];
    const them = s.p[opp(me)];
    let v = loreValue(you.lore) - loreValue(them.lore);

    for (const i of you.play) {
        if (isCharacter(i)) v += charValue(i);
        else if (isLocation(i)) v += i.card.lore * 4 + 1.5;
        else v += 1;
    }
    for (const i of them.play) {
        if (isCharacter(i)) v -= charValue(i) * 1.05;
        else if (isLocation(i)) v -= i.card.lore * 4 + 1.5;
        else v -= 1;
    }
    // Ressources : cartes en main et encre (au-delà de 10 encres, plus d'intérêt)
    v += you.hand.length * 1.8 - them.hand.length * 1.2;
    v += inkValue(you.inkwell.length) - inkValue(them.inkwell.length) * 0.6;
    // Encre inutilisée en fin de tour = gâchis
    v -= readyInk(you) * 0.5;
    // Menace : l'adversaire peut-il finir la partie à son prochain tour ?
    const threat = nextTurnPotential(s, opp(me));
    if (them.lore + threat >= LORE_TO_WIN) v -= 400;
    else if (them.lore + threat >= LORE_TO_WIN - 3) v -= 25;
    if (you.hand.length > HAND_SIZE + 3) v -= (you.hand.length - HAND_SIZE - 3) * 1;
    return v;
}

/* ------------------------------------------------------------------ */
/* Recherche du meilleur tour                                           */
/* ------------------------------------------------------------------ */

function stateKey(s) {
    const pl = s.p[s.active];
    const o = s.p[opp(s.active)];
    const hand = pl.hand.map(c => c.id).sort().join(',');
    const board = x => x.play.map(i => `${i.card.id}:${i.damage}${i.exerted ? 'e' : ''}${i.dry ? 'd' : ''}${i.at ?? ''}:${i.tmp?.strength || 0}`).sort().join(',');
    return `${hand}|${pl.inkwell.length}.${readyInk(pl)}${pl.inked ? 'i' : ''}|${pl.lore}|${board(pl)}|${o.lore}|${board(o)}|${o.hand.length}`;
}

/** Ordre d'exploration : les actions prometteuses d'abord (meilleur élagage du budget). */
function priority(a, s) {
    switch (a.t) {
        case 'quest': return 6;
        case 'challenge': return 7;
        case 'shift': return 8;
        case 'play': case 'sing': return 5 + (s.p[s.active].hand[a.h]?.cost || 0) / 20;
        case 'move': return 3;
        case 'ink': return 4;
        default: return 0;
    }
}

/**
 * Cherche la meilleure suite d'actions pour le joueur actif.
 * @param {Object} s - état courant
 * @param {Object} [opts]
 * @param {number} [opts.budget=4000] - nombre maximal de positions explorées
 * @returns {{ actions: Object[], score: number, nodes: number, truncated: boolean }}
 */
export function planTurn(s, { budget = 4000 } = {}) {
    const me = s.active;
    const seen = new Map();
    let nodes = 0;
    let truncated = false;
    let best = { score: -Infinity, actions: [{ t: 'end' }] };

    function visit(state, path, depth) {
        if (nodes >= budget) { truncated = true; return; }
        nodes++;
        if (state.winner !== null) {
            const score = evaluate(state, me);
            if (score > best.score) best = { score, actions: path.slice() };
            return;
        }
        const key = stateKey(state);
        const prev = seen.get(key);
        if (prev !== undefined && prev <= depth) return;
        seen.set(key, depth);

        const actions = legalActions(state).sort((x, y) => priority(y, state) - priority(x, state));
        for (const a of actions) {
            if (nodes >= budget) { truncated = true; return; }
            const next = cloneState(state);
            applyAction(next, a);
            path.push(a);
            if (a.t === 'end') {
                const score = evaluate(next, me);
                if (score > best.score) best = { score, actions: path.slice() };
            } else {
                visit(next, path, depth + 1);
            }
            path.pop();
        }
    }
    visit(cloneState(s), [], 0);
    return { ...best, nodes, truncated };
}

/** Mulligan : on remet les cartes chères et les non-encrables en trop. */
export function chooseMulligan(hand) {
    const back = [];
    let nonInkable = 0;
    const seen = new Set();
    for (const c of hand) {
        if (c.cost >= 6 || (c.cost >= 5 && !c.inkable)) { back.push(c); continue; }
        if (!c.inkable && ++nonInkable > 2) { back.push(c); continue; }
        if (c.cost >= 4 && seen.has(c.id)) { back.push(c); continue; }
        seen.add(c.id);
    }
    return back;
}
