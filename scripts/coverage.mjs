// Compteur de couverture du moteur : part des cartes dont tout le texte est modélisé.
// Usage : node scripts/coverage.mjs [fichier-de-sortie.md]
import fs from 'fs';
import { toEngineCard } from '../js/engine/cards.js';
import { isCoreLegal, isPlayable } from '../js/optimizer/replacement-suggester.js';
import { markPlayability } from '../js/core/playability.js';

const data = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url)));
const all = markPlayability(data.cards);
const seen = new Set();
const unique = all.filter(c => !seen.has(c.fullName) && seen.add(c.fullName));
const playable = unique.filter(isPlayable);
const core = playable.filter(isCoreLegal);

function measure(list) {
    const rows = list.map(c => ({ c, e: toEngineCard(c) }));
    const done = rows.filter(r => r.e.complete).length;
    return { rows, done, total: rows.length, pct: rows.length ? (100 * done / rows.length) : 100 };
}
const mAll = measure(playable), mCore = measure(core);
const line = (label, m) => `${label} : ${m.done} / ${m.total} cartes entièrement modélisées (${m.pct.toFixed(1)} %)`;
console.log(line('Core', mCore));
console.log(line('Toutes cartes jouables', mAll));

if (process.argv[2]) {
    const heads = new Map();
    for (const { c, e } of mCore.rows) for (const u of e.unparsed || []) {
        const key = u.slice(0, 70);
        (heads.get(key) || heads.set(key, []).get(key)).push(c.fullName);
    }
    const sorted = [...heads].sort((a, b) => b[1].length - a[1].length);
    const out = [
        '# Couverture du moteur',
        '', line('Core', mCore), line('Toutes cartes jouables', mAll), '',
        '## Cartes Core restantes (texte non modélisé)', '',
        ...mCore.rows.filter(r => !r.e.complete).map(r => `- ${r.c.fullName} : ${(r.e.unparsed || []).join(' / ')}`)
    ];
    fs.writeFileSync(process.argv[2], out.join('\n'));
    console.log(`Détail écrit dans ${process.argv[2]} (${sorted.length} formulations distinctes)`);
}
