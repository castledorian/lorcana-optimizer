// Validation de la force de l'IA par matchs contre des joueurs de référence (graines fixes : déterministe).
import test from 'node:test';
import assert from 'node:assert/strict';
import { toEngineCard } from '../js/engine/cards.js';
import { playMatch } from '../js/engine/match.js';

const C = (name, props = {}) => toEngineCard({ fullName: name, name, type: 'Character', cost: 2, inkwell: true, lore: 1, strength: 2, willpower: 3, ...props });
function deck(tag) {
    const list = [];
    for (let i = 0; i < 15; i++) {
        const cost = 1 + (i % 6);
        for (let k = 0; k < 4; k++) list.push(C(`${tag}${i}`, { cost, lore: 1 + (cost > 3 ? 1 : 0), strength: cost + 1, willpower: cost + 1 }));
    }
    return list;
}

function winRate(playersA, playersB, games) {
    let a = 0, decisive = 0;
    for (let g = 0; g < games; g++) {
        for (const swap of [0, 1]) {
            const players = swap ? [playersB, playersA] : [playersA, playersB];
            const r = playMatch(deck('A'), deck('B'), { seed: 500 + g, first: 0, players, budget: 600 });
            if (r.winner === null) continue;
            decisive++;
            if (r.winner === (swap ? 1 : 0)) a++;
        }
    }
    return { a, decisive, rate: decisive ? a / decisive : 0 };
}

test('l\'IA bat très largement un joueur qui joue au hasard', () => {
    const r = winRate({}, { policy: 'random' }, 8);
    assert.ok(r.decisive >= 12, `${r.decisive} parties décisives`);
    assert.ok(r.rate >= 0.9, `taux de victoire ${(r.rate * 100).toFixed(0)} %`);
});

test('l\'IA bat un joueur débutant (jamais de défi, joue le plus cher)', () => {
    const r = winRate({}, { policy: 'greedy' }, 12);
    assert.ok(r.rate >= 0.6, `taux de victoire ${(r.rate * 100).toFixed(0)} % sur ${r.decisive} parties`);
});

test('plus de recherche ne rend pas l\'IA plus faible', () => {
    const r = winRate({ budget: 1500 }, { budget: 150 }, 12);
    assert.ok(r.rate >= 0.5, `taux de victoire ${(r.rate * 100).toFixed(0)} %`);
});
