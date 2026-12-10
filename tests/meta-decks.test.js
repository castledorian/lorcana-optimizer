import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
globalThis.fetch = async url => {
    const file = path.join(root, String(url));
    return { ok: fs.existsSync(file), status: 404, json: async () => JSON.parse(fs.readFileSync(file, 'utf8')) };
};
const { default: cardDB } = await import('../js/core/card-database.js');
const { parseHeader, splitMetaPaste, importMetaDecks, isBlocking } = await import('../js/core/meta-decks.js');

before(async () => { await cardDB.load('en'); });

const FR_DECK = `4 Coco Lapin - Paladin mellifique
2 Tigrou - Barbare mellifique
4 Petit Gourou - Roublard mellifique
2 Jean-Christophe - Sage mellifique
4 Maman Gourou - Barde mellifique
4 Winnie l'Ourson - Archimage mellifique
4 Winnie l'Ourson & Porcinet - Mages mellifiques
4 Porcinet - Apprenti mage mellifique
2 La Forêt des Rêves Bleus - Campement mellifique
2 Lumpy - Druide mellifique
4 Jean-Christophe - Se joint à la bataille
4 Maître Hibou - Rôdeur mellifique
4 LIBÉRÉE, DÉLIVRÉE
4 Deux trois bons amis
4 Pocahontas - Suit le vent
2 Grignotin - Cuisinier mellifique
2 Que sais-je faire d'autre ?
4 Bourriquet - Érudit mellifique`;

test("l'en-tête donne archétype, taux de victoire et parties, dans plusieurs écritures", () => {
    assert.deepEqual(parseHeader('Amber/Steel | WR 54.2 | 1200 parties'), { archetype: 'Amber/Steel', winrate: 54.2, games: 1200 });
    assert.deepEqual(parseHeader('Ruby Sapphire | 51,3 % | 1 845 games'), { archetype: 'Ruby Sapphire', winrate: 51.3, games: 1845 });
    assert.deepEqual(parseHeader('Seulement un nom'), { archetype: 'Seulement un nom', winrate: null, games: null });
});

test('le texte collé est découpé en un bloc par en-tête « === »', () => {
    const blocks = splitMetaPaste(`texte avant ignoré\n=== A | 50%\n4 X\n=== B ===\n2 Y\n`);
    assert.deepEqual(blocks.map(b => b.archetype), ['A', 'B']);
    assert.match(blocks[0].text, /4 X/);
    assert.doesNotMatch(blocks[0].text, /2 Y/);
});

test('un deck collé en français est stocké en anglais (noms du moteur) avec ses couleurs', async () => {
    const { decks, problems } = await importMetaDecks(`=== Hunny | WR 55 | 300 parties\n${FR_DECK}`, cardDB);
    assert.deepEqual(problems, []);
    assert.equal(decks.length, 1);
    const d = decks[0];
    assert.equal(d.total, 60);
    assert.equal(d.winrate, 55);
    assert.equal(d.games, 300);
    const names = Object.fromEntries(d.entries.map(e => [e.fullName, e.quantity]));
    assert.equal(names['Rabbit - Hunny Paladin'], 4);
    assert.equal(names['Let It Go'], 4);
    assert.ok(d.colors.includes('Amber') && d.colors.includes('Sapphire'));
});

test('une carte inconnue ou un deck incomplet bloque l\'enregistrement', async () => {
    const { problems } = await importMetaDecks(`=== Faux\n4 Carte Qui N Existe Pas Du Tout\n4 Let It Go`, cardDB);
    assert.ok(problems.some(p => p.kind === 'inconnue' && isBlocking(p)));
    assert.ok(problems.some(p => /contient 4 cartes/.test(p.detail) && isBlocking(p)));
});

const { deckSimilarity, closestMetaDecks, sourceLabel } = await import('../js/core/meta-decks.js');

test('similarité et deck méta le plus proche, avec cartes manquantes et en trop', () => {
    const A = [{ fullName: 'X', quantity: 4 }, { fullName: 'Y', quantity: 56 }];
    const B = [{ fullName: 'X', quantity: 2 }, { fullName: 'Z', quantity: 58 }];
    assert.equal(deckSimilarity(A, A), 1);
    assert.equal(deckSimilarity(A, B), 2 / 60);
    const metas = [{ archetype: 'B', entries: B }, { archetype: 'A', entries: A }];
    const mine = [{ fullName: 'X', quantity: 4 }, { fullName: 'Y', quantity: 50 }, { fullName: 'W', quantity: 6 }];
    const [best] = closestMetaDecks(mine, metas, 1);
    assert.equal(best.deck.archetype, 'A');
    assert.deepEqual(best.missing, [{ fullName: 'Y', quantity: 6 }]);
    assert.deepEqual(best.extra, [{ fullName: 'W', quantity: 6 }]);
});

test('la source affichée cite le site, le format et la date de collecte', () => {
    assert.equal(sourceLabel({ source: 'duels.ink', format: 'Infinity BO1', collected: '2026-12-10' }), 'duels.ink · Infinity BO1 · collecté le 10/12/2026');
});

test('le magasin méta charge meta/decks.json avec sa source, et ignore un fichier « sample »', async () => {
    const { default: metaStore } = await import('../js/core/meta-store.js');
    const saved = globalThis.fetch;
    const files = {
        'meta/decks.json': { source: 'duels.ink', url: 'https://duels.ink/stats/infinity-bo1', format: 'Infinity BO1', collected: '2026-12-10', decks: [{ archetype: 'A', colors: ['Amber'], entries: [{ fullName: 'X', quantity: 60 }] }] }
    };
    globalThis.fetch = async url => ({ ok: !!files[url], json: async () => files[url] });
    try {
        await metaStore.load();
        assert.equal(metaStore.hasDecks, true);
        assert.equal(metaStore.decksInfo.source, 'duels.ink');
        assert.equal(metaStore.hasData, false);
    } finally { globalThis.fetch = saved; }
});
