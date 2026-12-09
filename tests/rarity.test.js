import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { rarityRank } from '../js/core/rarity.js';

const root = path.resolve(import.meta.dirname, '..');

test('ordre des raretés', () => {
    const order = ['Common', 'Uncommon', 'Rare', 'Super Rare', 'Legendary', 'Epic', 'Enchanted', 'Iconic', 'Special'];
    const ranks = order.map(r => rarityRank({ rarity: r }));
    assert.deepEqual(ranks, [...ranks].sort((a, b) => a - b));
    assert.equal(new Set(ranks).size, order.length);
});

for (const lang of ['en', 'fr', 'de', 'it']) {
    test(`data/${lang}.json : toutes les raretés sont reconnues`, () => {
        const data = JSON.parse(fs.readFileSync(path.join(root, 'data', `${lang}.json`), 'utf8'));
        const unknown = new Set(data.cards.filter(c => rarityRank(c) === 0).map(c => c.rarity));
        assert.deepEqual([...unknown], []);
    });
}

test('mêmes raretés dans toutes les langues pour une même carte', () => {
    const load = l => JSON.parse(fs.readFileSync(path.join(root, 'data', `${l}.json`), 'utf8')).cards;
    // Les réimpressions « Special » en anglais ont la rareté d'origine dans les autres langues : on les exclut.
    const en = new Map(load('en').filter(c => c.rarity !== 'Special').map(c => [`${c.setCode}#${c.number}`, rarityRank(c)]));
    let diff = 0, total = 0;
    for (const c of load('fr')) { const r = en.get(`${c.setCode}#${c.number}`); if (r && c.rarity !== 'Spécial') { total++; if (r !== rarityRank(c)) diff++; } }
    assert.ok(diff / total < 0.01, `${diff}/${total} différences`);
});
