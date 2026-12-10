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

const { nameByInks } = await import('../js/core/meta-decks.js');

test('sans en-tête, un deck par bloc séparé par une ligne vide, nommé d\'après ses encres', async () => {
    const two = `4 Let It Go (1-163)\n56 Let It Go (1-163)\n\n4 Let It Go (1-163)\n`;
    const blocks = splitMetaPaste(two);
    assert.equal(blocks.length, 2);
    assert.equal(blocks[0].archetype, '');
    const named = nameByInks([{ archetype: '', colors: ['Amber', 'Steel'] }, { archetype: '', colors: ['Amber', 'Steel'] }, { archetype: '', colors: ['Ruby', 'Sapphire'] }, { archetype: 'Nommé', colors: ['Amber'] }]);
    assert.deepEqual(named.map(d => d.archetype), ['Ambre / Acier 1', 'Ambre / Acier 2', 'Rubis / Saphir', 'Nommé']);
});

test('une référence (extension-numéro) qui ne désigne pas la carte nommée est signalée et bloque', async () => {
    const { problems } = await importMetaDecks(`=== X\n4 Let It Go (1-164)\n56 Let It Go (1-163)`, cardDB);
    assert.ok(problems.some(p => p.kind === 'ambiguë' && isBlocking(p) && /One Jump Ahead/.test(p.detail)));
});

test('un deck de 61 cartes est légal (signalé, pas bloquant), un deck de 59 bloque', () => {
    assert.equal(isBlocking({ kind: 'avertissement', detail: 'Le deck contient 61 cartes (60 attendues).' }), false);
    assert.equal(isBlocking({ kind: 'avertissement', detail: 'Le deck contient 59 cartes (60 attendues).' }), true);
});

test('meta/decks.json : chaque deck a au moins 60 cartes, 4 exemplaires max, et chaque carte existe en anglais', () => {
    const file = path.join(root, 'meta/decks.json');
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    const en = cardDB.byLanguage.get('en');
    assert.ok(data.source && data.collected && data.decks.length > 0);
    for (const d of data.decks) {
        assert.ok(d.source && d.format && d.collected, d.archetype);
        assert.ok(d.entries.reduce((s, e) => s + e.quantity, 0) >= 60, d.archetype);
        for (const e of d.entries) {
            assert.ok(e.quantity >= 1 && e.quantity <= 4, `${d.archetype} : ${e.fullName}`);
            assert.ok(en.byName.has(e.fullName), `${d.archetype} : ${e.fullName}`);
        }
    }
});

test('le texte collé conservé dans meta/sources se ré-importe à l\'identique de meta/decks.json (Core BO1)', async () => {
    const text = fs.readFileSync(path.join(root, 'meta/sources/duels-ink-core-bo1-2026-12-10.txt'), 'utf8');
    const { decks, problems } = await importMetaDecks(text, cardDB);
    assert.deepEqual(problems.filter(isBlocking), []);
    const stored = JSON.parse(fs.readFileSync(path.join(root, 'meta/decks.json'), 'utf8')).decks.filter(d => d.format === 'Core BO1');
    assert.equal(decks.length, stored.length);
    decks.forEach((d, i) => assert.deepEqual(d.entries, stored[i].entries));
});

test('page de stats copiée en entier (Ctrl+A) : archétype, decks, parties, winrate et liste de chaque bloc', async () => {
    const text = fs.readFileSync(path.join(root, 'tests/fixtures/duels-ink-page-sample.txt'), 'utf8');
    const { decks, problems } = await importMetaDecks(text, cardDB);
    assert.deepEqual(problems, []);
    assert.deepEqual(decks.map(d => [d.archetype, d.winrate, d.games, d.lists, d.total]),
        [['Amber/Steel 1', 60, 2867, 186, 60], ['Amber/Steel 2', 58.3, 1252, 94, 60]]);
    assert.ok(decks[0].entries.some(e => e.fullName === 'Cinderella - Ballroom Sensation' && e.quantity === 4));
});
