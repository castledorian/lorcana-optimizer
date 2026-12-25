import { store } from './store.js';
import { registerRoute } from './router.js';
import cardDB from './core/card-database.js';
import Deck from './core/deck.js';
import { copyLimit } from './core/deck-rules.js';
import { createCardBrowserView } from './views/card-browser.js';
import { createDeckBuilderView } from './views/deck-builder.js';
import { createDeckAnalyzerView } from './views/deck-analyzer.js';
import { decodeDeck } from './lab/share.js';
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
    // Lien de partage « ?d=… » : le deck partagé remplace le deck en cours, puis le paramètre est retiré de l'adresse.
    try {
        const shared = decodeDeck(new URLSearchParams(location.search).get('d'));
        if (shared) {
            const d = new Deck();
            for (const { print, quantity } of shared) { const c = cardDB.getCardByPrint(print); if (c) d.addCard(c.fullName, quantity, copyLimit(c)); }
            if (d.getTotalCards() > 0) store.currentDeck = d;
            history.replaceState(null, '', location.pathname + location.hash);
        }
    } catch (_) { /* lien invalide : on l'ignore */ }
    store.on('deck-changed', deck => saveDeck(deck || store.currentDeck, cardDB));
    store.emit('data-loaded');
    store.emit('deck-changed', store.currentDeck);
    // Précharge les autres langues en arrière-plan : changement de langue instantané.
    cardDB.preloadOthers();
    // Charger les données méta (non bloquant)
    metaStore.load().then(() => {
        store.emit('meta-loaded');
    });
}).catch(err => {
    // Sans les cartes rien ne fonctionne : on le dit, avec un moyen de réessayer.
    console.error(err);
    const box = document.createElement('div');
    box.className = 'load-error';
    box.setAttribute('role', 'alert');
    box.innerHTML = '<p>Impossible de charger les cartes. Vérifiez votre connexion.</p><button type="button" class="btn btn--primary">Réessayer</button>';
    box.querySelector('button').addEventListener('click', () => location.reload());
    document.getElementById('app').before(box);
});

// Enregistrement des routes
registerRoute('cards', createCardBrowserView);
registerRoute('deck', createDeckBuilderView);
registerRoute('analyze', createDeckAnalyzerView);
registerRoute('lab', createLabView);
