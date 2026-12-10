// js/engine/match.js
// Joue une partie complète entre deux decks avec l'IA des deux côtés.
import { createGame, createRng, applyAction, legalActions } from './rules.js';
import { planTurn, chooseMulligan } from './ai.js';

/**
 * @param {Object[]} deckA - 60 cartes moteur
 * @param {Object[]} deckB
 * @param {Object} [opts] { seed, budget, maxTurns, first, players: [optsJ0, optsJ1] } — options de planTurn par joueur (lookahead, policy: 'search' | 'greedy' | 'random')
 * @returns {{ winner: 0|1|null, reason: string, turns: number, lore: [number, number], truncatedTurns: number }}
 */
export function playMatch(deckA, deckB, { seed, rng, budget = 2500, maxTurns = 60, first, players, onAction } = {}) {
    const r = rng ?? (seed !== undefined ? createRng(seed) : Math.random);
    const s = createGame(deckA, deckB, { rng: r, first, mulligan: chooseMulligan });
    let truncatedTurns = 0;
    let guard = 0;
    while (s.winner === null && s.turn <= maxTurns && guard++ < maxTurns * 60) {
        const plan = planTurn(s, { budget, ...(players?.[s.active] || {}) });
        if (plan.truncated) truncatedTurns++;
        // Certains effets tirent au hasard (défausse aléatoire…) : la main réelle peut diverger de celle
        // simulée pendant la recherche. Avant chaque action on vérifie qu'elle est toujours légale ;
        // sinon on abandonne la suite et on replanifie depuis l'état réel (jamais d'index de main périmé).
        let interrupted = false;
        for (const a of plan.actions) {
            if (a.t !== 'end') {
                const key = JSON.stringify(a);
                if (!legalActions(s).some(l => JSON.stringify(l) === key)) { interrupted = true; break; }
            }
            onAction?.(s, a);
            applyAction(s, a);
            if (s.winner !== null) break;
        }
        // Sécurité : la suite choisie se termine toujours par la fin de tour
        if (!interrupted && s.winner === null && plan.actions[plan.actions.length - 1]?.t !== 'end') { onAction?.(s, { t: 'end' }); applyAction(s, { t: 'end' }); }
    }
    let winner = s.winner;
    let reason = s.reason;
    if (winner === null) {
        // Limite de tours : victoire à la différence de lore, sinon nul
        reason = 'turn-limit';
        if (s.p[0].lore !== s.p[1].lore) winner = s.p[0].lore > s.p[1].lore ? 0 : 1;
    }
    return { winner, reason, turns: s.turn, lore: [s.p[0].lore, s.p[1].lore], truncatedTurns, first: s.first };
}
