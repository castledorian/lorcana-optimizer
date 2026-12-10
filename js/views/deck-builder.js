import { store } from '../store.js';
import { showToast } from '../ui/toast.js';
import { compareCardsBySetDesc } from '../core/playability.js';
import { createCardPool } from '../components/card-pool.js';
import { createDeckPanel } from '../components/deck-panel.js';
import { createLanguageSelector } from '../components/language-selector.js';
import { importDeckFromText, exportDeckToText } from '../core/deck-io.js';
import Deck from '../core/deck.js';
import metaStore from '../core/meta-store.js';
import { buildCandidateDecks, toEngineCards, standings } from '../optimizer/meta-deck.js';
import { sourceLabel } from '../core/meta-decks.js';
import { runTournament } from '../engine/simulate.js';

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

    const metaBtn = document.createElement('button');
    metaBtn.className = 'clear-filters-btn';
    metaBtn.textContent = '🏆 Deck méta auto';
    metaBtn.style.cssText = 'font-size:12px; padding:6px 12px;';
    topRow.appendChild(metaBtn);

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

    // --- Deck méta automatique (tournoi simulé entre decks bicolores) ---
    const metaArea = document.createElement('div');
    metaArea.className = 'meta-modal';
    metaArea.hidden = true;
    metaArea.innerHTML = `
        <div class="meta-card" role="dialog" aria-label="Deck méta automatique">
            <h3>Deck méta automatique</h3>
            <p class="meta-note">Pour chacune des 15 paires d'encres, un deck légal en Core est construit, puis les 15 decks s'affrontent dans le simulateur de parties. Le meilleur taux de victoire donne le deck proposé. Ce n'est pas la méta des joueurs : le résultat vaut ce que vaut le moteur (toutes les cartes ne sont pas encore modélisées).</p>
            <label class="meta-option"><input type="checkbox" class="meta-modelled" checked> Uniquement des cartes dont tout le texte est modélisé (résultats fiables, decks plus simples)</label>
            <label class="meta-option meta-real-option" hidden><input type="checkbox" class="meta-real" checked> <span class="meta-real-label"></span></label>
            <div class="meta-progress" hidden><div class="meta-progress-fill"></div></div>
            <div class="meta-status"></div>
            <div class="meta-results"></div>
            <div class="meta-actions">
                <button type="button" class="clear-filters-btn meta-close">Fermer</button>
                <button type="button" class="clear-filters-btn meta-run">Lancer le tournoi</button>
            </div>
        </div>`;
    container.appendChild(metaArea);
    const metaStatus = metaArea.querySelector('.meta-status');
    const metaResults = metaArea.querySelector('.meta-results');
    const metaProgress = metaArea.querySelector('.meta-progress');
    const metaFill = metaArea.querySelector('.meta-progress-fill');
    const metaRun = metaArea.querySelector('.meta-run');
    let metaDecks = [];
    let metaRunning = false;
    const closeMeta = () => { metaArea.hidden = true; };
    metaArea.querySelector('.meta-close').addEventListener('click', closeMeta);
    metaArea.addEventListener('click', e => { if (e.target === metaArea) closeMeta(); });
    metaBtn.addEventListener('click', () => {
        metaArea.hidden = false;
        const realOption = metaArea.querySelector('.meta-real-option');
        realOption.hidden = !metaStore.hasDecks;
        if (metaStore.hasDecks) {
            realOption.querySelector('.meta-real-label').textContent =
                `Ajouter au tournoi les ${metaStore.decks.length} decks méta réels (${sourceLabel(metaStore.decksInfo)}) : les decks construits les affrontent, et leur classement simulé se compare à leur taux de victoire réel`;
        }
        if (!store.cardDB || !store.cardDB.ready) metaStatus.textContent = 'Base de cartes en cours de chargement…';
    });
    const loadMetaDeck = index => {
        const deck = new Deck();
        const db = store.cardDB;
        metaDecks[index].entries.forEach(e => deck.addCard(db.translateFullName(e.fullName, 'en', db.language), e.quantity));
        store.setDeck(deck);
        showToast('Deck chargé dans le Deck Builder');
        closeMeta();
    };
    metaResults.addEventListener('click', e => {
        const btn = e.target.closest('[data-load]');
        if (btn) loadMetaDeck(Number(btn.dataset.load));
    });
    metaRun.addEventListener('click', async () => {
        if (metaRunning) return;
        if (!store.cardDB || !store.cardDB.ready) { metaStatus.textContent = 'Base de cartes non chargée.'; return; }
        metaRunning = true;
        metaRun.disabled = true;
        metaResults.innerHTML = '';
        metaProgress.hidden = false;
        metaFill.style.width = '0%';
        metaStatus.textContent = 'Construction des decks…';
        try {
            const getWinrate = metaStore.hasData ? (card => metaStore.getCardWinrate(card.fullName, card.id)) : null;
            await store.cardDB.ensureEnglish();
            metaDecks = buildCandidateDecks(store.cardDB.englishCards(), getWinrate, { onlyModelled: metaArea.querySelector('.meta-modelled').checked });
            const FR_INK = { Amber: 'Ambre', Amethyst: 'Améthyste', Emerald: 'Émeraude', Ruby: 'Rubis', Sapphire: 'Saphir', Steel: 'Acier' };
            if (metaStore.hasDecks && metaArea.querySelector('.meta-real').checked) {
                metaDecks = metaDecks.concat(metaStore.decks.map(d => ({ inks: d.colors, entries: d.entries, real: d })));
            }
            const names = metaDecks.map(d => d.real ? `Méta : ${d.real.archetype}` : d.inks.map(i => FR_INK[i] || i).join(' / '));
            const decks = metaDecks.map(d => toEngineCards(d, store.cardDB));
            metaStatus.textContent = 'Tournoi en cours…';
            const { wins, games } = await runTournament(decks, {
                // Même volume de parties qu'avec 15 decks (630), au moins 2 par paire (chacun commence une fois)
                gamesPerPair: Math.max(2, 2 * Math.round(315 / (decks.length * (decks.length - 1) / 2))),
                onProgress: ratio => { metaFill.style.width = `${Math.round(ratio * 100)}%`; }
            });
            const ranking = standings(names, wins, games);
            metaStatus.textContent = `${ranking[0].games} parties pour le meilleur deck. Écart de quelques points = simple hasard : seuls les grands écarts comptent.`;
            const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
            const hasReal = metaDecks.some(d => d.real);
            const realWr = d => !d.real ? '' : d.real.winrate != null ? `${d.real.winrate} %` : esc(d.real.criteria || '');
            metaResults.innerHTML = `<table class="meta-table"><thead><tr><th>#</th><th>Deck</th><th>Victoires (simulées)</th>${hasReal ? '<th>Réel</th>' : ''}<th></th></tr></thead><tbody>${
                ranking.map((r, i) => `<tr><td>${i + 1}</td><td>${esc(r.name)}</td><td>${Math.round(r.winrate * 100)} %</td>${hasReal ? `<td>${realWr(metaDecks[r.index])}</td>` : ''}<td><button type="button" class="clear-filters-btn" data-load="${r.index}">Charger</button></td></tr>`).join('')
            }</tbody></table>`;
        } catch (err) {
            console.error(err);
            metaStatus.textContent = 'Le tournoi a échoué : ' + (err.message || err);
        } finally {
            metaProgress.hidden = true;
            metaRun.disabled = false;
            metaRunning = false;
        }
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
