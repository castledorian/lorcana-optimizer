import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { isPlayableCard, markPlayability, compareSetCodesDesc, unplayableReason } from '../js/core/playability.js';

const root = path.resolve(import.meta.dirname, '..');

test('les méchants des boîtes de quête sont injouables', () => {
    assert.equal(isPlayableCard({ color: '', setCode: 'Q1' }), false);
    assert.equal(isPlayableCard({ color: 'Amber', setCode: 'Q2' }), false);
    assert.ok(unplayableReason({ color: '', setCode: 'Q1' }).includes('Quest'));
    assert.equal(isPlayableCard({ color: 'Amber', setCode: '14' }), true);
    assert.equal(unplayableReason({ color: 'Amber', setCode: '1' }), null);
});

test('tri des extensions : la plus récente d’abord, quêtes à la fin', () => {
    assert.deepEqual(['1', 'Q1', '14', '2', '10', 'Q2'].sort(compareSetCodesDesc), ['14', '10', '2', '1', 'Q2', 'Q1']);
});

for (const lang of ['en', 'fr', 'de', 'it']) {
    test(`data/${lang}.json : classement jouable / injouable cohérent`, () => {
        const data = JSON.parse(fs.readFileSync(path.join(root, 'data', `${lang}.json`), 'utf8'));
        const cards = markPlayability(data.cards);
        const unplayable = cards.filter(c => !c.playable);
        assert.ok(cards.length > 2000);
        // Toutes les cartes sans encre sont classées injouables, et les injouables viennent des quêtes.
        cards.filter(c => !c.color).forEach(c => assert.equal(c.playable, false));
        unplayable.forEach(c => assert.ok(!c.color || /^Q/.test(c.setCode), c.fullName));
    });
}

import { compareCardsBySetDesc } from '../js/core/playability.js';
test('tri des cartes : extension 14 en tête, numéro croissant', () => {
    const cards = [{ setCode: '1', number: 5 }, { setCode: '14', number: 2 }, { setCode: '14', number: 1 }, { setCode: 'Q3', number: 1 }];
    assert.deepEqual(cards.sort(compareCardsBySetDesc).map(c => `${c.setCode}#${c.number}`), ['14#1', '14#2', '1#5', 'Q3#1']);
});
