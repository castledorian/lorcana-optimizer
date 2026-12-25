import test from 'node:test';
import assert from 'node:assert/strict';
import { encodeDeck, decodeDeck, shareUrl } from '../js/lab/share.js';

// 99 au plus (Chiot dalmatien) ; la limite propre à chaque carte est appliquée au chargement du lien.
test('encode/decode aller-retour, trié, quantités bornées', () => {
    const code = encodeDeck([{ print: '305', quantity: 2 }, { print: '12', quantity: 150 }, { print: 'x', quantity: 1 }, { print: '7', quantity: 0 }]);
    assert.equal(code, '12.99,305.2');
    assert.deepEqual(decodeDeck(code), [{ print: '12', quantity: 99 }, { print: '305', quantity: 2 }]);
});

test('decodeDeck refuse les codes invalides', () => {
    for (const bad of [null, '', 'abc', '12.0', '12.100', '12.2,12.3', '12.2,,3.1', '<script>', '12.2;3.1']) assert.equal(decodeDeck(bad), null, String(bad));
    assert.equal(decodeDeck(Array.from({ length: 101 }, (_, i) => `${i}.1`).join(',')), null);
});

test('shareUrl retire paramètres et ancre existants', () => {
    assert.equal(shareUrl('https://x.io/app/index.html?d=1.1#lab', [{ print: '5', quantity: 3 }]), 'https://x.io/app/index.html?d=5.3#deck');
});
