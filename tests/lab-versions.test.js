import test from 'node:test';
import assert from 'node:assert/strict';
import { listVersions, saveVersion, deleteVersion, diffCards } from '../js/lab/versions.js';

const mem = () => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }; };

test('sauvegarde, liste (récent en premier) et suppression', () => {
    const st = mem();
    assert.deepEqual(listVersions(st), []);
    const a = saveVersion('v1', [{ fullName: 'A', quantity: 4 }, { fullName: 'Z', quantity: 0 }], st, 1000);
    const b = saveVersion('', [{ fullName: 'B', quantity: 2 }], st, 2000);
    const l = listVersions(st);
    assert.equal(l.length, 2);
    assert.equal(l[0].id, b.id);
    assert.equal(l[0].name, 'Version 2');
    assert.deepEqual(a.cards, [{ fullName: 'A', quantity: 4 }]);
    deleteVersion(a.id, st);
    assert.equal(listVersions(st).length, 1);
});

test('stockage corrompu ou absent', () => {
    assert.deepEqual(listVersions({ getItem: () => '{pas du json', setItem() {} }), []);
    assert.deepEqual(listVersions(null), []);
});

test('plafonné à 30 versions', () => {
    const st = mem();
    for (let i = 0; i < 35; i++) saveVersion(`v${i}`, [{ fullName: 'A', quantity: 1 }], st, i);
    assert.equal(listVersions(st).length, 30);
    assert.equal(listVersions(st)[0].name, 'v34');
});

test('diffCards', () => {
    const d = diffCards([{ fullName: 'A', quantity: 4 }, { fullName: 'B', quantity: 2 }, { fullName: 'C', quantity: 1 }], [{ fullName: 'A', quantity: 3 }, { fullName: 'C', quantity: 1 }, { fullName: 'D', quantity: 2 }]);
    assert.deepEqual(d.added, [{ fullName: 'D', quantity: 2 }]);
    assert.deepEqual(d.removed, [{ fullName: 'B', quantity: 2 }]);
    assert.deepEqual(d.changed, [{ fullName: 'A', from: 4, to: 3 }]);
});
