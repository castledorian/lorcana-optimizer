// js/engine/ai.js
// Joueur automatique : à chaque tour, explore toutes les suites d'actions légales (arbre de
// recherche avec élagage des doublons et budget de nœuds), évalue la position obtenue en fin
// de tour et joue la meilleure suite. Aucune information cachée n'est utilisée (ni la main
// adverse, ni l'ordre du deck).
import { kw, numKw, cloneState, applyAction, legalActions, opp, isCharacter, isLocation, strengthOf, loreOf, willpowerOf, readyInk, LORE_TO_WIN, HAND_SIZE } from './rules.js';

const WIN = 1e6;

/* ------------------------------------------------------------------ */
/* Évaluation d'une position du point de vue de `me`                   */
/* ------------------------------------------------------------------ */

/** Poids de l'évaluation (réglés par parties d'auto-jeu, voir scripts/tune-ai.mjs). */
export const DEFAULT_WEIGHTS = { lore: 10, endgame: 6, charLore: 3.2, charStr: 1.1, charHp: 0.9, hand: 1.8, oppHand: 1.2, ink: 6, oppInk: 0.6, idleInk: 0.5, oppBoard: 1.05, location: 4, threatWin: 400, threatNear: 25, overflow: 1, risk: 0, oppLoreChar: 8 };
let W = DEFAULT_WEIGHTS;

const loreValue = l => l * W.lore + (l > 14 ? (l - 14) * W.endgame : 0);

function charValue(i) {
    const c = i.card;
    const hp = Math.max(1, willpowerOf(i) - i.damage);
    let v = loreOf(i) * W.charLore + strengthOf(i) * W.charStr + hp * W.charHp;
    if (c.evasive) v += 1.5 + c.lore * 0.8;
    if (c.bodyguard) v += 1.2;
    if (c.ward) v += 2;
    if (c.resist) v += c.resist * 1.2;
    if (c.challenger) v += c.challenger * 0.6;
    if (c.rush) v += 0.5;
    if (c.support) v += 0.5;
    if (c.reckless) v -= 1.5;
    return v * (0.55 + 0.45 * (hp / Math.max(1, willpowerOf(i))));
}

/** Lore que l'adversaire peut marquer à son prochain tour (tous ses personnages seront secs et prêts). */
function nextTurnPotential(s, who) {
    const pl = s.p[who];
    let lore = 0;
    for (const i of pl.play) {
        if (isCharacter(i) && !kw(i, 'reckless')) lore += loreOf(i);
        if (isLocation(i)) lore += i.card.lore;
    }
    return lore;
}

/** Chaque encre vaut beaucoup jusqu'à 7 (courbe de jeu), puis de moins en moins. */
function inkValue(n) {
    let v = 0;
    for (let k = 1; k <= Math.min(n, 10); k++) v += k <= 7 ? W.ink : 2;
    return v;
}

function vulnerable(i, attackers) {
    const hp = willpowerOf(i) - i.damage + numKw(i, 'resist');
    return attackers.some(a => strengthOf(a) + numKw(a, 'challenger') >= hp && (!kw(i, 'evasive') || kw(a, 'evasive') || kw(a, 'alert')));
}

export function evaluate(s, me, weights = DEFAULT_WEIGHTS) {
    W = weights;
    if (s.winner === me) return WIN - s.turn;
    if (s.winner === opp(me)) return -WIN + s.turn;
    const you = s.p[me];
    const them = s.p[opp(me)];
    let v = loreValue(you.lore) - loreValue(them.lore);

    // Un personnage épuisé qu'un personnage adverse peut bannir en défiant risque de ne pas survivre.
    const attackers = W.risk ? them.play.filter(isCharacter) : [];
    for (const i of you.play) {
        if (isCharacter(i)) v += charValue(i) * (i.exerted && vulnerable(i, attackers) ? 1 - W.risk : 1);
        else if (isLocation(i)) v += i.card.lore * W.location + 1.5;
        else v += 1;
    }
    for (const i of them.play) {
        if (isCharacter(i)) v -= charValue(i) * W.oppBoard + loreOf(i) * W.oppLoreChar;
        else if (isLocation(i)) v -= i.card.lore * W.location + 1.5;
        else v -= 1;
    }
    // Ressources : cartes en main et encre (au-delà de 10 encres, plus d'intérêt)
    v += you.hand.length * W.hand - them.hand.length * W.oppHand;
    v += inkValue(you.inkwell.length) - inkValue(them.inkwell.length) * W.oppInk;
    // Encre inutilisée en fin de tour = gâchis
    v -= readyInk(you) * W.idleInk;
    // Menace : l'adversaire peut-il finir la partie à son prochain tour ?
    const threat = nextTurnPotential(s, opp(me));
    if (them.lore + threat >= LORE_TO_WIN) v -= W.threatWin;
    else if (them.lore + threat >= LORE_TO_WIN - 3) v -= W.threatNear;
    if (you.hand.length > HAND_SIZE + 3) v -= (you.hand.length - HAND_SIZE - 3) * W.overflow;
    return v;
}

/* ------------------------------------------------------------------ */
/* Recherche du meilleur tour                                           */
/* ------------------------------------------------------------------ */

function stateKey(s) {
    const pl = s.p[s.active];
    const o = s.p[opp(s.active)];
    const hand = pl.hand.map(c => c.id).sort().join(',');
    const board = x => x.play.map(i => `${i.card.id}:${i.damage}${i.under ? 'u' + i.under : ''}${i.boosted ? 'b' : ''}${i.exerted ? 'e' : ''}${i.dry ? 'd' : ''}${i.at ?? ''}:${i.tmp?.strength || 0}:${i.tmp?.lore || 0}:${i.ext?.strength || 0}:${i.ext?.lore || 0}:${Object.keys({ ...i.tmp?.kw, ...i.ext?.kw }).join('+')}`).sort().join(',');
    return `${hand}|p${pl.played}${pl.discount ? "d" + pl.discount.n + (pl.discount.kind || "") : ""}|${pl.inkwell.length}.${readyInk(pl)}${pl.inked ? 'i' : ''}|${pl.lore}|${board(pl)}|${o.lore}|${board(o)}|${o.hand.length}`;
}

/** Ordre d'exploration : les actions prometteuses d'abord (meilleur élagage du budget). */
function priority(a, s) {
    switch (a.t) {
        case 'quest': return 6;
        case 'challenge': return 7;
        case 'shift': return 8;
        case 'play': case 'sing': return 5 + (s.p[s.active].hand[a.h]?.cost || 0) / 20;
        case 'move': return 3;
        case 'boost': return 2;
        case 'activate': return 5.5;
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
export function planTurn(s, { budget = 4000, lookahead = 0, replyBudget = 400, policy = 'search', weights = DEFAULT_WEIGHTS } = {}) {
    W = weights;
    if (policy === 'random') return randomTurn(s);
    if (policy === 'greedy') return greedyTurn(s);
    const me = s.active;
    const seen = new Map();
    let nodes = 0;
    let truncated = false;
    let best = { score: -Infinity, actions: [{ t: 'end' }] };
    const finalists = []; // meilleures fins de tour, pour la réponse adverse
    const keep = (score, actions, state) => {
        if (!lookahead) return;
        finalists.push({ score, actions, state });
        finalists.sort((a, b) => b.score - a.score);
        if (finalists.length > lookahead) finalists.pop();
    };

    function visit(state, path, depth) {
        if (nodes >= budget) { truncated = true; return; }
        nodes++;
        if (state.winner !== null) {
            const score = evaluate(state, me, weights);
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
                const score = evaluate(next, me, weights);
                if (score > best.score) best = { score, actions: path.slice() };
                keep(score, path.slice(), next);
            } else {
                visit(next, path, depth + 1);
            }
            path.pop();
        }
    }
    visit(cloneState(s), [], 0);
    if (lookahead && finalists.length > 1 && best.score < WIN / 2) {
        // Réponse adverse : sur chaque finaliste, l'adversaire joue au mieux avec ce qu'il a SUR LE
        // TERRAIN (sa main est inconnue, on ne la lit pas) ; on garde la suite dont le pire cas est le meilleur.
        let bestReply = -Infinity;
        for (const f of finalists) {
            const after = cloneState(f.state);
            if (after.winner === null) {
                after.p[after.active].hand = [];
                const reply = planTurn(after, { budget: replyBudget, weights });
                for (const a of reply.actions) { applyAction(after, a); if (after.winner !== null) break; }
            }
            const score = evaluate(after, me, weights) + f.score * 0.15;
            if (score > bestReply) { bestReply = score; best = { score, actions: f.actions }; }
        }
    }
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

/* ------------------------------------------------------------------ */
/* Joueurs de référence (pour mesurer la force de l'IA)                */
/* ------------------------------------------------------------------ */

/** Joue au hasard parmi les actions légales (borne basse de force). */
function randomTurn(s) {
    const st = cloneState(s);
    const actions = [];
    for (let guard = 0; guard < 40; guard++) {
        const legal = legalActions(st);
        const a = legal[Math.floor(st.rng() * legal.length)];
        actions.push(a);
        applyAction(st, a);
        if (a.t === 'end' || st.winner !== null) break;
    }
    if (actions[actions.length - 1]?.t !== 'end') actions.push({ t: 'end' });
    return { actions, score: 0, nodes: actions.length, truncated: false };
}

/** Joueur « débutant » : encre, joue la carte la plus chère possible, quête avec tout, ne défie jamais. */
function greedyTurn(s) {
    const st = cloneState(s);
    const actions = [];
    for (let guard = 0; guard < 40; guard++) {
        const legal = legalActions(st).filter(a => a.t !== 'end');
        if (!legal.length) break;
        const rank = a => {
            if (a.t === 'ink') return 1;
            if (a.t === 'play' || a.t === 'sing') return 3 + (st.p[st.active].hand[a.h]?.cost || 0) / 10;
            if (a.t === 'quest') return 2;
            return 0;
        };
        legal.sort((x, y) => rank(y) - rank(x));
        const a = legal[0];
        if (rank(a) <= 0) break;
        actions.push(a);
        applyAction(st, a);
        if (st.winner !== null) break;
    }
    actions.push({ t: 'end' });
    return { actions, score: 0, nodes: actions.length, truncated: false };
}
