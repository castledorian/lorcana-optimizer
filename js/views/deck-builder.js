import { store } from '../store.js';
import { showToast } from '../ui/toast.js';
import { compareCardsBySetDesc } from '../core/playability.js';
import { createCardPool } from '../components/card-pool.js';
import { filterPool } from '../core/pool-filter.js';
import { colorOrder, colorSVGDataURIs, translations } from '../i18n.js';
import { createDeckPanel } from '../components/deck-panel.js';
import { createLanguageSelector } from '../components/language-selector.js';
import { importDeckFromText, exportDeckToText } from '../core/deck-io.js';
import Deck from '../core/deck.js';
import metaStore from '../core/meta-store.js';
import { buildCandidateDecks, toEngineCards, standings, rankWithFinal, margin } from '../optimizer/meta-deck.js';
import { sourceLabel } from '../core/meta-decks.js';
import { runTournament } from '../engine/simulate.js';
import { copyLimit } from '../core/deck-rules.js';

export function createDeckBuilderView() {
    const container = document.createElement('div');

    // Barre d'outils (le titre de page est dans la coquille)
    const header = document.createElement('header');
    header.className = 'header';
    header.innerHTML = '<div class="header-container"></div>';
    container.appendChild(header);

    const topRow = document.createElement('div');
    topRow.className = 'toolbar toolbar--center';
    const languageSelector = createLanguageSelector();
    topRow.appendChild(languageSelector);

    // Boutons Importer / Exporter
    const importBtn = document.createElement('button');
    importBtn.className = 'btn';
    importBtn.type = 'button';
    importBtn.textContent = 'Importer';
    topRow.appendChild(importBtn);

    const exportBtn = document.createElement('button');
    exportBtn.className = 'btn';
    exportBtn.type = 'button';
    exportBtn.textContent = 'Exporter';
    topRow.appendChild(exportBtn);

    const metaBtn = document.createElement('button');
    metaBtn.className = 'btn';
    metaBtn.type = 'button';
    metaBtn.textContent = 'Deck méta auto';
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
    importArea.className = 'dialog-backdrop';
    importArea.innerHTML = `
        <div class="dialog" role="dialog" aria-modal="true" aria-labelledby="import-title">
            <h2 class="panel-title" id="import-title">Importer un deck</h2>
            <p class="lead">Collez une liste au format « 4 Nom de la carte », une carte par ligne (export de duels.ink ou Dreamborn).</p>
            <label class="field field--wide">Liste de cartes<textarea id="import-textarea" rows="10"></textarea></label>
            <div id="import-message" class="hint" role="status"></div>
            <div class="toolbar toolbar--end">
                <button id="import-cancel-btn" type="button" class="btn">Annuler</button>
                <button id="import-load-btn" type="button" class="btn btn--primary">Importer</button>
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
        importArea.querySelector('#import-title').textContent = 'Importer un deck';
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
            <p class="meta-note">Pour chacune des 15 paires d'encres, un deck légal en Core est construit, puis les 15 decks s'affrontent dans le simulateur de parties. Les 4 meilleurs disputent ensuite une finale avec beaucoup plus de parties, qui désigne le deck proposé. Ce n'est pas la méta des joueurs : le résultat vaut ce que vaut le moteur (le bot joue mal les decks complexes : certains decks construits battent ici des decks de tournoi, ce qui serait peu probable en vrai). Pour la compétition, partez d’un deck méta réel puis utilisez « Théorie & matchups » → « Optimiser contre la méta ».</p>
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
        metaDecks[index].entries.forEach(e => {
            const name = db.translateFullName(e.fullName, 'en', db.language);
            deck.addCard(name, e.quantity, copyLimit(db.getCardById(name)));
        });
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
            // Poules : même volume qu'avec 15 decks (630 parties), au moins 2 par paire (chacun commence une fois),
            // puis finale entre les 4 premiers avec beaucoup plus de parties pour ne pas couronner un coup de chance.
            const gamesPerPair = Math.max(2, 2 * Math.round(315 / (decks.length * (decks.length - 1) / 2)));
            const rounds = await runTournament(decks, {
                gamesPerPair,
                onProgress: ratio => { metaFill.style.width = `${Math.round(ratio * 70)}%`; }
            });
            let ranking = standings(names, rounds.wins, rounds.games);
            const finalists = ranking.slice(0, 4).map(r => r.index);
            metaStatus.textContent = 'Finale entre les 4 meilleurs…';
            const final = await runTournament(finalists.map(i => decks[i]), {
                gamesPerPair: 40, seed: 2,
                onProgress: ratio => { metaFill.style.width = `${70 + Math.round(ratio * 30)}%`; }
            });
            ranking = rankWithFinal(ranking, rounds, finalists, final);
            const [first, second] = ranking;
            const close = first.final.winrate - second.final.winrate < first.final.margin;
            metaStatus.textContent = `Finale : ${first.final.games} parties par deck, marge d'erreur ± ${Math.round(first.final.margin * 100)} points. ` +
                (close ? 'Les premiers sont au coude à coude : essayez les deux.' : 'Le premier se détache nettement.');
            const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
            const hasReal = metaDecks.some(d => d.real);
            const realWr = d => !d.real ? '' : d.real.winrate != null ? `${d.real.winrate} %` : esc(d.real.criteria || '');
            const pct = x => `${Math.round(x * 100)} %`;
            metaResults.innerHTML = `<div class="table-wrap"><table class="meta-table"><thead><tr><th>#</th><th>Deck</th><th>Poules</th><th>Finale</th>${hasReal ? '<th>Réel</th>' : ''}<th></th></tr></thead><tbody>${
                ranking.map((r, i) => `<tr><td>${i + 1}</td><td>${esc(r.name)}</td><td title="± ${Math.round(margin(r.winrate, r.games) * 100)} points">${pct(r.winrate)}</td><td>${r.final ? pct(r.final.winrate) : '—'}</td>${hasReal ? `<td>${realWr(metaDecks[r.index])}</td>` : ''}<td><button type="button" class="clear-filters-btn" data-load="${r.index}">Charger</button></td></tr>`).join('')
            }</tbody></table></div>`;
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
            importArea.querySelector('#import-title').textContent = 'Exporter le deck (copiez le texte)';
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

    // Recherche et filtres du pool (cartes jouables uniquement, même ordre que la liste)
    let allCards = [];
    const filter = { query: '', inks: new Set(), costs: new Set(), inkableOnly: false };
    const updatePool = () => {
        if (!store.cardDB || !store.cardDB.ready) return;
        cardPool.renderPool(filterPool(allCards, filter));
    };
    cardPool.onSearch(value => { filter.query = value; updatePool(); });

    const chip = (attrs, content) => `<button type="button" class="pool-chip" aria-pressed="false" ${attrs}>${content}</button>`;
    const drawFilters = () => {
        const names = translations[store.language].colorNames;
        cardPool.filtersEl.innerHTML = `
            <div class="pool-filter-row" role="group" aria-label="Encres">${colorOrder.map(c => chip(`data-ink="${c}" title="${names[c] || c}" aria-label="${names[c] || c}"`, `<img src="${colorSVGDataURIs[c]}" alt="">`)).join('')}</div>
            <div class="pool-filter-row" role="group" aria-label="Coût">${[1, 2, 3, 4, 5, 6, 7].map(n => chip(`data-cost="${n}"`, n === 7 ? '7+' : n)).join('')}</div>
            ${chip('data-inkable', 'Encrables')}`;
        cardPool.filtersEl.querySelectorAll('.pool-chip').forEach(b => {
            const { ink, cost } = b.dataset;
            const on = ink ? filter.inks.has(ink) : cost ? filter.costs.has(Number(cost)) : filter.inkableOnly;
            b.setAttribute('aria-pressed', String(on));
        });
    };
    cardPool.filtersEl.addEventListener('click', e => {
        const b = e.target.closest('.pool-chip');
        if (!b) return;
        const toggle = (set, value) => { if (!set.delete(value)) set.add(value); return set.has(value); };
        const on = b.dataset.ink ? toggle(filter.inks, b.dataset.ink)
            : b.dataset.cost ? toggle(filter.costs, Number(b.dataset.cost))
                : (filter.inkableOnly = !filter.inkableOnly);
        b.setAttribute('aria-pressed', String(on));
        updatePool();
    });
    drawFilters();

    const onDataLoaded = () => {
        allCards = store.cardDB.cards.filter(c => c.playable !== false).sort(compareCardsBySetDesc);
        drawFilters();
        updatePool();
    };
    store.on('data-loaded', onDataLoaded);
    if (store.cardDB && store.cardDB.ready) onDataLoaded();

    const destroy = () => {
        store.off('data-loaded', onDataLoaded);
        store.off('deck-changed', updateJump);
        languageSelector.destroy();
        if (cardPool && typeof cardPool.destroy === 'function') cardPool.destroy();
        if (deckPanel && typeof deckPanel.destroy === 'function') {
            deckPanel.destroy();
        }
    };

    const view = container;
    view.destroy = destroy;
    return view;
}
