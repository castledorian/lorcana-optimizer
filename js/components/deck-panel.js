// js/components/deck-panel.js
// Liste du deck. Les lignes sont réutilisées d'un changement à l'autre : ajouter une carte ne
// recharge aucune image et ne fait pas sauter le défilement.
import { store } from '../store.js';
import Deck from '../core/deck.js';
import { copyLimit, DECK_SIZE } from '../core/deck-rules.js';
import { cardImgAttrs } from '../ui/card-image.js';
import { showToast } from '../ui/toast.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function createDeckPanel() {
    const panel = document.createElement('div');
    panel.className = 'deck-panel';
    panel.innerHTML = '<h2>Mon Deck</h2><div id="deckCards"></div><div class="deck-stats" id="deckStats"></div><button id="clearDeck" type="button" class="btn btn--block">Vider le deck</button>';

    const deckCardsEl = panel.querySelector('#deckCards');
    const deckStatsEl = panel.querySelector('#deckStats');
    const clearBtn = panel.querySelector('#clearDeck');
    const rows = new Map();   // « id d'impression | nom » → ligne

    const createRow = (fullName, card) => {
        const row = document.createElement('div');
        row.className = 'deck-card-item';
        row.dataset.fullname = fullName;
        const label = card ? `${card.name}${card.version ? ' - ' + card.version : ''}` : fullName;
        row.innerHTML = `
            ${card ? `<img ${cardImgAttrs(card)} alt="" decoding="async">` : ''}
            <div class="deck-card-name">${esc(label)}</div>
            <div class="deck-card-quantity">
                <button type="button" data-delta="-1" aria-label="Retirer un exemplaire de ${esc(label)}">−</button>
                <span></span>
                <button type="button" data-delta="1" aria-label="Ajouter un exemplaire de ${esc(label)}">+</button>
            </div>`;
        return row;
    };

    const updateUI = () => {
        const deck = store.currentDeck;
        if (!deck || !store.cardDB?.ready) return;
        const entries = deck.cards
            .map(e => ({ ...e, card: store.cardDB.getCardById(e.fullName) }))
            .sort((a, b) => (a.card?.cost ?? 99) - (b.card?.cost ?? 99) || a.fullName.localeCompare(b.fullName, store.language));

        const seen = new Set();
        entries.forEach(({ fullName, quantity, card }, index) => {
            const key = `${card?.id ?? ''}|${fullName}`;
            seen.add(key);
            let row = rows.get(key);
            if (!row) rows.set(key, row = createRow(fullName, card));
            row.querySelector('.deck-card-quantity span').textContent = quantity;
            row.querySelector('[data-delta="1"]').disabled = quantity >= copyLimit(card);
            if (deckCardsEl.children[index] !== row) deckCardsEl.insertBefore(row, deckCardsEl.children[index] || null);
        });
        rows.forEach((row, key) => { if (!seen.has(key)) { row.remove(); rows.delete(key); } });

        const total = deck.getTotalCards();
        const costCurve = deck.getCostCurve(store.cardDB);
        const max = Math.max(1, ...costCurve);
        const status = total === DECK_SIZE ? 'Deck complet' : total < DECK_SIZE ? `Il manque ${DECK_SIZE - total}` : `${total - DECK_SIZE} en trop pour 60`;
        const inks = Object.keys(deck.getColorDistribution(store.cardDB)).filter(Boolean);
        deckStatsEl.innerHTML = `
            <div>Total cartes : <span>${total} · ${status}</span></div>
            <div>Cartes encrables : <span>${deck.getInkableRatio(store.cardDB)}%</span></div>
            ${inks.length ? `<div class="${inks.length > 2 ? 'deck-warning' : ''}">Encres : <span>${esc(inks.join(' / '))}${inks.length > 2 ? ' (2 maximum)' : ''}</span></div>` : ''}
            <div class="curve-block">
                <div class="curve-title">Courbe de coût</div>
                <div class="curve-bars" role="img" aria-label="Courbe de coût : ${costCurve.join(', ')}">
                    ${costCurve.map((n, i) => `<div class="curve-col" title="${n} carte(s) à ${i === costCurve.length - 1 ? i + '+' : i}"><span class="curve-n">${n || ''}</span><span class="curve-bar" style="height:${Math.round((n / max) * 100)}%"></span><span class="curve-x">${i === costCurve.length - 1 ? i + '+' : i}</span></div>`).join('')}
                </div>
            </div>
        `;
    };

    deckCardsEl.addEventListener('click', e => {
        const btn = e.target.closest('button[data-delta]');
        if (!btn) return;
        const deck = store.currentDeck;
        const fullName = btn.closest('.deck-card-item').dataset.fullname;
        if (Number(btn.dataset.delta) > 0) deck.addCard(fullName, 1, copyLimit(store.cardDB.getCardById(fullName)));
        else deck.removeOne(fullName);
        store.emit('deck-changed', deck);
    });

    // Vider : un second appui dans les 3 secondes confirme (le deck ne se perd pas sur un faux clic).
    let armed = null;
    const disarm = () => { clearTimeout(armed); armed = null; clearBtn.textContent = 'Vider le deck'; };
    clearBtn.addEventListener('click', () => {
        if (!store.currentDeck?.getTotalCards()) return;
        if (!armed) {
            clearBtn.textContent = 'Confirmer : tout retirer ?';
            armed = setTimeout(disarm, 3000);
            return;
        }
        disarm();
        store.setDeck(new Deck());
        showToast('Deck vidé');
    });

    store.on('deck-changed', updateUI);
    updateUI();

    const destroy = () => {
        clearTimeout(armed);
        store.off('deck-changed', updateUI);
    };

    return { element: panel, destroy };
}
