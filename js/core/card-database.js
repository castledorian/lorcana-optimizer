// js/core/card-database.js
import { markPlayability } from './playability.js';
const LANGUAGES = ['fr', 'en', 'de', 'it'];

function buildSearchText(card) {
    const subtypes = card.subtypesText || (card.subtypes ? card.subtypes.join(' ') : '');
    const artists = card.artistsText || (card.artists ? card.artists.join(' ') : '');
    const abilities = card.text || card.textFr || card.fullText || '';
    return [card.name, card.version, card.fullName, card.simpleName, subtypes, artists,
        card.story || '', card.flavorText || '', abilities].join(' ').toLowerCase();
}

/** Ordre chronologique d'une extension (les boîtes de quête comptent comme anciennes). */
const setOrder = code => (/^\d+$/.test(String(code)) ? parseInt(code, 10) : -1);

/** Clé indépendante de la langue : identifiant de l'impression (extension + numéro ne suffisent pas : les promos les partagent). */
const printKey = card => String(card.id);

class CardDatabase {
    constructor() {
        this.cards = [];
        this.sets = {};
        this.language = null;
        this.ready = false;
        this.listeners = [];
        this.byLanguage = new Map();   // langue -> { cards, sets, byName, byPrint }
        this.pending = new Map();      // langue -> Promise en cours
    }

    /** Télécharge et prépare une langue, sans l'activer. */
    fetchLanguage(language) {
        if (this.byLanguage.has(language)) return Promise.resolve(this.byLanguage.get(language));
        if (this.pending.has(language)) return this.pending.get(language);
        const url = `data/${language}.json`;
        const promise = fetch(url)
            .then(response => {
                if (!response.ok) throw new Error(`Erreur HTTP ${response.status} pour ${url}`);
                return response.json();
            })
            .then(data => {
                const cards = markPlayability(data.cards);
                const byName = new Map();
                const byPrint = new Map();
                const bySetNumber = new Map();
                // Impression « de référence » d'un nom : tirage de base (pas une variante Enchantée /
                // Épique / Iconique / Spéciale), puis extension la plus récente.
                const baseCount = code => data.sets?.[code]?.cardCounts?.base ?? Infinity;
                const preference = card => {
                    const standard = Number(card.number) <= baseCount(card.setCode) && !/^(special|spécial|spéciale|speziell|speciale)$/i.test(card.rarity || '') ? 0 : 1;
                    return [standard, -setOrder(card.setCode)];
                };
                cards.forEach(card => {
                    card.searchText = buildSearchText(card);
                    const current = byName.get(card.fullName);
                    if (!current) byName.set(card.fullName, card);
                    else {
                        const a = preference(card), b = preference(current);
                        if (a[0] < b[0] || (a[0] === b[0] && a[1] < b[1])) byName.set(card.fullName, card);
                    }
                    byPrint.set(printKey(card), card);
                    // « extension-numéro » tel qu'écrit dans les listes de deck : le tirage de base prime sur les promos
                    const sn = `${card.setCode}#${card.number}`;
                    const known = bySetNumber.get(sn);
                    if (!known || preference(card)[0] < preference(known)[0]) bySetNumber.set(sn, card);
                });
                const entry = { cards, sets: data.sets, byName, byPrint, bySetNumber };
                this.byLanguage.set(language, entry);
                return entry;
            })
            .finally(() => this.pending.delete(language));
        this.pending.set(language, promise);
        return promise;
    }

    /** Active une langue : immédiat si elle est déjà en mémoire. */
    async load(language = 'fr') {
        try {
            const entry = await this.fetchLanguage(language);
            this._activate(language, entry);
        } catch (err) {
            console.error('Échec de chargement des cartes :', err);
            throw new Error(`Impossible de charger les cartes (data/${language}.json). Vérifiez que le fichier existe dans le dossier data/.`);
        }
    }

    isLoaded(language) {
        return this.byLanguage.has(language);
    }

    _activate(language, entry) {
        this.language = language;
        this.cards = entry.cards;
        this.sets = entry.sets;
        this._byName = entry.byName;
        this.ready = true;
        this._notifyListeners();
    }

    /**
     * Précharge les autres langues pendant les temps morts, une à la fois,
     * pour que le changement de langue soit instantané.
     */
    preloadOthers() {
        const idle = window.requestIdleCallback || (cb => setTimeout(cb, 300));
        const queue = LANGUAGES.filter(l => !this.byLanguage.has(l));
        const next = () => {
            const lang = queue.shift();
            if (!lang) return;
            idle(() => this.fetchLanguage(lang).catch(() => {}).then(next), { timeout: 5000 });
        };
        next();
    }

    /** Charge l'anglais : le moteur de règles lit le texte anglais des cartes, quelle que soit la langue affichée. */
    async ensureEnglish() {
        return this.fetchLanguage('en');
    }

    /** Version anglaise (chargée) d'une carte, ou la carte elle-même à défaut. */
    englishCard(card) {
        if (!card) return card;
        return this.byLanguage.get('en')?.byPrint.get(printKey(card)) || card;
    }

    /** Cartes anglaises (jouables marquées), ou [] si l'anglais n'est pas chargé. */
    englishCards() {
        return this.byLanguage.get('en')?.cards || [];
    }

    /** Traduit un nom de carte d'une langue vers une autre (via extension + numéro). */
    translateFullName(fullName, fromLang, toLang) {
        const to = this.byLanguage.get(toLang);
        if (!to) return fullName;
        if (to.byName.has(fullName)) return fullName;
        // Cherche la carte dans la langue d'origine, puis dans toutes les langues chargées
        // (une carte peut manquer dans une langue, et le deck garder un ancien nom).
        const sources = [this.byLanguage.get(fromLang), ...this.byLanguage.values()].filter(Boolean);
        for (const source of sources) {
            const card = source.byName.get(fullName);
            const translated = card && to.byPrint.get(printKey(card));
            if (translated) return translated.fullName;
        }
        return fullName;
    }

    /** Images de la même carte dans les autres langues chargées (anglais en premier). */
    alternateImages(card) {
        if (!card) return [];
        const key = printKey(card);
        const langs = ['en', ...LANGUAGES].filter((l, i, a) => a.indexOf(l) === i && l !== this.language);
        return langs
            .map(l => this.byLanguage.get(l)?.byPrint.get(key)?.images)
            .filter(Boolean);
    }

    onReady(callback) {
        if (this.ready) callback();
        else this.listeners.push(callback);
    }

    _notifyListeners() {
        this.listeners.forEach(cb => cb());
        this.listeners = [];
    }

    getCardsByColor(color) {
        return this.cards.filter(card => card.color.includes(color));
    }

    getCardsByCost(cost) {
        return this.cards.filter(card => card.cost === cost);
    }

    searchCards(query) {
        const q = query.toLowerCase();
        return this.cards.filter(card =>
            card.name.toLowerCase().includes(q) ||
            card.fullName.toLowerCase().includes(q)
        );
    }

    /** Carte de la langue active à partir de « extension#numéro ». */
    getCardByPrint(key) {
        return this.byLanguage.get(this.language)?.byPrint.get(key);
    }

    getCardById(id) {
        return this._byName ? this._byName.get(id) : this.cards.find(card => card.fullName === id);
    }
}

const cardDB = new CardDatabase();
export default cardDB;
