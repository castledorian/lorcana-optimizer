// js/core/card-fields.js
// La base de cartes traduit le type et le nom des encres : ces fonctions les ramènent à
// l'anglais, pour que les calculs donnent le même résultat dans les quatre langues.

const TYPES = {
    character: 'Character', personnage: 'Character', charakter: 'Character', personaggio: 'Character',
    action: 'Action', aktion: 'Action', azione: 'Action',
    item: 'Item', objet: 'Item', gegenstand: 'Item', oggetto: 'Item',
    location: 'Location', lieu: 'Location', ort: 'Location', luogo: 'Location'
};

/** 'Character' | 'Action' | 'Item' | 'Location', ou null. */
export function cardType(card) {
    // « Action - Chanson » : seul le premier mot compte.
    const word = String(card?.type || '').toLowerCase().split(/[^a-z]+/)[0];
    return TYPES[word] || null;
}

const INKS = {
    amber: 'Amber', ambre: 'Amber', bernstein: 'Amber', ambra: 'Amber',
    amethyst: 'Amethyst', 'améthyste': 'Amethyst', ametista: 'Amethyst',
    emerald: 'Emerald', 'émeraude': 'Emerald', smaragd: 'Emerald', smeraldo: 'Emerald',
    ruby: 'Ruby', rubis: 'Ruby', rubin: 'Ruby', rubino: 'Ruby',
    sapphire: 'Sapphire', saphir: 'Sapphire', saphire: 'Sapphire', zaffiro: 'Sapphire',
    steel: 'Steel', acier: 'Steel', stahl: 'Steel', acciaio: 'Steel'
};

/** Encres d'une carte, en anglais (une ou deux). */
export function cardInks(card) {
    return String(card?.color || '').split('-')
        .map(c => INKS[c.trim().toLowerCase()])
        .filter(Boolean);
}

/** Texte sans accents ni majuscules, pour une recherche tolérante. */
export function foldText(text) {
    return String(text ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[’‘]/g, "'").replace(/œ/g, 'oe');
}
