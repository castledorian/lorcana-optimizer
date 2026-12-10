// js/views/deck-analyzer.js
import { store } from '../store.js';
import { analyzeDeck } from '../analyzers/deck-analyzer.js';
import { evaluateCardPerformance } from '../analyzers/card-performance-evaluator.js';
import { optimizeCopies } from '../optimizer/copy-optimizer.js';
import { suggestReplacements } from '../optimizer/replacement-suggester.js';
import metaStore from '../core/meta-store.js';
import Deck from '../core/deck.js';
import { closestMetaDecks, sourceLabel } from '../core/meta-decks.js';
import { showToast } from '../ui/toast.js';
import { toEngineDeck, deckFidelity } from '../engine/cards.js';
import { simulateMatches } from '../engine/simulate.js';

export function createDeckAnalyzerView() {
    const container = document.createElement('div');

    // ---------- Header ----------
    const header = document.createElement('header');
    header.className = 'header';
    header.innerHTML = `
        <div class="header-container">
            <div class="header-top">
                <div class="brand">
                    <div class="title">Lorcana Optimizer</div>
                </div>
                <div class="nav-links">
                    <a href="#cards" class="nav-link">Cartes</a>
                    <a href="#deck" class="nav-link">Deck Builder</a>
                    <a href="#analyze" class="nav-link active">Analyse</a>
                </div>
            </div>
        </div>
    `;
    container.appendChild(header);

    // ---------- Contenu principal ----------
    const main = document.createElement('div');
    main.style.padding = '20px';
    main.style.maxWidth = '1200px';
    main.style.margin = '0 auto';
    container.appendChild(main);

    const title = document.createElement('h2');
    title.textContent = 'Analyse du deck';
    title.style.color = 'var(--accent-gold)';
    title.style.marginBottom = '20px';
    main.appendChild(title);

    const content = document.createElement('div');
    content.id = 'analyzer-content';
    main.appendChild(content);

    const simSection = document.createElement('div');
    simSection.id = 'simulation-section';
    simSection.style.marginTop = '40px';
    main.appendChild(simSection);

    const gameSection = document.createElement('div');
    gameSection.id = 'game-section';
    gameSection.style.marginTop = '40px';
    main.appendChild(gameSection);

    const optSection = document.createElement('div');
    optSection.id = 'optimization-section';
    optSection.style.marginTop = '40px';
    main.appendChild(optSection);

    const metaSection = document.createElement('div');
    metaSection.id = 'meta-section';
    metaSection.style.marginTop = '40px';
    main.appendChild(metaSection);

    let isDestroyed = false;
    let simTimeoutId = null;

    function update() {
        if (isDestroyed) return;
        const deck = store.currentDeck;
        if (!deck) {
            content.innerHTML = '<p style="color:var(--text-muted);">Deck non initialisé.</p>';
            simSection.innerHTML = '';
            gameSection.innerHTML = '';
            optSection.innerHTML = '';
            metaSection.innerHTML = '';
            return;
        }

        const analysis = analyzeDeck(deck, store.cardDB);
        content.innerHTML = renderAnalysis(analysis);

        // --- Simulation Monte Carlo ---
        simSection.innerHTML = `
            <h3 style="color:var(--accent-gold); margin-bottom:12px;">Performance par carte (simulation Monte Carlo)</h3>
            <button id="run-simulation-btn" class="clear-filters-btn" style="font-size:14px; padding:8px 16px;">
                ⚡ Lancer la simulation (500 parties)
            </button>
            <div id="sim-results" style="margin-top:16px;"></div>
        `;
        const runSimBtn = simSection.querySelector('#run-simulation-btn');
        const simResultsDiv = simSection.querySelector('#sim-results');
        if (runSimBtn) {
            runSimBtn.addEventListener('click', () => {
                if (isDestroyed || !store.cardDB || !store.cardDB.ready) return;
                runSimulation(deck, runSimBtn, simResultsDiv);
            });
        }

        // --- Simulateur de parties complètes ---
        renderGameSection(deck);

        // --- Optimisation ---
        optSection.innerHTML = `
            <h3 style="color:var(--accent-gold); margin-bottom:12px;">Optimisation des quantités (Copy Optimizer)</h3>
            <button id="run-optimizer-btn" class="clear-filters-btn" style="font-size:14px; padding:8px 16px;">
                ⚡ Lancer l'optimisation (500 simulations par carte)
            </button>
            <div id="opt-results" style="margin-top:16px;"></div>
        `;
        optSection.insertAdjacentHTML('beforeend', `
            <h3 style="color:var(--accent-gold); margin:28px 0 12px;">Remplacements suggérés</h3>
            <p style="color:var(--text-muted); font-size:14px; margin-bottom:12px;">
                Cherche dans vos encres des cartes plus efficaces que les plus faibles du deck, en tenant compte de la courbe d'encre et de la méta, puis vérifie chaque échange par simulation.
            </p>
            <button id="run-replace-btn" class="clear-filters-btn" style="font-size:14px; padding:8px 16px;">
                🔄 Suggérer des remplacements
            </button>
            <div id="replace-results" style="margin-top:16px;"></div>
        `);
        const replaceBtn = optSection.querySelector('#run-replace-btn');
        const replaceResultsDiv = optSection.querySelector('#replace-results');
        replaceBtn.addEventListener('click', () => {
            if (isDestroyed || !store.cardDB || !store.cardDB.ready) return;
            runReplacements(deck, replaceBtn, replaceResultsDiv);
        });
        const optBtn = optSection.querySelector('#run-optimizer-btn');
        const optResultsDiv = optSection.querySelector('#opt-results');
        if (optBtn) {
            optBtn.addEventListener('click', () => {
                if (isDestroyed || !store.cardDB || !store.cardDB.ready) return;
                runOptimizer(deck, optBtn, optResultsDiv);
            });
        }

        // --- Méta ---
        updateMetaSection(deck);
    }

    function updateMetaSection(deck) {
        if (!deck) return;
        const decksHtml = renderRealMetaDecks(deck);
        if (!metaStore.hasData) {
            metaSection.innerHTML = decksHtml + '<h3 style="color:var(--accent-gold); margin-bottom:12px;">Données Méta</h3><p style="color:var(--text-muted);">Pas encore de statistiques de méta réelles : les chiffres précédemment affichés étaient des exemples fictifs et ont été retirés. Les suggestions de remplacement s\'appuient pour l\'instant sur la courbe d\'encre, les statistiques des cartes et la simulation.</p>';
            return;
        }
        const deckColors = getDeckColors(deck);
        if (deckColors.length === 0) {
            metaSection.innerHTML = '<h3 style="color:var(--accent-gold); margin-bottom:12px;">Données Méta</h3><p style="color:var(--text-muted);">Ajoutez des cartes pour connaître le winrate de cet archétype.</p>';
            return;
        }

        let html = '<h3 style="color:var(--accent-gold); margin-bottom:12px;">Données Méta</h3>';

        // Winrate global
        const winrate = metaStore.getArchetypeWinrate(deckColors);
        if (winrate !== null) {
            html += `<p>Winrate global de <strong>${deckColors.join('/')}</strong> : <span style="color:var(--accent-gold); font-weight:bold;">${winrate}%</span></p>`;
        } else {
            html += `<p style="color:var(--text-muted);">Pas encore de données pour ${deckColors.join('/')}.</p>`;
        }

        // Matchups
        const matchups = metaStore.getMatchups(deckColors);
        if (matchups.length > 0) {
            html += '<h4 style="color:var(--accent-gold); margin-top:16px;">Matchups</h4><ul style="list-style:none; padding:0;">';
            matchups.forEach(m => {
                const isA = m.archetypeA === deckColors.join('/');
                const opponent = isA ? m.archetypeB : m.archetypeA;
                const myWinrate = isA ? m.winrateA : m.winrateB;
                const colorClass = myWinrate >= 50 ? '#4caf50' : '#f44336';
                html += `<li style="margin-bottom:4px;">
                    <span style="color:var(--text-muted);">vs ${opponent}</span> :
                    <span style="color:${colorClass}; font-weight:bold;">${myWinrate.toFixed(1)}%</span>
                    <span style="color:var(--text-muted); font-size:12px;"> (${m.gamesPlayed} parties)</span>
                </li>`;
            });
            html += '</ul>';
        } else {
            html += '<p style="color:var(--text-muted);">Aucune donnée de matchup.</p>';
        }

        // Cartes performantes du deck (si données méta)
        html += '<h4 style="color:var(--accent-gold); margin-top:16px;">Winrate des cartes (méta)</h4>';
        let cardFound = false;
        deck.cards.forEach(({ fullName }) => {
            const wr = metaStore.getCardWinrate(fullName);
            if (wr !== null) {
                cardFound = true;
                html += `<div style="display:flex; justify-content:space-between; font-size:13px; margin:4px 0;">
                    <span>${fullName}</span>
                    <span style="color:${wr>=50?'#4caf50':'#f44336'}; font-weight:bold;">${wr}%</span>
                </div>`;
            }
        });
        if (!cardFound) html += '<p style="color:var(--text-muted);">Aucune donnée pour ces cartes.</p>';

        metaSection.innerHTML = decksHtml + html;
    }

    /** Comparaison avec les decks méta réels collés depuis un site de statistiques (meta/decks.json). */
    function renderRealMetaDecks(deck) {
        if (!metaStore.hasDecks || !store.cardDB || !store.cardDB.ready) return '';
        const db = store.cardDB;
        const info = metaStore.decksInfo;
        const link = info?.url ? `<a href="${escapeHtml(info.url)}" target="_blank" rel="noopener" style="color:var(--accent-gold);">${escapeHtml(sourceLabel(info))}</a>` : escapeHtml(sourceLabel(info));
        let html = `<h3 style="color:var(--accent-gold); margin-bottom:6px;">Decks méta réels</h3>
            <p style="color:var(--text-muted); font-size:13px; margin-bottom:12px;">${metaStore.decks.length} decks · source : ${link}</p>`;
        if (!db.isLoaded('en')) {
            db.ensureEnglish().then(() => { if (!isDestroyed && store.currentDeck === deck) updateMetaSection(deck); }).catch(() => {});
            return html + '<p style="color:var(--text-muted);">Chargement…</p>';
        }
        const toLocal = name => db.translateFullName(name, 'en', db.language);
        const mine = deck.cards.map(({ fullName, quantity }) => ({ fullName: db.translateFullName(fullName, db.language, 'en'), quantity }));
        if (mine.length === 0) return html + '<p style="color:var(--text-muted);">Ajoutez des cartes pour comparer votre deck aux decks méta.</p>';
        const close = closestMetaDecks(mine, metaStore.decks, 3);
        const stats = d => [d.winrate != null ? `${d.winrate} % de victoires` : (d.criteria || ''), d.games ? `${d.games} parties` : '', d.lists ? `${d.lists} listes` : ''].filter(Boolean).join(', ');
        html += '<ul style="list-style:none; padding:0;">' + close.map(c => {
            const index = metaStore.decks.indexOf(c.deck);
            return `<li style="margin-bottom:6px;"><strong>${escapeHtml(c.deck.archetype)}</strong>
                <span style="color:var(--text-muted); font-size:13px;">${escapeHtml(stats(c.deck))}</span> :
                <span style="color:var(--accent-gold); font-weight:600;">${Math.round(c.similarity * 100)} % de cartes en commun</span>
                <button type="button" class="clear-filters-btn" data-meta-load="${index}" style="font-size:12px; padding:3px 10px; margin-left:6px;">Charger</button></li>`;
        }).join('') + '</ul>';
        const best = close[0];
        if (best && best.similarity >= 0.3 && best.missing.length) {
            const list = arr => arr.slice(0, 12).map(e => `<li>${e.quantity} × ${escapeHtml(toLocal(e.fullName))}</li>`).join('');
            html += `<div style="display:flex; gap:24px; flex-wrap:wrap; font-size:13px; margin-top:8px;">
                <div><h4 style="color:var(--accent-gold);">Dans « ${escapeHtml(best.deck.archetype)} », pas dans le vôtre</h4><ul>${list(best.missing)}</ul></div>
                <div><h4 style="color:var(--accent-gold);">Dans le vôtre, pas dans « ${escapeHtml(best.deck.archetype)} »</h4><ul>${list(best.extra)}</ul></div>
            </div>`;
        }
        return html + '<div style="margin-bottom:28px;"></div>';
    }

    metaSection.addEventListener('click', e => {
        const btn = e.target.closest('[data-meta-load]');
        const meta = btn && metaStore.decks[Number(btn.dataset.metaLoad)];
        if (!meta || !store.cardDB?.ready) return;
        const db = store.cardDB;
        const deck = new Deck();
        meta.entries.forEach(en => deck.addCard(db.translateFullName(en.fullName, 'en', db.language), en.quantity));
        store.setDeck(deck);
        showToast(`Deck méta « ${meta.archetype} » chargé`);
    });

    function getDeckColors(deck) {
        const colorSet = new Set();
        deck.cards.forEach(({ fullName }) => {
            const card = store.cardDB.getCardById(fullName);
            if (card) {
                card.color.split('-').forEach(c => {
                    const trimmed = c.trim();
                    if (['Amber', 'Amethyst', 'Emerald', 'Ruby', 'Sapphire', 'Steel'].includes(trimmed)) {
                        colorSet.add(trimmed);
                    }
                });
            }
        });
        return [...colorSet].sort();
    }

    function runSimulation(deck, btn, resultsDiv) {
        if (isDestroyed) return;
        btn.disabled = true;
        btn.textContent = '⏳ Simulation en cours... (quelques secondes)';
        resultsDiv.innerHTML = '';
        if (simTimeoutId) clearTimeout(simTimeoutId);
        simTimeoutId = setTimeout(() => {
            if (isDestroyed) return;
            try {
                const perfMap = evaluateCardPerformance(deck, store.cardDB, 500);
                resultsDiv.innerHTML = renderPerformanceTable(perfMap, deck);
            } catch (e) {
                resultsDiv.innerHTML = '<p style="color:var(--text-muted);">Erreur lors de la simulation.</p>';
                console.error(e);
            }
            btn.disabled = false;
            btn.textContent = '⚡ Relancer la simulation';
            simTimeoutId = null;
        }, 50);
    }

    function runOptimizer(deck, btn, resultsDiv) {
        if (isDestroyed) return;
        btn.disabled = true;
        btn.textContent = '⏳ Optimisation en cours... (peut être long)';
        resultsDiv.innerHTML = '';
        if (simTimeoutId) clearTimeout(simTimeoutId);
        simTimeoutId = setTimeout(() => {
            if (isDestroyed) return;
            try {
                const results = optimizeCopies(deck, store.cardDB, 500);
                resultsDiv.innerHTML = renderOptimizationResults(results);
            } catch (e) {
                resultsDiv.innerHTML = '<p style="color:var(--text-muted);">Erreur lors de l\'optimisation.</p>';
                console.error(e);
            }
            btn.disabled = false;
            btn.textContent = '⚡ Relancer l\'optimisation';
            simTimeoutId = null;
        }, 50);
    }

    function renderGameSection(deck) {
        const total = deck.getTotalCards();
        gameSection.innerHTML = `
            <h3 style="color:var(--accent-gold); margin-bottom:12px;">Simulateur de parties (règles complètes)</h3>
            <p style="color:var(--text-muted); font-size:14px; margin-bottom:12px;">
                Deux joueurs, tour par tour : encrier, jeu des cartes, quêtes, défis (Evasive, Bodyguard, Resist, Challenger, Rush, Reckless, Ward), Shift, chansons, lieux.
                À chaque tour l'IA explore toutes les suites d'actions possibles et joue la meilleure. Ici, votre deck joue contre lui-même (miroir) : le résultat mesure surtout sa vitesse et sa régularité.
            </p>
            <div style="display:flex; gap:12px; align-items:center; flex-wrap:wrap;">
                <button id="run-game-btn" class="clear-filters-btn" style="font-size:14px; padding:8px 16px;" ${total < 40 ? 'disabled' : ''}>
                    ♟️ Simuler 100 parties
                </button>
                <span id="game-progress" style="color:var(--text-muted); font-size:13px;">${total < 40 ? 'Il faut au moins 40 cartes.' : ''}</span>
            </div>
            <div id="game-results" style="margin-top:16px;"></div>`;
        const btn = gameSection.querySelector('#run-game-btn');
        const progress = gameSection.querySelector('#game-progress');
        const out = gameSection.querySelector('#game-results');
        btn.addEventListener('click', async () => {
            if (isDestroyed || !store.cardDB || !store.cardDB.ready) return;
            btn.disabled = true;
            out.innerHTML = '';
            await store.cardDB.ensureEnglish();
            const engineDeck = toEngineDeck(deck.cards, store.cardDB);
            const fidelity = deckFidelity(engineDeck);
            try {
                const stats = await simulateMatches(engineDeck, engineDeck, {
                    games: 100,
                    onProgress: ratio => { progress.textContent = `Simulation… ${Math.round(ratio * 100)} %`; }
                });
                if (isDestroyed) return;
                progress.textContent = '';
                out.innerHTML = renderGameStats(stats, fidelity);
            } catch (e) {
                console.error(e);
                progress.textContent = 'Erreur pendant la simulation.';
            }
            btn.disabled = false;
            btn.textContent = '♟️ Relancer 100 parties';
        });
    }

    function runReplacements(deck, btn, resultsDiv) {
        btn.disabled = true;
        btn.textContent = '⏳ Recherche en cours...';
        setTimeout(() => {
            if (isDestroyed) return;
            try {
                const suggestions = suggestReplacements(deck, store.cardDB, { metaStore, maxSuggestions: 5, simulations: 300 });
                resultsDiv.innerHTML = renderReplacements(suggestions);
            } catch (e) {
                resultsDiv.innerHTML = '<p style="color:var(--text-muted);">Erreur lors de la recherche de remplacements.</p>';
                console.error(e);
            }
            btn.disabled = false;
            btn.textContent = '🔄 Relancer la recherche';
        }, 50);
    }

    // Écouteurs
    const onDeckChanged = update;
    const onDataLoaded = update;
    store.on('deck-changed', onDeckChanged);
    store.on('data-loaded', onDataLoaded);
    if (store.cardDB && store.cardDB.ready) update();
    metaStore.onReady(() => {
        if (!isDestroyed) updateMetaSection(store.currentDeck);
    });

    const destroy = () => {
        isDestroyed = true;
        if (simTimeoutId) clearTimeout(simTimeoutId);
        store.off('deck-changed', onDeckChanged);
        store.off('data-loaded', onDataLoaded);
    };

    const view = container;
    view.destroy = destroy;
    return view;
}

// ---------- Fonctions de rendu ----------

function renderPerformanceTable(perfMap, deck) {
    if (!perfMap || perfMap.size === 0) return '<p style="color:var(--text-muted);">Aucune donnée de simulation disponible.</p>';

    const rows = [];
    for (const [fullName, perf] of perfMap) {
        const card = store.cardDB.getCardById(fullName);
        const displayName = card ? card.fullName : fullName;
        const isPlayable = card && card.type === 'Character';
        const playRate = isPlayable ? (perf.playRate * 100).toFixed(1) + '%' : 'Non jouable';
        const inkRate = (perf.inkRate * 100).toFixed(1) + '%';
        const deadRate = (perf.deadRate * 100).toFixed(1) + '%';
        const avgCopies = isPlayable ? perf.avgCopiesPlayed.toFixed(2) : '–';

        const playBar = isPlayable ? `<div style="background:var(--surface-card); height:6px; border-radius:3px; width:100px; display:inline-block; margin-left:8px;"><div style="width:${(perf.playRate*100).toFixed(1)}%; height:100%; background:#4caf50; border-radius:3px;"></div></div>` : '';
        const deadBar = `<div style="background:var(--surface-card); height:6px; border-radius:3px; width:100px; display:inline-block; margin-left:8px;"><div style="width:${(perf.deadRate*100).toFixed(1)}%; height:100%; background:#f44336; border-radius:3px;"></div></div>`;

        rows.push(`
            <tr>
                <td style="font-weight:500;">${displayName}</td>
                <td>${playRate} ${playBar}</td>
                <td>${inkRate}</td>
                <td>${deadRate} ${deadBar}</td>
                <td>${avgCopies}</td>
            </tr>
        `);
    }

    return `
        <table style="width:100%; border-collapse: collapse; margin-top:12px;">
            <thead>
                <tr style="border-bottom:1px solid var(--border-color); text-align:left;">
                    <th style="padding:8px;">Carte</th>
                    <th style="padding:8px;">Taux de jeu</th>
                    <th style="padding:8px;">Taux d'encrage</th>
                    <th style="padding:8px;">Taux de carte morte</th>
                    <th style="padding:8px;">Copies jouées (moy.)</th>
                </tr>
            </thead>
            <tbody>
                ${rows.join('')}
            </tbody>
        </table>
        <p style="color:var(--text-muted); font-size:12px; margin-top:8px;">
            <strong>Taux de jeu</strong> : probabilité que la carte soit jouée au moins une fois (personnages uniquement).<br>
            <strong>Taux d'encrage</strong> : probabilité qu'elle soit utilisée comme encre.<br>
            <strong>Taux de carte morte</strong> : probabilité qu'elle reste en main sans être ni jouée ni encrée.<br>
            <strong>Copies jouées</strong> : nombre moyen d'exemplaires mis en jeu par partie.
        </p>
    `;
}

function renderGameStats(stats, fidelity) {
    const games = stats.games || 1;
    const pct = n => `${((n / games) * 100).toFixed(0)} %`;
    const decided = stats.wins[0] + stats.wins[1];
    const firstShare = decided ? (stats.byFirst[0] / decided) * 100 : 50;
    const avgTurns = stats.turns / games / 2; // tours par joueur
    const fid = Math.round(fidelity.ratio * 100);
    const fidColor = fid >= 80 ? '#4caf50' : fid >= 50 ? '#ff9800' : '#f44336';
    const missing = fidelity.incomplete.slice(0, 12).map(c => `<li><strong>${escapeHtml(c.id)}</strong> : ${escapeHtml(c.unparsed.slice(0, 2).join(' / ').slice(0, 140))}</li>`).join('');
    return `
        <div style="display:grid; grid-template-columns:repeat(auto-fit,minmax(170px,1fr)); gap:12px;">
            <div class="stat-card"><div style="color:var(--text-muted); font-size:12px;">Parties</div><div style="font-size:24px; font-weight:700;">${stats.games}</div></div>
            <div class="stat-card"><div style="color:var(--text-muted); font-size:12px;">Victoire du joueur qui commence</div><div style="font-size:24px; font-weight:700;">${firstShare.toFixed(0)} %</div></div>
            <div class="stat-card"><div style="color:var(--text-muted); font-size:12px;">Durée moyenne</div><div style="font-size:24px; font-weight:700;">${avgTurns.toFixed(1)} tours</div></div>
            <div class="stat-card"><div style="color:var(--text-muted); font-size:12px;">Lore moyen en fin de partie</div><div style="font-size:24px; font-weight:700;">${(stats.lore[0] / games).toFixed(1)}</div></div>
        </div>
        <p style="margin-top:14px; font-size:13px;">
            Fidélité aux règles : <strong style="color:${fidColor};">${fid} %</strong> des cartes du deck sont entièrement modélisées.
            ${fid < 100 ? 'Pour les autres, les mots-clés et les statistiques sont appliqués, mais certains effets de texte sont ignorés : le résultat est une estimation.' : ''}
        </p>
        ${missing ? `<details style="margin-top:8px; font-size:13px; color:var(--text-muted);"><summary style="cursor:pointer;">Effets non modélisés (${fidelity.incomplete.length} cartes)</summary><ul style="padding-left:20px; margin-top:8px;">${missing}</ul></details>` : ''}
        ${stats.truncated ? `<p style="color:var(--text-muted); font-size:12px; margin-top:8px;">${stats.truncated} tours ont dépassé le budget d'exploration (meilleur coup trouvé retenu).</p>` : ''}`;
}

function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

function renderReplacements(list) {
    if (!list || list.length === 0) {
        return '<p style="color:var(--text-muted);">Aucun remplacement clairement meilleur trouvé dans vos encres.</p>';
    }
    const rows = list.map(s => `
        <tr style="border-top:1px solid var(--border-color);">
            <td style="padding:8px;">${s.copies} × ${escapeHtml(s.out)}</td>
            <td style="padding:8px; color:var(--accent-gold); font-weight:600;">→ ${escapeHtml(s.in)}</td>
            <td style="padding:8px; color:var(--text-muted); font-size:13px;">${s.reasons.map(escapeHtml).join(' · ')}</td>
        </tr>`).join('');
    return `<div style="overflow-x:auto;"><table style="width:100%; border-collapse:collapse;">
        <thead><tr style="text-align:left;"><th style="padding:8px;">Retirer</th><th style="padding:8px;">Ajouter</th><th style="padding:8px;">Pourquoi</th></tr></thead>
        <tbody>${rows}</tbody></table></div>
        <p style="color:var(--text-muted); font-size:12px; margin-top:8px;">
            Seules les cartes légales en format Core sont proposées. Le simulateur ne modélise pas les effets des actions et objets : ils sont comparés entre eux uniquement.
        </p>`;
}

function renderOptimizationResults(optResults) {
    if (!optResults || optResults.length === 0) return '<p style="color:var(--text-muted);">Aucun résultat.</p>';

    let html = `<table style="width:100%; border-collapse:collapse;">
        <thead>
            <tr style="border-bottom:1px solid var(--border-color); text-align:left;">
                <th style="padding:8px;">Carte</th>
                <th style="padding:8px;">Qté actuelle</th>
                <th style="padding:8px;">Qté optimale</th>
                <th style="padding:8px;">Lore moyen</th>
                <th style="padding:8px;">Stabilité encre</th>
                <th style="padding:8px;">Score</th>
            </tr>
        </thead>
        <tbody>`;

    for (const item of optResults) {
        const card = store.cardDB.getCardById(item.fullName);
        const displayName = card ? card.fullName : item.fullName;
        const currentQty = store.currentDeck.cards.find(c => c.fullName === item.fullName)?.quantity || 0;
        const best = item.results.find(r => r.quantity === item.bestQuantity);
        if (!best) continue;
        const score = best.score.toFixed(1);

        html += `<tr>
            <td>${displayName}</td>
            <td>${currentQty}</td>
            <td style="font-weight:bold; color:var(--accent-gold);">${item.bestQuantity}</td>
            <td>${best.avgLore.toFixed(1)}</td>
            <td>${(best.inkStability*100).toFixed(1)}%</td>
            <td>${score}</td>
        </tr>`;
    }

    html += `</tbody></table>`;
    html += `<p style="color:var(--text-muted); font-size:12px; margin-top:8px;">
        Score = lore moyen sur 10 tours + ½ lore au tour 6 + bonus de stabilité d'encre (×4). Les parties simulées sont identiques d'une variante à l'autre ; un changement n'est proposé que s'il gagne plus de 1 %.
    </p>`;
    return html;
}

function renderAnalysis(a) {
    if (a.error) return `<p style="color:var(--text-muted)">${a.error}</p>`;

    const progressBar = (value, max, color = 'var(--accent-gold)') => {
        const pct = Math.min(100, (value / max) * 100);
        return `<div style="background:var(--surface-card); height:8px; border-radius:4px; margin:6px 0;">
            <div style="width:${pct}%; height:100%; background:${color}; border-radius:4px;"></div>
        </div>`;
    };

    const curveRows = a.costCurve.map((count, cost) => {
        let color = 'var(--text-muted)';
        if (cost >= 1 && cost <= 3) color = count >= 8 ? '#4caf50' : '#ff9800';
        else if (cost >= 4 && cost <= 5) color = count >= 4 ? '#4caf50' : '#ff9800';
        else if (cost >= 6) color = count <= 4 ? '#4caf50' : '#f44336';
        return `
            <div style="margin-bottom:12px;">
                <div style="display:flex; justify-content:space-between; font-size:13px;">
                    <span>Coût ${cost === 9 ? '9+' : cost}</span>
                    <span style="font-weight:bold; color:${color}">${count} carte${count>1?'s':''}</span>
                </div>
                ${progressBar(count, 12, color)}
            </div>`;
    }).join('');

    const typeBars = Object.entries(a.types).map(([type, count]) => {
        const max = Math.max(...Object.values(a.types), 1);
        const color = type === 'Personnage' ? '#4caf50' : (type === 'Action' ? '#2196f3' : (type === 'Objet' ? '#ff9800' : (type === 'Lieu' ? '#9c27b0' : '#607d8b')));
        return `
            <div style="margin-bottom:10px;">
                <div style="display:flex; justify-content:space-between; font-size:13px;">
                    <span>${type}</span>
                    <span>${count}</span>
                </div>
                ${progressBar(count, max, color)}
            </div>`;
    }).join('');

    const synergyItems = a.synergies.map(s => `<li>${s.message}</li>`).join('');

    return `
        <div style="display:grid; grid-template-columns:1fr 1fr; gap:30px;">
            <div>
                <h3 style="color:var(--accent-gold); margin-bottom:10px;">Courbe de coût</h3>
                ${curveRows}
            </div>
            <div>
                <h3 style="color:var(--accent-gold); margin-bottom:10px;">Types</h3>
                ${typeBars}
                <h3 style="color:var(--accent-gold); margin-top:20px; margin-bottom:10px;">Encre</h3>
                <div style="font-size:14px;">
                    <div>Encrables : ${a.inkableCount} / ${a.totalCards}</div>
                    <div>Ratio : <span style="font-weight:bold; color:${a.inkRatio>=0.6?'#4caf50':'#f44336'}">${(a.inkRatio*100).toFixed(1)}%</span></div>
                </div>
                <h3 style="color:var(--accent-gold); margin-top:20px; margin-bottom:10px;">Probabilités</h3>
                <div>Probabilité d'avoir au moins une carte jouable (coût ≤2) en main de départ : <strong>${(a.probEarlyPlay*100).toFixed(1)}%</strong></div>
                <div>Probabilité d'avoir au moins une carte encrable en main : <strong>${(a.probInkable*100).toFixed(1)}%</strong></div>
            </div>
        </div>
        <div style="margin-top:30px;">
            <h3 style="color:var(--accent-gold); margin-bottom:10px;">Points faibles</h3>
            ${a.warnings.length ? '<ul style="color:var(--text-muted); padding-left:20px;">' + a.warnings.map(w => `<li style="margin-bottom:6px;">${w}</li>`).join('') + '</ul>' : '<p style="color:var(--text-muted);">Aucun problème détecté.</p>'}
        </div>
        <div style="margin-top:20px;">
            <h3 style="color:var(--accent-gold); margin-bottom:10px;">Synergies</h3>
            ${synergyItems ? '<ul style="color:var(--text-muted); padding-left:20px;">' + synergyItems + '</ul>' : '<p style="color:var(--text-muted);">Aucune synergie forte détectée.</p>'}
        </div>
        <div style="margin-top:30px; text-align:center;">
            <h3 style="color:var(--accent-gold);">Score de cohérence</h3>
            <div style="font-size:48px; font-weight:bold; color:var(--accent-gold);">${a.score}/100</div>
            <p style="color:var(--text-muted);">Ce score est indicatif et reflète l'équilibre du deck.</p>
        </div>
    `;
}
