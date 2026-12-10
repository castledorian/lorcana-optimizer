// js/components/deck-panel.js
import { store } from '../store.js';
import Deck from '../core/deck.js';
import { cardImgAttrs } from '../ui/card-image.js';

export function createDeckPanel() {
    const panel = document.createElement('div');
    panel.className = 'deck-panel';
    panel.innerHTML = '<h2>Mon Deck</h2><div id="deckCards"></div><div class="deck-stats" id="deckStats"></div><button id="clearDeck" style="width:100%; margin-top:12px; padding:8px; border:1px solid var(--border-color); background:var(--surface-card); color:var(--text-main); border-radius:6px; cursor:pointer;">Vider le deck</button>';

    const deckCardsEl = panel.querySelector('#deckCards');
    const deckStatsEl = panel.querySelector('#deckStats');
    const clearBtn = panel.querySelector('#clearDeck');

    const updateUI = () => {
        const deck = store.currentDeck;
        if (!deck) return;
        deckCardsEl.innerHTML = deck.cards.map(({ fullName, quantity }) => {
            const card = store.cardDB.getCardById(fullName);
            if (!card) return '';
            return `
                <div class="deck-card-item">
                    <img ${cardImgAttrs(card)} alt="${fullName}" decoding="async">
                    <div class="deck-card-name">${card.name} ${card.version ? ' - ' + card.version : ''}</div>
                    <div class="deck-card-quantity">
                        <button data-fullname="${fullName}" data-delta="-1">-</button>
                        <span>${quantity}</span>
                        <button data-fullname="${fullName}" data-delta="1">+</button>
                    </div>
                </div>
            `;
        }).join('');

        deckCardsEl.querySelectorAll('.deck-card-quantity button').forEach(btn => {
            btn.addEventListener('click', (e) => {
                const fullName = btn.dataset.fullname;
                const delta = parseInt(btn.dataset.delta);
                if (delta > 0) {
                    deck.addCard(fullName, 1);
                } else {
                    const existing = deck.cards.find(c => c.fullName === fullName);
                    if (existing && existing.quantity > 1) {
                        existing.quantity--;
                    } else {
                        deck.removeCard(fullName);
                    }
                }
                store.emit('deck-changed', deck);
            });
        });

        const totalCards = deck.getTotalCards();
        const costCurve = deck.getCostCurve(store.cardDB);
        const inkRatio = deck.getInkableRatio(store.cardDB);
        deckStatsEl.innerHTML = `
            <div>Total cartes : <span>${totalCards}</span></div>
            <div>Ratio encre : <span>${inkRatio}%</span></div>
            <div class="curve-block">
                <div class="curve-title">Courbe de coût</div>
                <div class="curve-bars" role="img" aria-label="Courbe de coût : ${costCurve.join(', ')}">
                    ${costCurve.map((n, i) => `<div class="curve-col" title="${n} carte(s) à ${i === costCurve.length - 1 ? i + '+' : i}"><span class="curve-n">${n || ''}</span><span class="curve-bar" style="height:${Math.round((n / Math.max(1, ...costCurve)) * 100)}%"></span><span class="curve-x">${i === costCurve.length - 1 ? i + '+' : i}</span></div>`).join('')}
                </div>
            </div>
        `;
    };

    clearBtn.addEventListener('click', () => {
        store.setDeck(new Deck());
    });

    // Enregistrer l'écouteur sur le store
    store.on('deck-changed', updateUI);

    // Première mise à jour
    updateUI();

    // Méthode de destruction
    const destroy = () => {
        store.off('deck-changed', updateUI);
    };

    return { element: panel, destroy };
}
