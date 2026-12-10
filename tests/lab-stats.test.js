import test from 'node:test';
import assert from 'node:assert/strict';
import { wilson, scoreOf, matchupMatrix, overall, compareVersions, swapCard } from '../js/lab/stats.js';

test('wilson : encadre la proportion et se resserre avec n', () => {
    const a = wilson(50, 100), b = wilson(500, 1000);
    assert.ok(a.lo < 0.5 && a.hi > 0.5);
    assert.ok(b.hi - b.lo < a.hi - a.lo);
    assert.deepEqual([wilson(0, 0).lo, wilson(0, 0).hi], [0, 1]);
});

test('scoreOf compte un nul pour une demi-victoire', () => {
    assert.equal(scoreOf({ wins: [3, 1], draws: 2 }), 4);
});

const fake = rate => async (a, b, { games }) => ({ games, wins: [Math.round(games * (typeof rate === 'number' ? rate : rate[a])), 0], draws: 0 });

test('matchupMatrix et overall agrègent les adversaires', async () => {
    const rows = await matchupMatrix('x', [{ name: 'A', deck: 'a' }, { name: 'B', deck: 'b' }], { games: 100, simulate: fake(0.6) });
    assert.equal(rows.length, 2);
    assert.equal(rows[0].score, 60);
    assert.equal(overall(rows).games, 200);
    assert.ok(Math.abs(overall(rows).p - 0.6) < 1e-9);
});

test('compareVersions : écart significatif si une version est nettement meilleure', async () => {
    const rate = { good: 0.7, bad: 0.4 };
    const r = await compareVersions('good', 'bad', [{ name: 'O', deck: 'o' }], { games: 400, simulate: fake(rate) });
    assert.ok(Math.abs(r.diff - 0.3) < 1e-9);
    assert.equal(r.significant, true);
    const same = await compareVersions('good', 'good', [{ name: 'O', deck: 'o' }], { games: 400, simulate: fake(rate) });
    assert.equal(same.significant, false);
});

test('swapCard', () => {
    const e = [{ fullName: 'A', quantity: 4 }, { fullName: 'B', quantity: 1 }];
    assert.deepEqual(swapCard(e, 'B', 'C'), [{ fullName: 'A', quantity: 4 }, { fullName: 'C', quantity: 1 }]);
    assert.deepEqual(swapCard(e, 'A', 'B', 2).find(x => x.fullName === 'B').quantity, 3);
    assert.equal(swapCard(e, 'Z', 'A'), null);
    assert.equal(e[0].quantity, 4);
});
