// js/components/language-selector.js
import { store } from '../store.js';
import { translations } from '../i18n.js';

export function createLanguageSelector() {
    const container = document.createElement('div');
    container.className = 'lang-selector';
    container.innerHTML = `
        <select>
            <option value="fr">FR</option>
            <option value="en">EN</option>
            <option value="de">DE</option>
            <option value="it">IT</option>
        </select>
    `;
    const select = container.querySelector('select');
    select.value = store.language;
    select.addEventListener('change', async (e) => {
        const lang = e.target.value;
        const previous = store.language;
        if (lang === previous) return;
        const cached = store.cardDB.isLoaded(lang);
        if (!cached) container.classList.add('is-loading');
        try {
            await store.cardDB.load(lang); // instantané si la langue est préchargée
        } catch (err) {
            console.error(err);
            select.value = previous;
            container.classList.remove('is-loading');
            return;
        }
        container.classList.remove('is-loading');
        // Le deck garde les mêmes cartes, avec leurs noms dans la nouvelle langue.
        if (store.currentDeck) {
            store.currentDeck.cards.forEach(entry => {
                entry.fullName = store.cardDB.translateFullName(entry.fullName, previous, lang);
            });
        }
        store.setLanguage(lang);
        store.emit('data-loaded');
        if (store.currentDeck) store.emit('deck-changed', store.currentDeck);
    });
    // Synchronise les autres sélecteurs de langue (plusieurs vues peuvent en afficher un).
    const sync = lang => { select.value = lang; };
    store.on('language-changed', sync);
    container.destroy = () => store.off('language-changed', sync);
    return container;
}
