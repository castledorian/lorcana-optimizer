// js/ui/shell.js
// Coquille de l'application : navigation active, en-tête de page et jauge du deck.
import { store } from '../store.js';

const PAGES = {
    cards: {
        eyebrow: 'Collection',
        title: 'Explorateur de cartes',
        desc: 'Parcourez toutes les cartes, filtrez par encre, coût ou extension et inspectez-les en détail.'
    },
    deck: {
        eyebrow: 'Atelier',
        title: 'Deck Builder',
        desc: 'Cliquez sur une carte pour l’ajouter. Visez 60 cartes, 4 exemplaires maximum par carte.'
    },
    lab: {
        eyebrow: 'Laboratoire',
        title: 'Théorie & matchups',
        desc: 'Testez votre deck contre les decks méta réels, mesurez l’effet d’une carte et préparez vos choix.'
    },
    analyze: {
        eyebrow: 'Laboratoire',
        title: 'Analyse & simulation',
        desc: 'Courbe d’encre, probabilités de pioche, simulation Monte Carlo et optimisation des quantités.'
    }
};

function updateHead() {
    const route = location.hash.slice(1) || 'cards';
    const page = PAGES[route] || PAGES.cards;
    document.getElementById('pageEyebrow').textContent = page.eyebrow;
    document.getElementById('pageTitle').textContent = page.title;
    document.getElementById('pageDesc').textContent = page.desc;
    document.title = `${page.title} · Lorcana Optimizer`;
    document.body.dataset.route = route;
    document.querySelectorAll('.side-link').forEach(link => {
        const active = link.dataset.route === route;
        link.classList.toggle('active', active);
        if (active) link.setAttribute('aria-current', 'page');
        else link.removeAttribute('aria-current');
    });
}

function updateDeckMeter() {
    const deck = store.currentDeck;
    const total = deck && typeof deck.getTotalCards === 'function' ? deck.getTotalCards() : 0;
    const countEl = document.getElementById('deckMeterCount');
    const fillEl = document.getElementById('deckMeterFill');
    if (!countEl || !fillEl) return;
    countEl.textContent = total;
    fillEl.style.width = `${Math.min(100, (total / 60) * 100)}%`;
    fillEl.parentElement.classList.toggle('complete', total >= 60);
}

export function initShell() {
    window.addEventListener('hashchange', updateHead);
    updateHead();
    store.on('deck-changed', updateDeckMeter);
    // Les ajouts depuis la réserve de cartes peuvent ne pas émettre d'événement : on rafraîchit aussi au clic.
    document.addEventListener('click', () => requestAnimationFrame(updateDeckMeter));
    updateDeckMeter();
}
