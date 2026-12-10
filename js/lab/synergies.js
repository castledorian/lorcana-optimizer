// js/lab/synergies.js
// Détecteur de synergies et de cartes « orphelines », sur le texte ANGLAIS des cartes.
// entries : [{ card, quantity }] avec card = carte anglaise (fullName, name, type, subtypes, fullText, cost).

const GENERIC = new Set(['character', 'action', 'item', 'location', 'song', 'storyborn', 'dreamborn', 'floodborn', 'hero', 'villain', 'ally']);
const TRAIT_WORDS = '[A-Z][a-z]+';

const traitsOf = c => (Array.isArray(c.subtypes) ? c.subtypes : []).map(s => s.toLowerCase());
const textOf = c => String(c.fullText || '').replace(/\s+/g, ' ');

/** Cartes (exemplaires) qui portent la classification `trait`. */
const supplyTrait = (entries, trait, except) => entries.reduce((s, e) => s + (e.card !== except && traitsOf(e.card).includes(trait) ? e.quantity : 0), 0);

export function analyzeSynergies(entries) {
    const out = { groups: [], chains: [], payoffs: [], orphans: [], songs: null, items: null, locations: null };

    // 1. Classifications partagées
    const counts = new Map();
    for (const { card, quantity } of entries) for (const t of traitsOf(card)) if (!GENERIC.has(t)) counts.set(t, (counts.get(t) || 0) + quantity);
    out.groups = [...counts].filter(([, n]) => n >= 6).map(([trait, count]) => ({ trait, count })).sort((a, b) => b.count - a.count);

    // 2. Chaînes de Shift : chaque carte avec Shift doit avoir des cartes de base (même nom, ou la classification demandée)
    for (const { card, quantity } of entries) {
        const text = textOf(card);
        const m = text.match(/(?:^|\s)(?:(Universal|Puppy|Floodborn|Hero|Villain|[A-Z][a-z]+) )?Shift (\d+)/);
        if (!m || card.type !== 'Character') continue;
        const bases = entries.reduce((s, e) => s + (e.card !== card && e.card.type === 'Character' && e.card.name === card.name && e.card.cost < card.cost ? e.quantity : 0), 0);
        const trait = m[1] && m[1] !== 'Universal' ? m[1].toLowerCase() : null;
        const byTrait = trait ? supplyTrait(entries, trait, card) : 0;
        const total = bases + byTrait;
        out.chains.push({ name: card.fullName, quantity, bases: total, ok: total >= 3 || m[1] === 'Universal' });
    }

    // 3. Cartes qui récompensent une classification (« your Princess characters », « another Pirate character »…) et leurs partenaires
    const seen = new Set();
    for (const { card } of entries) {
        const text = textOf(card);
        for (const mm of text.matchAll(new RegExp(`(?:your|each|another|other|chosen|a|an) (?:other )?(${TRAIT_WORDS}) characters?`, 'g'))) {
            const trait = mm[1].toLowerCase();
            if (GENERIC.has(trait) || ['opposing', 'damaged', 'exerted', 'ready'].includes(trait)) continue;
            const key = card.fullName + trait;
            if (seen.has(key)) continue; seen.add(key);
            const supply = supplyTrait(entries, trait, card);
            out.payoffs.push({ card: card.fullName, need: trait, supply });
            if (supply < 3) out.orphans.push({ card: card.fullName, reason: `récompense les « ${trait} » mais le deck n’en compte que ${supply} autre(s)` });
        }
    }

    // 4. Chansons et chanteurs
    const songs = entries.filter(e => (e.card.subtypes || []).includes('Song')).reduce((s, e) => s + e.quantity, 0);
    const singers = entries.filter(e => /Singer \d+/.test(textOf(e.card))).reduce((s, e) => s + e.quantity, 0);
    if (songs || singers) {
        out.songs = { songs, singers };
        if (songs >= 4 && singers < 3) out.orphans.push({ card: 'Chansons', reason: `${songs} chansons mais seulement ${singers} chanteur(s) (Singer) pour les jouer gratuitement` });
        if (singers >= 4 && songs < 3) out.orphans.push({ card: 'Chanteurs', reason: `${singers} chanteurs (Singer) mais seulement ${songs} chanson(s)` });
    }

    // 5. Objets et lieux
    const items = entries.filter(e => e.card.type === 'Item').reduce((s, e) => s + e.quantity, 0);
    const itemPayoff = entries.filter(e => /\bitems?\b/i.test(textOf(e.card)) && e.card.type !== 'Item').reduce((s, e) => s + e.quantity, 0);
    out.items = { items, payoff: itemPayoff };
    if (itemPayoff >= 4 && items < 4) out.orphans.push({ card: 'Objets', reason: `${itemPayoff} cartes parlent d’objets mais le deck n’en joue que ${items}` });
    const locations = entries.filter(e => e.card.type === 'Location').reduce((s, e) => s + e.quantity, 0);
    const locPayoff = entries.filter(e => /\blocations?\b/i.test(textOf(e.card)) && e.card.type !== 'Location').reduce((s, e) => s + e.quantity, 0);
    out.locations = { locations, payoff: locPayoff };
    if (locPayoff >= 4 && locations < 3) out.orphans.push({ card: 'Lieux', reason: `${locPayoff} cartes parlent de lieux mais le deck n’en joue que ${locations}` });

    // 6. Cartes qui exigent un personnage nommé absent du deck
    for (const { card } of entries) {
        for (const mm of textOf(card).matchAll(/character named ([A-Z][\w'.-]*(?: [A-Z][\w'.-]*)*)/g)) {
            const name = mm[1];
            if (!entries.some(e => e.card.type === 'Character' && e.card.name === name)) out.orphans.push({ card: card.fullName, reason: `demande un personnage nommé « ${name} », absent du deck` });
        }
    }
    const uniq = new Map(out.orphans.map(o => [o.card + o.reason, o]));
    out.orphans = [...uniq.values()];
    return out;
}
