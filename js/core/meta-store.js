// js/core/meta-store.js
class MetaStore {
    constructor() {
        this.archetypes = [];
        this.matchups = [];
        this.cardWinrates = [];
        this.updated = null;
        this.ready = false;
        this.listeners = [];
    }

    async load() {
        try {
            const [archetypesResp, matchupsResp, cardWinratesResp] = await Promise.allSettled([
                fetch('meta/archetypes.json'),
                fetch('meta/matchups.json'),
                fetch('meta/card_winrates.json')
            ]);

            // Les fichiers marqués « sample » contiennent des chiffres fictifs : on les ignore
            // pour ne jamais présenter de fausses statistiques comme réelles.
            const read = async (resp, key) => {
                if (resp.status !== 'fulfilled' || !resp.value.ok) return [];
                const data = await resp.value.json();
                if (data.sample === true) return [];
                if (data.updated) this.updated = this.updated && this.updated > data.updated ? this.updated : data.updated;
                return data[key] || [];
            };
            this.archetypes = await read(archetypesResp, 'archetypes');
            this.matchups = await read(matchupsResp, 'matchups');
            this.cardWinrates = await read(cardWinratesResp, 'cardWinrates');
        } catch (err) {
            console.warn('Erreur lors du chargement des données méta :', err);
        } finally {
            this.ready = true;
            this._notifyListeners();
        }
    }

    /** Vrai s'il existe de vraies données méta (non fictives). */
    get hasData() {
        return this.archetypes.length > 0 || this.matchups.length > 0 || this.cardWinrates.length > 0;
    }

    onReady(callback) {
        if (this.ready) callback();
        else this.listeners.push(callback);
    }

    _notifyListeners() {
        this.listeners.forEach(cb => cb());
        this.listeners = [];
    }

    /**
     * Retourne le winrate global d'un archétype basé sur ses couleurs.
     */
    getArchetypeWinrate(colors) {
        const sortedColors = [...colors].sort().join('/');
        const archetype = this.archetypes.find(a => {
            const aColors = [...a.colors].sort().join('/');
            return aColors === sortedColors;
        });
        return archetype ? archetype.globalWinrate : null;
    }

    /**
     * Retourne les matchups pour un archétype donné.
     */
    getMatchups(colors) {
        const name = [...colors].sort().join('/');
        return this.matchups.filter(m => m.archetypeA === name || m.archetypeB === name);
    }

    /**
     * Retourne le winrate d'une carte spécifique.
     */
    getCardWinrate(fullName, id) {
        const entry = this.cardWinrates.find(c =>
            (id !== undefined && c.id !== undefined && c.id === id) || c.fullName === fullName);
        return entry ? entry.winrate : null;
    }
}

const metaStore = new MetaStore();
export default metaStore;
