import { store } from './store.js';
import { registerRoute } from './router.js';
import cardDB from './core/card-database.js';
import Deck from './core/deck.js';
import { createCardBrowserView } from './views/card-browser.js';
import { createDeckBuilderView } from './views/deck-builder.js';
import { createDeckAnalyzerView } from './views/deck-analyzer.js';
import { createLabView } from './views/lab.js';
import metaStore from './core/meta-store.js';
import { initShell } from './ui/shell.js';
import { saveDeck, loadDeck } from './core/deck-storage.js';
import './ui/tilt.js';
import { initPwa, initInstallButton } from './ui/pwa.js';

// Initialisation du store
store.cardDB = cardDB;
store.currentDeck = new Deck();
initShell();
initPwa();
initInstallButton();

// Chargement initial des cartes
cardDB.load(store.language).then(() => {
    // Restaure le deck enregistré (avant d'afficher, pour que toutes les vues le voient).
    const saved = loadDeck(cardDB);
    if (saved) store.currentDeck = saved;
    store.on('deck-changed', deck => saveDeck(deck || store.currentDeck, cardDB));
    store.emit('data-loaded');
    store.emit('deck-changed', store.currentDeck);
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
registerRoute('lab', createLabView);
