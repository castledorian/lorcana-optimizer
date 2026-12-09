import { store } from '../store.js';
import { showToast } from '../ui/toast.js';
import { compareCardsBySetDesc } from '../core/playability.js';
import { createCardPool } from '../components/card-pool.js';
import { createDeckPanel } from '../components/deck-panel.js';
import { createLanguageSelector } from '../components/language-selector.js';
import { importDeckFromText, exportDeckToText } from '../core/deck-io.js';

export function createDeckBuilderView() {
    const container = document.createElement('div');

    // Header
    const header = document.createElement('header');
    header.className = 'header';
    header.innerHTML = `
        <div class="header-container">
            <div class="header-top">
                <div class="brand">
                    <div class="title">Lorcana Deck Builder</div>
                </div>
                <div class="nav-links">
                    <a href="#cards" class="nav-link">Cartes</a>
                    <a href="#deck" class="nav-link active">Deck Builder</a>
                    <a href="#analyze" class="nav-link">Analyse</a>
                </div>
            </div>
        </div>
    `;
    container.appendChild(header);

    const topRow = document.createElement('div');
    topRow.style.display = 'flex';
    topRow.style.gap = '12px';
    topRow.style.alignItems = 'center';
    topRow.style.marginBottom = '12px';
    topRow.style.flexWrap = 'wrap';
    topRow.appendChild(createLanguageSelector());

    // Boutons Importer / Exporter
    const importBtn = document.createElement('button');
    importBtn.className = 'clear-filters-btn';
    importBtn.textContent = '📥 Importer';
    importBtn.style.cssText = 'font-size:12px; padding:6px 12px;';
    topRow.appendChild(importBtn);

    const exportBtn = document.createElement('button');
    exportBtn.className = 'clear-filters-btn';
    exportBtn.textContent = '📤 Exporter';
    exportBtn.style.cssText = 'font-size:12px; padding:6px 12px;';
    topRow.appendChild(exportBtn);

    header.querySelector('.header-container').appendChild(topRow);

    const mainContainer = document.createElement('div');
    mainContainer.className = 'deck-builder-container';

    const cardPool = createCardPool();
    const deckPanel = createDeckPanel();

    mainContainer.appendChild(cardPool.element);
    mainContainer.appendChild(deckPanel.element);
    container.appendChild(mainContainer);

    // Sur mobile, le deck est sous la liste : un bouton flottant y mène et montre le total.
    const deckJump = document.createElement('button');
    deckJump.type = 'button';
    deckJump.className = 'deck-jump';
    const updateJump = () => {
        const total = store.currentDeck ? store.currentDeck.getTotalCards() : 0;
        deckJump.innerHTML = `Mon deck <strong>${total}</strong>/60`;
        deckJump.classList.remove('bump');
        void deckJump.offsetWidth; // relance l'animation
        deckJump.classList.add('bump');
    };
    deckJump.addEventListener('click', () => deckPanel.element.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    container.appendChild(deckJump);
    updateJump();
    store.on('deck-changed', updateJump);

    // --- Zone d'import (modale) ---
    const importArea = document.createElement('div');
    importArea.style.cssText = 'display:none; position:fixed; top:0; left:0; width:100%; height:100%; background:rgba(0,0,0,0.8); z-index:200; justify-content:center; align-items:center;';
    importArea.innerHTML = `
        <div style="background:var(--surface-color); padding:24px; border-radius:12px; max-width:600px; width:90%;">
            <h3 style="color:var(--accent-gold); margin-bottom:12px;">Importer un deck</h3>
            <textarea id="import-textarea" rows="10" style="width:100%; background:var(--bg-color); color:var(--text-main); border:1px solid var(--border-color); border-radius:8px; padding:12px; font-family:monospace; resize:vertical;"></textarea>
            <div id="import-message" style="margin-top:8px; font-size:13px; color:var(--text-muted);"></div>
            <div style="display:flex; gap:12px; margin-top:16px; justify-content:flex-end;">
                <button id="import-cancel-btn" class="clear-filters-btn">Annuler</button>
                <button id="import-load-btn" class="clear-filters-btn" style="background:var(--accent-gold); color:#000; border:none;">Importer</button>
            </div>
        </div>
    `;
    container.appendChild(importArea);

    // Récupération des références internes à importArea
    const importTextarea = importArea.querySelector('#import-textarea');
    const importMessage = importArea.querySelector('#import-message');
    const importCancelBtn = importArea.querySelector('#import-cancel-btn');
    const importLoadBtn = importArea.querySelector('#import-load-btn');

    // Gestion de l'import
    importBtn.addEventListener('click', () => {
        importArea.querySelector('h3').textContent = 'Importer un deck';
        importArea.style.display = 'flex';
        importTextarea.value = '';
        importMessage.textContent = '';
    });

    const cancelImport = () => { importArea.style.display = 'none'; };
    importCancelBtn.addEventListener('click', cancelImport);
    importArea.addEventListener('click', (e) => { if (e.target === importArea) cancelImport(); });

    importLoadBtn.addEventListener('click', async () => {
        if (!store.cardDB || !store.cardDB.ready) {
            importMessage.textContent = 'Base de données non chargée. Veuillez réessayer.';
            return;
        }
        importLoadBtn.disabled = true;
        importMessage.textContent = 'Import en cours…';
        let result;
        try {
            result = await importDeckFromText(importTextarea.value);
        } finally {
            importLoadBtn.disabled = false;
        }
        const notes = [];
        if (result.unknown.length) notes.push(`Cartes non reconnues : ${result.unknown.join(' ; ')}`);
        result.ambiguous.forEach(a => notes.push(`« ${a.line} » existe en plusieurs versions : ${a.candidates.join(' / ')}. Précisez la version.`));
        if (result.corrected.length) notes.push(`Corrigées : ${result.corrected.map(c => `${c.line} → ${c.to}`).join(' ; ')}`);
        notes.push(...result.warnings);
        importMessage.textContent = notes.join('\n');
        importMessage.style.whiteSpace = 'pre-line';
        if (result.total === 0) return; // rien à charger : on garde le deck actuel
        store.setDeck(result.deck);
        showToast(`${result.total} cartes importées`);
        if (notes.length === 0) importArea.style.display = 'none';
    });

    // Gestion de l'export
    exportBtn.addEventListener('click', () => {
        const deck = store.currentDeck;
        const text = exportDeckToText(deck);
        if (!text) {
            showToast('Le deck est vide.');
            return;
        }
        const fallback = () => {
            // Copie automatique impossible : on affiche la liste pour la copier à la main.
            importArea.style.display = 'flex';
            importArea.querySelector('h3').textContent = 'Exporter le deck (copiez le texte)';
            const area = importArea.querySelector('#import-textarea');
            area.value = text;
            area.select();
        };
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).then(() => showToast('Deck copié dans le presse-papiers')).catch(fallback);
        } else {
            fallback();
        }
    });

    // Recherche dans le pool (cartes jouables uniquement, même ordre que la liste)
    const searchInput = cardPool.element.querySelector('input');
    let allCards = [];
    let searchTimer = null;
    const updatePool = (query = '') => {
        if (!store.cardDB || !store.cardDB.ready) return;
        const q = query.trim().toLowerCase();
        const filtered = q ? allCards.filter(c => c.searchText && c.searchText.includes(q)) : allCards;
        cardPool.renderPool(filtered);
    };
    if (searchInput) {
        searchInput.addEventListener('input', (e) => {
            clearTimeout(searchTimer);
            searchTimer = setTimeout(() => updatePool(e.target.value), 150);
        });
    }

    const onDataLoaded = () => {
        allCards = store.cardDB.cards.filter(c => c.playable !== false).sort(compareCardsBySetDesc);
        updatePool(searchInput ? searchInput.value : '');
    };
    store.on('data-loaded', onDataLoaded);
    if (store.cardDB && store.cardDB.ready) onDataLoaded();

    const destroy = () => {
        store.off('data-loaded', onDataLoaded);
        store.off('deck-changed', updateJump);
        clearTimeout(searchTimer);
        if (cardPool && typeof cardPool.destroy === 'function') cardPool.destroy();
        if (deckPanel && typeof deckPanel.destroy === 'function') {
            deckPanel.destroy();
        }
    };

    const view = container;
    view.destroy = destroy;
    return view;
}
