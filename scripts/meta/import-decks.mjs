// Importe des decks méta collés à la main (voir scripts/meta/README.md) dans meta/decks.json.
// Usage : node scripts/meta/import-decks.mjs <fichier.txt> [--source duels.ink] [--url URL]
//         [--format "Infinity BO1"] [--date AAAA-MM-JJ] [--out meta/decks.json] [--append]
// Refuse d'écrire si une carte est inconnue ou ambiguë, ou si un deck n'a pas 60 cartes.
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '../..');
globalThis.fetch = async url => {
    const file = path.join(root, String(url));
    return { ok: fs.existsSync(file), status: 404, json: async () => JSON.parse(fs.readFileSync(file, 'utf8')) };
};
const { default: cardDB } = await import('../../js/core/card-database.js');
const { importMetaDecks, isBlocking } = await import('../../js/core/meta-decks.js');

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : def; };
const input = args.find((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1].startsWith('--') && args[i - 1] !== '--append'));
if (!input) { console.error('Usage : node scripts/meta/import-decks.mjs <fichier.txt> [--source …] [--url …] [--format …] [--date …] [--append]'); process.exit(2); }

const out = path.resolve(root, opt('out', 'meta/decks.json'));
const meta = {
    source: opt('source', 'duels.ink'),
    url: opt('url', 'https://duels.ink/stats/infinity-bo1'),
    format: opt('format', 'Infinity BO1'),
    collected: opt('date', new Date().toISOString().slice(0, 10)),
    method: 'copié-collé à la main depuis la page publique (pas de collecte automatique)'
};

await cardDB.load('en');
const { decks, problems } = await importMetaDecks(fs.readFileSync(input, 'utf8'), cardDB);
for (const p of problems) console.log(`${isBlocking(p) ? '✗' : '!'} [${p.archetype}] carte ${p.kind} : ${p.detail}`);
console.log(`${decks.length} deck(s) lus.`);
if (!decks.length || problems.some(isBlocking)) { console.error('Rien n\'a été écrit : corrigez les lignes marquées ✗.'); process.exit(1); }

const stamped = decks.map(({ total, ...d }) => ({ ...d, source: meta.source, url: meta.url, format: meta.format, collected: meta.collected }));
let previous = [];
if (args.includes('--append') && fs.existsSync(out)) previous = JSON.parse(fs.readFileSync(out, 'utf8')).decks || [];
const merged = [...previous.filter(p => !stamped.some(d => d.archetype === p.archetype && d.source === p.source)), ...stamped];
fs.writeFileSync(out, JSON.stringify({ updated: meta.collected, ...meta, decks: merged }, null, 2) + '\n');
console.log(`Écrit : ${path.relative(root, out)} (${merged.length} deck(s)).`);
