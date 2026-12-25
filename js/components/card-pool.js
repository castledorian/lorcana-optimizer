// js/components/card-pool.js
// Liste des cartes du Deck Builder. Pour rester fluide avec 3 000+ cartes, on n'affiche
// que les premières, et on ajoute la suite par paquets quand on approche du bas.
import { store } from '../store.js';
import { createSearchBar } from './search-bar.js';
import { cardImgAttrs } from '../ui/card-image.js';
import { copyLimit } from '../core/deck-rules.js';
import { showToast } from '../ui/toast.js';

const BATCH = 30;

function escapeAttr(str) {
    return String(str ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}

export function createCardPool() {
    const container = document.createElement('div');
    container.className = 'card-pool';
    container.innerHTML = '<h2>Cartes disponibles</h2>';
    let onSearch = () => {};
    const searchBar = createSearchBar({ onSearch: value => onSearch(value), delay: 120 });
    container.appendChild(searchBar);
    const filtersEl = document.createElement('div');
    filtersEl.className = 'pool-filters';
    container.appendChild(filtersEl);
    const gridContainer = document.createElement('div');
    gridContainer.className = 'card-pool-grid';
    container.appendChild(gridContainer);
    const sentinel = document.createElement('div');
    sentinel.className = 'card-pool-sentinel';

    let list = [];
    let shown = 0;

    // Pastille « ×2 » sur les cartes déjà dans le deck, mise à jour sans redessiner la liste.
    const mark = item => {
        const n = store.currentDeck?.getQuantity(item.dataset.fullname) || 0;
        if (n) item.dataset.qty = `×${n}`;
        else delete item.dataset.qty;
    };
    const refreshBadges = () => gridContainer.querySelectorAll('.card-pool-item').forEach(mark);
    store.on('deck-changed', refreshBadges);

    const appendBatch = () => {
        if (shown >= list.length) return;
        const next = list.slice(shown, shown + BATCH);
        shown += next.length;
        gridContainer.insertAdjacentHTML('beforeend', next.map(card => `
            <div class="card-pool-item" data-fullname="${escapeAttr(card.fullName)}" title="${escapeAttr(card.fullName)}">
                <img ${cardImgAttrs(card)} alt="${escapeAttr(card.fullName)}" loading="lazy" decoding="async">
            </div>`).join(''));
        gridContainer.appendChild(sentinel); // toujours en dernier
        refreshBadges();
    };

    // Observe le bas de la liste : dans la zone qui défile (PC) et dans la page.
    const onIntersect = entries => { if (entries.some(e => e.isIntersecting)) appendBatch(); };
    const observers = [
        new IntersectionObserver(onIntersect, { root: gridContainer, rootMargin: '0px 0px 800px 0px' }),
        new IntersectionObserver(onIntersect, { root: null, rootMargin: '0px 0px 800px 0px' })
    ];
    observers.forEach(o => o.observe(sentinel));

    // Un seul écouteur pour toutes les cartes.
    gridContainer.addEventListener('click', e => {
        const item = e.target.closest('.card-pool-item');
        if (!item) return;
        const fullName = item.dataset.fullname;
        const limit = copyLimit(store.cardDB.getCardById(fullName));
        if (!store.currentDeck.addCard(fullName, 1, limit)) {
            showToast(`Déjà ${limit} exemplaires (maximum)`);
            return;
        }
        store.emit('deck-changed', store.currentDeck);
    });

    const renderPool = (cards) => {
        list = cards;
        shown = 0;
        gridContainer.textContent = '';
        gridContainer.scrollTop = 0;
        if (!cards.length) {
            gridContainer.innerHTML = '<div class="card-pool-empty">Aucune carte trouvée</div>';
            return;
        }
        appendBatch();
    };

    return {
        element: container,
        filtersEl,
        renderPool,
        onSearch: callback => { onSearch = callback; },
        destroy: () => {
            observers.forEach(o => o.disconnect());
            store.off('deck-changed', refreshBadges);
        }
    };
}
