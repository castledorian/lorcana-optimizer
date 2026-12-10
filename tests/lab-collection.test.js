import test from 'node:test';
import assert from 'node:assert/strict';
import { loadCollection, saveCollection, mergeCollection, missingFor, rankDecks } from '../js/lab/collection.js';

const mem = () => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }; };

test('persistance et nettoyage', () => {
    const st = mem();
    saveCollection({ A: 3, B: 9, C: 0, D: -1 }, st);
    assert.deepEqual(loadCollection(st), { A: 3, B: 4 });
    assert.deepEqual(loadCollection({ getItem: () => 'pas du json', setItem() {} }), {});
});

test('mergeCollection plafonne à 4 et peut remplacer', () => {
    assert.deepEqual(mergeCollection({ A: 3 }, [{ fullName: 'A', quantity: 3 }, { fullName: 'B', quantity: 1 }]), { A: 4, B: 1 });
    assert.deepEqual(mergeCollection({ A: 3 }, [{ fullName: 'B', quantity: 2 }], { replace: true }), { B: 2 });
});

test('missingFor et rankDecks', () => {
    const owned = { A: 4, B: 1 };
    const m = missingFor([{ fullName: 'A', quantity: 4 }, { fullName: 'B', quantity: 3 }, { fullName: 'C', quantity: 2 }], owned);
    assert.deepEqual(m.missing, [{ fullName: 'B', quantity: 2 }, { fullName: 'C', quantity: 2 }]);
    assert.equal(m.missingTotal, 4); assert.equal(m.owned, 5); assert.equal(m.total, 9);
    const ranked = rankDecks([
        { archetype: 'loin', winrate: 60, entries: [{ fullName: 'C', quantity: 4 }] },
        { archetype: 'complet', winrate: 50, entries: [{ fullName: 'A', quantity: 4 }] },
        { archetype: 'complet fort', winrate: 55, entries: [{ fullName: 'A', quantity: 4 }] }
    ], owned);
    assert.deepEqual(ranked.map(r => r.deck.archetype), ['complet fort', 'complet', 'loin']);
    assert.equal(ranked[0].missingTotal, 0);
});
