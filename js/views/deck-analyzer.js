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

    // ---------- Contenu principal : une section (panneau) par outil, titres h2 ----------
    const main = document.createElement('div');
    main.className = 'analyzer';
    container.appendChild(main);

    const makeSection = id => { const el = document.createElement('section'); el.id = id; el.className = 'panel'; main.appendChild(el); return el; };
    const content = makeSection('analyzer-content');
    const simSection = makeSection('simulation-section');
    const gameSection = makeSection('game-section');
    const optSection = makeSection('optimization-section');
    const replaceSection = makeSection('replace-section');
    const metaSection = makeSection('meta-section');

    let isDestroyed = false;
    let simTimeoutId = null;

    function update() {
        if (isDestroyed) return;
        const deck = store.currentDeck;
        if (!deck) {
            content.innerHTML = '<p class="notice">Deck non initialisé.</p>';
            [simSection, gameSection, optSection, replaceSection, metaSection].forEach(s => { s.innerHTML = ''; });
            return;
        }

        const analysis = analyzeDeck(deck, store.cardDB);
        content.innerHTML = renderAnalysis(analysis);

        // --- Simulation Monte Carlo ---
        simSection.innerHTML = `
            <h2 class="panel-title">Performance par carte</h2>
            <p class="lead">Simulation Monte Carlo : à quelle fréquence chaque carte est jouée, encrée ou reste coincée en main.</p>
            <div class="actions"><button id="run-simulation-btn" type="button" class="btn btn--primary">Lancer la simulation (500 parties)</button></div>
            <div id="sim-results" class="table-wrap" aria-live="polite"></div>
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
            <h2 class="panel-title">Optimisation des quantités</h2>
            <p class="lead">Teste, carte par carte, combien d’exemplaires donnent les meilleurs résultats (Copy Optimizer).</p>
            <div class="actions"><button id="run-optimizer-btn" type="button" class="btn btn--primary">Lancer l'optimisation (500 simulations par carte)</button></div>
            <div id="opt-results" class="table-wrap" aria-live="polite"></div>
        `;
        replaceSection.innerHTML = `
            <h2 class="panel-title">Remplacements suggérés</h2>
            <p class="lead">Cherche dans vos encres des cartes plus efficaces que les plus faibles du deck, en tenant compte de la courbe d'encre et de la méta, puis vérifie chaque échange par simulation.</p>
            <div class="actions"><button id="run-replace-btn" type="button" class="btn btn--primary">Suggérer des remplacements</button></div>
            <div id="replace-results" class="table-wrap" aria-live="polite"></div>
        `;
        const replaceBtn = replaceSection.querySelector('#run-replace-btn');
        const replaceResultsDiv = replaceSection.querySelector('#replace-results');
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
            metaSection.innerHTML = decksHtml || '<h2 class="panel-title">Méta</h2><p class="notice">Aucune donnée méta disponible. Les suggestions s’appuient sur la courbe d’encre, les statistiques des cartes et la simulation.</p>';
            return;
        }
        const deckColors = getDeckColors(deck);
        if (deckColors.length === 0) {
            metaSection.innerHTML = decksHtml + '<h3 class="panel-sub">Données méta</h3><p class="notice">Ajoutez des cartes pour connaître le winrate de cet archétype.</p>';
            return;
        }

        let html = '<h3 class="panel-sub">Données méta</h3>';

        // Winrate global
        const winrate = metaStore.getArchetypeWinrate(deckColors);
        if (winrate !== null) {
            html += `<p>Winrate global de <strong>${deckColors.join('/')}</strong> : <span class="accent">${winrate} %</span></p>`;
        } else {
            html += `<p class="notice">Pas encore de données pour ${deckColors.join('/')}.</p>`;
        }

        // Matchups
        const matchups = metaStore.getMatchups(deckColors);
        if (matchups.length > 0) {
            html += '<h3 class="panel-sub">Matchups</h3><ul class="plain-list">';
            matchups.forEach(m => {
                const isA = m.archetypeA === deckColors.join('/');
                const opponent = isA ? m.archetypeB : m.archetypeA;
                const myWinrate = isA ? m.winrateA : m.winrateB;
                const colorClass = myWinrate >= 50 ? '#4caf50' : '#f44336';
                html += `<li><span class="muted">vs ${opponent}</span> : <strong class="${myWinrate >= 50 ? 'good' : 'bad'}">${myWinrate.toFixed(1)} %</strong> <span class="hint">(${m.gamesPlayed} parties)</span></li>`;
            });
            html += '</ul>';
        } else {
            html += '<p class="notice">Aucune donnée de matchup.</p>';
        }

        // Cartes performantes du deck (si données méta)
        html += '<h3 class="panel-sub">Winrate des cartes (méta)</h3>';
        let cardFound = false;
        deck.cards.forEach(({ fullName }) => {
            const wr = metaStore.getCardWinrate(fullName);
            if (wr !== null) {
                cardFound = true;
                html += `<div class="meter-label"><span>${fullName}</span><strong class="${wr >= 50 ? 'good' : 'bad'}">${wr} %</strong></div>`;
            }
        });
        if (!cardFound) html += '<p class="notice">Aucune donnée pour ces cartes.</p>';

        metaSection.innerHTML = decksHtml + html;
    }

    /** Comparaison avec les decks méta réels collés depuis un site de statistiques (meta/decks.json). */
    function renderRealMetaDecks(deck) {
        if (!metaStore.hasDecks || !store.cardDB || !store.cardDB.ready) return '';
        const db = store.cardDB;
        const info = metaStore.decksInfo;
        const link = info?.url ? `<a href="${escapeHtml(info.url)}" target="_blank" rel="noopener">${escapeHtml(sourceLabel(info))}</a>` : escapeHtml(sourceLabel(info));
        let html = `<h2 class="panel-title">Decks méta réels</h2>
            <p class="lead">${metaStore.decks.length} decks · source : ${link}</p>`;
        if (!db.isLoaded('en')) {
            db.ensureEnglish().then(() => { if (!isDestroyed && store.currentDeck === deck) updateMetaSection(deck); }).catch(() => {});
            return html + '<p class="notice">Chargement…</p>';
        }
        const toLocal = name => db.translateFullName(name, 'en', db.language);
        const mine = deck.cards.map(({ fullName, quantity }) => ({ fullName: db.translateFullName(fullName, db.language, 'en'), quantity }));
        if (mine.length === 0) return html + '<p class="notice">Ajoutez des cartes pour comparer votre deck aux decks méta.</p>';
        const close = closestMetaDecks(mine, metaStore.decks, 3);
        const stats = d => [d.winrate != null ? `${d.winrate} % de victoires` : (d.criteria || ''), d.games ? `${d.games} parties` : '', d.lists ? `${d.lists} listes` : ''].filter(Boolean).join(', ');
        html += '<ul class="plain-list">' + close.map(c => {
            const index = metaStore.decks.indexOf(c.deck);
            return `<li><strong>${escapeHtml(c.deck.archetype)}</strong>
                <span class="hint">${escapeHtml(stats(c.deck))}</span> :
                <span class="accent">${Math.round(c.similarity * 100)} % de cartes en commun</span>
                <button type="button" class="btn btn--sm" data-meta-load="${index}">Charger</button></li>`;
        }).join('') + '</ul>';
        const best = close[0];
        if (best && best.similarity >= 0.3 && best.missing.length) {
            const list = arr => arr.slice(0, 12).map(e => `<li>${e.quantity} × ${escapeHtml(toLocal(e.fullName))}</li>`).join('');
            html += `<div class="columns">
                <div><h3 class="panel-sub">Dans « ${escapeHtml(best.deck.archetype)} », pas dans le vôtre</h3><ul class="bullet-list">${list(best.missing)}</ul></div>
                <div><h3 class="panel-sub">Dans le vôtre, pas dans « ${escapeHtml(best.deck.archetype)} »</h3><ul class="bullet-list">${list(best.extra)}</ul></div>
            </div>`;
        }
        return html;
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
        btn.textContent = 'Simulation en cours… (quelques secondes)';
        resultsDiv.innerHTML = '';
        if (simTimeoutId) clearTimeout(simTimeoutId);
        simTimeoutId = setTimeout(() => {
            if (isDestroyed) return;
            try {
                const perfMap = evaluateCardPerformance(deck, store.cardDB, 500);
                resultsDiv.innerHTML = renderPerformanceTable(perfMap, deck);
            } catch (e) {
                resultsDiv.innerHTML = '<p class="notice notice--error">Erreur lors de la simulation.</p>';
                console.error(e);
            }
            btn.disabled = false;
            btn.textContent = 'Relancer la simulation';
            simTimeoutId = null;
        }, 50);
    }

    function runOptimizer(deck, btn, resultsDiv) {
        if (isDestroyed) return;
        btn.disabled = true;
        btn.textContent = 'Optimisation en cours… (peut être long)';
        resultsDiv.innerHTML = '';
        if (simTimeoutId) clearTimeout(simTimeoutId);
        simTimeoutId = setTimeout(() => {
            if (isDestroyed) return;
            try {
                const results = optimizeCopies(deck, store.cardDB, 500);
                resultsDiv.innerHTML = renderOptimizationResults(results);
            } catch (e) {
                resultsDiv.innerHTML = '<p class="notice notice--error">Erreur lors de l\'optimisation.</p>';
                console.error(e);
            }
            btn.disabled = false;
            btn.textContent = 'Relancer l\'optimisation';
            simTimeoutId = null;
        }, 50);
    }

    function renderGameSection(deck) {
        const total = deck.getTotalCards();
        gameSection.innerHTML = `
            <h2 class="panel-title">Simulateur de parties</h2>
            <p class="lead">Deux joueurs, règles complètes : encrier, quêtes, défis, Shift, chansons, lieux. À chaque tour l'IA explore les suites d'actions possibles et joue la meilleure. Ici votre deck joue contre lui-même (miroir) : le résultat mesure surtout sa vitesse et sa régularité. Pour l'affronter aux decks méta, utilisez <a href="#lab">Théorie &amp; matchups</a>.</p>
            <div class="toolbar">
                <button id="run-game-btn" type="button" class="btn btn--primary" ${total < 40 ? 'disabled' : ''}>Simuler 100 parties</button>
                <span id="game-progress" class="toolbar-status" role="status">${total < 40 ? 'Il faut au moins 40 cartes.' : ''}</span>
            </div>
            <div id="game-results" aria-live="polite"></div>`;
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
            btn.textContent = 'Relancer 100 parties';
        });
    }

    function runReplacements(deck, btn, resultsDiv) {
        btn.disabled = true;
        btn.textContent = 'Recherche en cours…';
        setTimeout(() => {
            if (isDestroyed) return;
            try {
                const suggestions = suggestReplacements(deck, store.cardDB, { metaStore, maxSuggestions: 5, simulations: 300 });
                resultsDiv.innerHTML = renderReplacements(suggestions);
            } catch (e) {
                resultsDiv.innerHTML = '<p class="notice notice--error">Erreur lors de la recherche de remplacements.</p>';
                console.error(e);
            }
            btn.disabled = false;
            btn.textContent = 'Relancer la recherche';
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

const miniBar = (p, tone) => `<span class="meter meter--${tone} meter--inline" role="img" aria-label="${(p * 100).toFixed(0)} %"><span class="meter-fill" style="width:${Math.min(100, p * 100).toFixed(1)}%"></span></span>`;

function renderPerformanceTable(perfMap, deck) {
    if (!perfMap || perfMap.size === 0) return '<p class="notice">Aucune donnée de simulation disponible.</p>';

    const rows = [];
    for (const [fullName, perf] of perfMap) {
        const card = store.cardDB.getCardById(fullName);
        const displayName = card ? card.fullName : fullName;
        const isPlayable = card && card.type === 'Character';
        const playRate = isPlayable ? (perf.playRate * 100).toFixed(1) + ' %' : 'Non jouable';
        const inkRate = (perf.inkRate * 100).toFixed(1) + ' %';
        const deadRate = (perf.deadRate * 100).toFixed(1) + ' %';
        const avgCopies = isPlayable ? perf.avgCopiesPlayed.toFixed(2) : '–';
        rows.push(`
            <tr>
                <th scope="row">${escapeHtml(displayName)}</th>
                <td>${playRate} ${isPlayable ? miniBar(perf.playRate, 'good') : ''}</td>
                <td>${inkRate}</td>
                <td>${deadRate} ${miniBar(perf.deadRate, 'bad')}</td>
                <td class="num">${avgCopies}</td>
            </tr>`);
    }

    return `
        <table class="data-table">
            <caption>Une ligne par carte du deck, sur 500 parties simulées.</caption>
            <thead><tr><th scope="col">Carte</th><th scope="col">Taux de jeu</th><th scope="col">Taux d'encrage</th><th scope="col">Taux de carte morte</th><th scope="col" class="num">Copies jouées (moy.)</th></tr></thead>
            <tbody>${rows.join('')}</tbody>
        </table>
        <ul class="fineprint plain-list">
            <li><strong>Taux de jeu</strong> : probabilité que la carte soit jouée au moins une fois (personnages uniquement).</li>
            <li><strong>Taux d'encrage</strong> : probabilité qu'elle soit utilisée comme encre.</li>
            <li><strong>Taux de carte morte</strong> : probabilité qu'elle reste en main sans être ni jouée ni encrée.</li>
            <li><strong>Copies jouées</strong> : nombre moyen d'exemplaires mis en jeu par partie.</li>
        </ul>`;
}

function renderGameStats(stats, fidelity) {
    const games = stats.games || 1;
    const decided = stats.wins[0] + stats.wins[1];
    const firstShare = decided ? (stats.byFirst[0] / decided) * 100 : 50;
    const avgTurns = stats.turns / games / 2; // tours par joueur
    const fid = Math.round(fidelity.ratio * 100);
    const fidTone = fid >= 80 ? 'good' : fid >= 50 ? 'warn' : 'bad';
    const missing = fidelity.incomplete.slice(0, 12).map(c => `<li><strong>${escapeHtml(c.id)}</strong> : ${escapeHtml(c.unparsed.slice(0, 2).join(' / ').slice(0, 140))}</li>`).join('');
    const card = (label, value) => `<div class="stat-card"><div class="stat-card-label">${label}</div><div class="stat-card-value">${value}</div></div>`;
    return `
        <div class="stat-grid">
            ${card('Parties', stats.games)}
            ${card('Victoire du joueur qui commence', firstShare.toFixed(0) + ' %')}
            ${card('Durée moyenne', avgTurns.toFixed(1) + ' tours')}
            ${card('Lore moyen en fin de partie', (stats.lore[0] / games).toFixed(1))}
        </div>
        <p class="hint">Fidélité aux règles : <strong class="meter-value--${fidTone}">${fid} %</strong> des cartes du deck sont entièrement modélisées.
            ${fid < 100 ? 'Pour les autres, les mots-clés et les statistiques sont appliqués, mais certains effets de texte sont ignorés : le résultat est une estimation.' : ''}</p>
        ${missing ? `<details class="details"><summary class="hint">Effets non modélisés (${fidelity.incomplete.length} cartes)</summary><ul class="bullet-list">${missing}</ul></details>` : ''}
        ${stats.truncated ? `<p class="hint">${stats.truncated} tours ont dépassé le budget d'exploration (meilleur coup trouvé retenu).</p>` : ''}`;
}

function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

function renderReplacements(list) {
    if (!list || list.length === 0) {
        return '<p class="notice">Aucun remplacement clairement meilleur trouvé dans vos encres.</p>';
    }
    const rows = list.map(s => `
        <tr>
            <td>${s.copies} × ${escapeHtml(s.out)}</td>
            <td class="accent">→ ${escapeHtml(s.in)}</td>
            <td class="muted">${s.reasons.map(escapeHtml).join(' · ')}</td>
        </tr>`).join('');
    return `<table class="data-table">
        <thead><tr><th scope="col">Retirer</th><th scope="col">Ajouter</th><th scope="col">Pourquoi</th></tr></thead>
        <tbody>${rows}</tbody></table>
        <p class="fineprint">Seules les cartes légales en format Core sont proposées. Le simulateur ne modélise pas les effets des actions et objets : ils sont comparés entre eux uniquement.</p>`;
}

function renderOptimizationResults(optResults) {
    if (!optResults || optResults.length === 0) return '<p class="notice">Aucun résultat.</p>';

    let rows = '';
    for (const item of optResults) {
        const card = store.cardDB.getCardById(item.fullName);
        const displayName = card ? card.fullName : item.fullName;
        const currentQty = store.currentDeck.cards.find(c => c.fullName === item.fullName)?.quantity || 0;
        const best = item.results.find(r => r.quantity === item.bestQuantity);
        if (!best) continue;
        rows += `<tr>
            <th scope="row">${escapeHtml(displayName)}</th>
            <td class="num">${currentQty}</td>
            <td class="num accent">${item.bestQuantity}</td>
            <td class="num">${best.avgLore.toFixed(1)}</td>
            <td class="num">${(best.inkStability * 100).toFixed(1)} %</td>
            <td class="num">${best.score.toFixed(1)}</td>
        </tr>`;
    }
    return `<table class="data-table">
        <thead><tr><th scope="col">Carte</th><th scope="col" class="num">Qté actuelle</th><th scope="col" class="num">Qté optimale</th><th scope="col" class="num">Lore moyen</th><th scope="col" class="num">Stabilité encre</th><th scope="col" class="num">Score</th></tr></thead>
        <tbody>${rows}</tbody></table>
        <p class="fineprint">Score = lore moyen sur 10 tours + ½ lore au tour 6 + bonus de stabilité d'encre (×4). Les parties simulées sont identiques d'une variante à l'autre ; un changement n'est proposé que s'il gagne plus de 1 %.</p>`;
}

function renderAnalysis(a) {
    if (a.error) return `<h2 class="panel-title">Analyse du deck</h2><p class="notice">${a.error}</p>`;

    const meter = (label, valueHtml, value, max, tone) => `
        <div class="meter-row">
            <div class="meter-label"><span>${label}</span><span class="${tone && tone !== 'info' ? 'meter-value--' + tone : ''}">${valueHtml}</span></div>
            <div class="meter meter--${tone || 'gold'}" role="img" aria-label="${label} : ${value}"><div class="meter-fill" style="width:${Math.min(100, (value / max) * 100)}%"></div></div>
        </div>`;

    const curveRows = a.costCurve.map((count, cost) => {
        let tone = 'muted';
        if (cost >= 1 && cost <= 3) tone = count >= 8 ? 'good' : 'warn';
        else if (cost >= 4 && cost <= 5) tone = count >= 4 ? 'good' : 'warn';
        else if (cost >= 6) tone = count <= 4 ? 'good' : 'bad';
        return meter(`Coût ${cost === 9 ? '9+' : cost}`, `${count} carte${count > 1 ? 's' : ''}`, count, 12, tone === 'muted' ? 'info' : tone);
    }).join('');

    const maxType = Math.max(...Object.values(a.types), 1);
    const typeTone = { Personnage: 'good', Action: 'info', Objet: 'warn', Lieu: 'gold' };
    const typeBars = Object.entries(a.types).map(([type, count]) => meter(type, count, count, maxType, typeTone[type] || 'info')).join('');

    const list = (items, empty) => items.length ? `<ul class="check-list">${items.map(i => `<li>${i}</li>`).join('')}</ul>` : `<p class="muted">${empty}</p>`;

    return `
        <h2 class="panel-title">Analyse du deck</h2>
        <p class="lead">Lecture rapide de la courbe, des types, de l'encre et des points faibles de votre deck.</p>
        <div class="grid-2">
            <div>
                <h3 class="panel-sub">Courbe de coût</h3>
                ${curveRows}
            </div>
            <div>
                <h3 class="panel-sub">Types</h3>
                ${typeBars}
                <h3 class="panel-sub">Encre</h3>
                <p>Encrables : ${a.inkableCount} / ${a.totalCards}</p>
                <p>Ratio : <strong class="meter-value--${a.inkRatio >= 0.6 ? 'good' : 'bad'}">${(a.inkRatio * 100).toFixed(1)} %</strong></p>
                <h3 class="panel-sub">Probabilités</h3>
                <p>Au moins une carte jouable (coût ≤ 2) en main de départ : <strong>${(a.probEarlyPlay * 100).toFixed(1)} %</strong></p>
                <p>Au moins une carte encrable en main : <strong>${(a.probInkable * 100).toFixed(1)} %</strong></p>
            </div>
        </div>
        <h3 class="panel-sub">Points faibles</h3>
        ${list(a.warnings, 'Aucun problème détecté.')}
        <h3 class="panel-sub">Synergies</h3>
        ${list(a.synergies.map(s => s.message), 'Aucune synergie forte détectée.')}
        <div class="score-card">
            <h3 class="panel-sub">Score de cohérence</h3>
            <div class="result-main">${a.score}/100</div>
            <p class="fineprint">Ce score est indicatif et reflète l'équilibre du deck.</p>
        </div>
    `;
}
