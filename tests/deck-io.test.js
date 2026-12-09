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
const { importDeckFromText, exportDeckToText, normalizeName, parseDeckLines } = await import('../js/core/deck-io.js');
const { default: Deck } = await import('../js/core/deck.js');

before(async () => { await cardDB.load('fr'); });

// Deck fourni par l'utilisateur (format duels.ink, en français)
const DECK = `4 Coco Lapin - Paladin mellifique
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

const counts = deck => Object.fromEntries(deck.cards.map(c => [c.fullName, c.quantity]));

test('le deck exemple est importé en entier, carte par carte', async () => {
    const r = await importDeckFromText(DECK, cardDB);
    assert.deepEqual(r.unknown, []);
    assert.deepEqual(r.ambiguous, []);
    assert.deepEqual(r.corrected, []);
    assert.equal(r.total, 60);
    assert.deepEqual(r.warnings, []);
    const c = counts(r.deck);
    assert.equal(c["Winnie l'Ourson - Archimage mellifique"], 4);
    assert.equal(c["Winnie l'Ourson & Porcinet - Mages mellifiques"], 4);
    assert.equal(c['Libérée, Délivrée'], 4);
    assert.equal(c["Que sais-je faire d'autre ?"], 2);
    assert.equal(Object.keys(c).length, 18);
});

test('chaque ligne retombe exactement sur la carte demandée (nom + version)', async () => {
    const r = await importDeckFromText(DECK, cardDB);
    const wanted = DECK.split('\n').map(l => normalizeName(l.replace(/^\d+\s+/, '')));
    assert.deepEqual(r.deck.cards.map(c => normalizeName(c.fullName)).sort(), wanted.sort());
});

test("la carte retenue pour un nom est l'impression de base, jamais une variante Spéciale / Enchantée", async () => {
    const r = await importDeckFromText(DECK, cardDB);
    for (const { fullName } of r.deck.cards) {
        const card = cardDB.getCardById(fullName);
        assert.ok(!/^Sp[ée]cial/i.test(card.rarity), `${fullName} → ${card.rarity}`);
        assert.ok(!/Enchant|Épique|Iconique/i.test(card.rarity), `${fullName} → ${card.rarity}`);
    }
    // « Libérée, délivrée » existe dans les extensions 1 et 11 (écrite différemment) : c'est la plus récente qui est retenue
    assert.equal(cardDB.getCardById('Libérée, Délivrée').setCode, '11');
    assert.equal(cardDB.getCardById('Tigrou - Barbare mellifique').rarity, 'Rare');
});

test('accents, casse, apostrophes typographiques, tirets longs et &amp; sont tolérés', async () => {
    const text = `4 coco lapin – paladin MELLIFIQUE
4 Winnie l’Ourson &amp; Porcinet — Mages mellifiques
2 liberee, delivree
4 Que sais-je faire d’autre ?`;
    const r = await importDeckFromText(text, cardDB);
    assert.deepEqual(r.unknown, []);
    const c = counts(r.deck);
    assert.equal(c['Coco Lapin - Paladin mellifique'], 4);
    assert.equal(c["Winnie l'Ourson & Porcinet - Mages mellifiques"], 4);
    assert.equal(c['Libérée, Délivrée'], 2); // sans majuscules : la réimpression la plus récente
    assert.equal(c["Que sais-je faire d'autre ?"], 4);
});

test('formats alternatifs : 4x, « Nom x4 », suffixe d\'extension, titres et commentaires', async () => {
    const text = `// Mon deck
Characters (4)
4x Coco Lapin - Paladin mellifique
Petit Gourou - Roublard mellifique x3
2 Lumpy - Druide mellifique (13-42)

#commentaire`;
    const r = await importDeckFromText(text, cardDB);
    assert.deepEqual(r.unknown, []);
    const c = counts(r.deck);
    assert.equal(c['Coco Lapin - Paladin mellifique'], 4);
    assert.equal(c['Petit Gourou - Roublard mellifique'], 3);
    assert.equal(c['Lumpy - Druide mellifique'], 2);
});

test('une impression précise (extension-numéro) est respectée', async () => {
    const r = await importDeckFromText('1 Nom bidon (13-5)', cardDB);
    assert.equal(r.deck.cards[0].fullName, 'Coco Lapin - Paladin mellifique');
});

test('nom sans version : accepté si unique, signalé comme ambigu sinon (jamais deviné)', async () => {
    const unique = await importDeckFromText('4 Coco Lapin', cardDB);
    assert.equal(unique.total, 0); // « Coco Lapin » seul : plusieurs versions → ambigu, jamais deviné
    assert.equal(unique.ambiguous.length, 1);
    const r = await importDeckFromText('4 Mickey Mouse', cardDB);
    assert.equal(r.total, 0);
    assert.equal(r.ambiguous.length, 1);
    assert.ok(r.ambiguous[0].candidates.length > 1);
});

test('faute de frappe : corrigée et signalée ; carte inconnue : signalée', async () => {
    const r = await importDeckFromText('4 Coco Lapin - Paladin melifique\n4 Carte Qui Nexiste Pas', cardDB);
    assert.equal(r.corrected.length, 1);
    assert.equal(r.corrected[0].to, 'Coco Lapin - Paladin mellifique');
    assert.deepEqual(r.unknown, ['Carte Qui Nexiste Pas']);
});

test('quantités : plus de 4 exemplaires plafonnés avec avertissement, lignes répétées additionnées', async () => {
    const r = await importDeckFromText('3 Coco Lapin - Paladin mellifique\n3 Coco Lapin - Paladin mellifique', cardDB);
    assert.equal(r.total, 4);
    assert.ok(r.warnings.some(w => w.includes('4 maximum')));
});

test('un deck écrit dans une autre langue est traduit dans la langue du site', async () => {
    await cardDB.load('en');
    const en = await importDeckFromText('4 Rabbit - Hunny Paladin', cardDB);
    assert.equal(en.deck.cards[0].fullName, 'Rabbit - Hunny Paladin');
    await cardDB.load('fr');
    const fr = await importDeckFromText('4 Rabbit - Hunny Paladin', cardDB);
    assert.deepEqual(fr.unknown, []);
    assert.equal(fr.deck.cards[0].fullName, 'Coco Lapin - Paladin mellifique');
});

test('export : même format que l\'import, ré-importable à l\'identique', async () => {
    const r = await importDeckFromText(DECK, cardDB);
    const text = exportDeckToText(r.deck, cardDB);
    assert.equal(text.split('\n').length, 18);
    assert.ok(text.split('\n').every(l => /^\d+ \S/.test(l)));
    const again = await importDeckFromText(text, cardDB);
    assert.deepEqual(counts(again.deck), counts(r.deck));
});

test('export d\'un deck vide : texte vide', () => {
    assert.equal(exportDeckToText(new Deck(), cardDB), '');
});

test('normalizeName / parseDeckLines', () => {
    assert.equal(normalizeName("Winnie l’Ourson &amp; Porcinet – Œuvre"), 'winnie l ourson porcinet oeuvre');
    assert.equal(parseDeckLines('Characters (3)\n3 Truc').length, 1);
});
