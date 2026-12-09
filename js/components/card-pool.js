// js/components/card-pool.js
// Liste des cartes du Deck Builder. Pour rester fluide avec 3 000+ cartes, on n'affiche
// que les premières, et on ajoute la suite par paquets quand on approche du bas.
import { store } from '../store.js';
import { createSearchBar } from './search-bar.js';
import { cardImgAttrs } from '../ui/card-image.js';

const BATCH = 30;

function escapeAttr(str) {
    return String(str ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}

export function createCardPool() {
    const container = document.createElement('div');
    container.className = 'card-pool';
    container.innerHTML = '<h2>Cartes disponibles</h2>';
    const searchBar = createSearchBar({ onSearch: () => { /* branché dans la vue */ } });
    container.appendChild(searchBar);
    const gridContainer = document.createElement('div');
    gridContainer.className = 'card-pool-grid';
    container.appendChild(gridContainer);
    const sentinel = document.createElement('div');
    sentinel.className = 'card-pool-sentinel';

    let list = [];
    let shown = 0;

    const appendBatch = () => {
        if (shown >= list.length) return;
        const next = list.slice(shown, shown + BATCH);
        shown += next.length;
        gridContainer.insertAdjacentHTML('beforeend', next.map(card => `
            <div class="card-pool-item" data-fullname="${escapeAttr(card.fullName)}" title="${escapeAttr(card.fullName)}">
                <img ${cardImgAttrs(card)} alt="${escapeAttr(card.fullName)}" loading="lazy" decoding="async">
            </div>`).join(''));
        gridContainer.appendChild(sentinel); // toujours en dernier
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
        store.currentDeck.addCard(item.dataset.fullname);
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

    return { element: container, renderPool, destroy: () => observers.forEach(o => o.disconnect()) };
}
