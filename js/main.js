import { store } from './store.js';
import { registerRoute } from './router.js';
import cardDB from './core/card-database.js';
import Deck from './core/deck.js';
import { createCardBrowserView } from './views/card-browser.js';
import { createDeckBuilderView } from './views/deck-builder.js';
import { createDeckAnalyzerView } from './views/deck-analyzer.js';
import metaStore from './core/meta-store.js';
import { initShell } from './ui/shell.js';
import './ui/tilt.js';
import { initPwa } from './ui/pwa.js';

// Initialisation du store
store.cardDB = cardDB;
store.currentDeck = new Deck();
initShell();
initPwa();

// Chargement initial des cartes
cardDB.load(store.language).then(() => {
    store.emit('data-loaded');
    // Précharge les autres langues en arrière-plan : changement de langue instantané.
    cardDB.preloadOthers();
    // Charger les données méta (non bloquant)
    metaStore.load().then(() => {
        store.emit('meta-loaded');
    });
});

// Enregistrement des routes
registerRoute('cards', createCardBrowserView);
registerRoute('deck', createDeckBuilderView);
registerRoute('analyze', createDeckAnalyzerView);
