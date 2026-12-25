// js/analyzers/run.js
// Lance un calcul d'analyse hors du fil principal : l'interface reste fluide pendant les simulations.
import { runTask } from './tasks.js';
import { cardInks } from '../core/card-fields.js';

/** Champs utiles au calcul (le texte de recherche, les images… restent dans la page). */
const slim = c => ({
    id: c.id, fullName: c.fullName, type: c.type, cost: c.cost, inkwell: c.inkwell, lore: c.lore,
    strength: c.strength, willpower: c.willpower, subtypes: c.subtypes, subtypesText: c.subtypesText,
    fullText: c.fullText, effects: c.effects, keywordAbilities: c.keywordAbilities, color: c.color,
    playable: c.playable, allowedInFormats: c.allowedInFormats,
    ...('maxCopiesInDeck' in c ? { maxCopiesInDeck: c.maxCopiesInDeck } : {})
});

export function buildPayload(task, deck, cardDB, { metaStore } = {}) {
    const mine = deck.cards.map(({ fullName }) => cardDB.getCardById(fullName)).filter(Boolean);
    let cards = mine;
    const winrates = {};
    if (task === 'replace') {
        // Seules les cartes des encres du deck peuvent être proposées.
        const inks = new Set(mine.flatMap(cardInks));
        cards = mine.concat(cardDB.cards.filter(c => cardInks(c).every(i => inks.has(i))));
        if (metaStore?.getCardWinrate) {
            cards.forEach(c => {
                const wr = metaStore.getCardWinrate(c.fullName, c.id);
                if (typeof wr === 'number') winrates[c.fullName] = wr;
            });
        }
    }
    const known = new Set(mine.map(c => c.fullName));
    return { deck: deck.cards.filter(c => known.has(c.fullName)).map(e => ({ ...e })), cards: cards.map(slim), winrates };
}

/** @returns {{ promise: Promise<any>, cancel: () => void }} */
export function runAnalysis(task, payload, onProgress) {
    let worker = null;
    try { worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' }); } catch (_) { /* repli */ }
    if (!worker) {
        const promise = new Promise(resolve => setTimeout(resolve, 30)).then(() => runTask(task, payload, onProgress));
        return { promise, cancel: () => {} };
    }
    const promise = new Promise((resolve, reject) => {
        worker.onmessage = ({ data }) => {
            if (data.type === 'progress') { onProgress?.(data.ratio); return; }
            worker.terminate();
            if (data.type === 'done') resolve(data.result); else reject(new Error(data.message));
        };
        worker.onerror = e => { worker.terminate(); reject(new Error(e.message || 'Erreur de calcul')); };
        worker.postMessage({ task, payload });
    });
    return { promise, cancel: () => worker.terminate() };
}
