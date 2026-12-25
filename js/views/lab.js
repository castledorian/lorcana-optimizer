// js/views/lab.js
// Laboratoire de théorie : matrice de matchups et test A/B d'une carte contre les decks méta réels.
import { showToast } from '../ui/toast.js';
import { store } from '../store.js';
import metaStore from '../core/meta-store.js';
import { toEngineDeck, deckFidelity } from '../engine/cards.js';
import { analyzeSynergies } from '../lab/synergies.js';
import { loadCollection, saveCollection, mergeCollection, missingFor, rankDecks } from '../lab/collection.js';
import { importDeckFromText } from '../core/deck-io.js';
import { listVersions, saveVersion, deleteVersion, diffCards } from '../lab/versions.js';
import { shareUrl } from '../lab/share.js';
import Deck from '../core/deck.js';
import { copyLimit } from '../core/deck-rules.js';
import { replayMatch, keyMoments } from '../lab/replay.js';
import { simulateHands, drawTable, isGoodHand } from '../lab/hands.js';
import { swapCandidates, optimizeAgainstMeta } from '../lab/optimize.js';
import { matchupMatrix, overall, compareVersions, swapCard, cardContributions } from '../lab/stats.js';

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pct = x => `${(x * 100).toFixed(1)} %`;
const BTN = 'class="btn btn--primary"';
const BTN2 = 'class="btn"';

function bar(p, lo, hi) {
    const tone = p >= 0.55 ? 'good' : p <= 0.45 ? 'bad' : 'mid';
    return `<span class="ci-bar ci-bar--${tone}" role="img" aria-label="${pct(p)}, intervalle ${pct(lo)} à ${pct(hi)}">
        <span class="ci-bar-range" style="left:${lo * 100}%; width:${Math.max(1, (hi - lo) * 100)}%"></span>
        <span class="ci-bar-point" style="left:${p * 100}%"></span><span class="ci-bar-mid"></span></span>`;
}

export function createLabView() {
    const root = document.createElement('div');
    let destroyed = false, busy = false;

    root.innerHTML = `
        <div class="tabs lab-tabs" role="tablist" aria-label="Outils du laboratoire"></div>
        <section class="panel lab-body" role="tabpanel"></section>`;
    const tabsEl = root.querySelector('.lab-tabs');
    const body = root.querySelector('.lab-body');

    const TABS = [
        { id: 'matchups', label: 'Matchups', render: renderMatchups },
        { id: 'optimize', label: 'Optimiser contre la méta', render: renderOptimize },
        { id: 'ab', label: 'Test A/B d’une carte', render: renderAB },
        { id: 'contrib', label: 'Contribution des cartes', render: renderContrib },
        { id: 'hands', label: 'Main de départ & pioche', render: renderHands },
        { id: 'replay', label: 'Rejouer une partie', render: renderReplay },
        { id: 'synergies', label: 'Synergies', render: renderSynergies },
        { id: 'versions', label: 'Versions & partage', render: renderVersions },
        { id: 'collection', label: 'Ma collection', render: renderCollection }
    ];
    let current = TABS[0].id;

    function drawTabs() {
        tabsEl.innerHTML = TABS.map(t => `<button type="button" role="tab" id="tab-${t.id}" data-tab="${t.id}" class="tab" aria-selected="${t.id === current}" tabindex="${t.id === current ? 0 : -1}">${esc(t.label)}</button>`).join('');
        body.setAttribute('aria-labelledby', `tab-${current}`);
    }
    tabsEl.addEventListener('click', e => {
        const b = e.target.closest('[data-tab]');
        if (!b || busy) return;
        current = b.dataset.tab; drawTabs(); show();
    });
    tabsEl.addEventListener('keydown', e => {
        const keys = { ArrowRight: 1, ArrowLeft: -1, Home: 'first', End: 'last' };
        if (!(e.key in keys) || busy) return;
        e.preventDefault();
        const i = TABS.findIndex(t => t.id === current), k = keys[e.key];
        const n = k === 'first' ? 0 : k === 'last' ? TABS.length - 1 : (i + k + TABS.length) % TABS.length;
        current = TABS[n].id; drawTabs(); tabsEl.querySelector(`#tab-${current}`).focus(); show();
    });
    function notice(html) {
        body.className = 'lab-body';
        body.innerHTML = `<div class="notice">${html}</div>`;
    }
    function show() {
        const deck = store.currentDeck;
        const ready = store.cardDB && store.cardDB.ready;
        if (!ready) { notice('<p>Chargement des cartes…</p>'); return; }
        const needsDeck = current !== 'collection' && current !== 'versions';
        if (!deck || (deck.getTotalCards() < 40 && needsDeck)) {
            notice(`<p><strong>Il faut un deck d’au moins 40 cartes pour utiliser cet outil.</strong></p>
                <p>Construisez-le dans le Deck Builder, ou chargez un deck méta depuis l’onglet Analyse.</p>
                <p class="toolbar"><a class="btn btn--primary" href="#deck">Ouvrir le Deck Builder</a><a class="btn" href="#analyze">Charger un deck méta</a></p>`);
            return;
        }
        if (!metaStore.hasDecks) { notice('<p>Aucun deck méta réel disponible (meta/decks.json).</p>'); return; }
        body.className = 'panel lab-body';
        TABS.find(t => t.id === current).render(deck);
    }

    /** Decks méta → decks moteur (noms traduits dans la langue de la base). */
    function metaOpponents(count) {
        const db = store.cardDB;
        const list = metaStore.decks.slice().sort((a, b) => (b.winrate ?? -1) - (a.winrate ?? -1)).slice(0, count);
        return list.map(d => ({
            name: d.archetype,
            deck: toEngineDeck(d.entries.map(e => ({ fullName: db.translateFullName(e.fullName, 'en', db.language), quantity: e.quantity })), db)
        })).filter(o => o.deck.length >= 40);
    }
    const controlsHtml = () => `
        <label class="field">Adversaires
            <select id="lab-count">${[5, 10, 20, metaStore.decks.length].filter((v, i, a) => v <= metaStore.decks.length && a.indexOf(v) === i).map(v => `<option value="${v}">${v === metaStore.decks.length ? `les ${v}` : `${v} premiers`}</option>`).join('')}</select></label>
        <label class="field">Parties par adversaire
            <select id="lab-games"><option value="20">20 (rapide)</option><option value="40" selected>40</option><option value="100">100 (précis)</option></select></label>`;
    const disclaimer = `<p class="fineprint">Résultats simulés par le moteur (le premier joueur alterne). Ils indiquent une tendance : le bot n’est pas un joueur expert et l’intervalle de confiance à 95 % est affiché. Un écart « non significatif » veut dire qu’il faut plus de parties.</p>`;

    // ---------- Matchups ----------
    function renderMatchups(deck) {
        body.innerHTML = `<h2 class="panel-title">Matrice de matchups</h2>
            <p class="lead">Votre deck contre les decks méta réels collés dans <code>meta/decks.json</code>. La barre montre le taux de victoire et son intervalle de confiance ; le trait central marque 50 %.</p>
            <div class="toolbar">${controlsHtml()}<button id="lab-run" type="button" ${BTN}>Lancer</button><span id="lab-progress" class="toolbar-status" role="status"></span></div>
            <div id="lab-out" aria-live="polite"></div>${disclaimer}`;
        const out = body.querySelector('#lab-out'), prog = body.querySelector('#lab-progress'), btn = body.querySelector('#lab-run');
        btn.addEventListener('click', async () => {
            busy = true; btn.disabled = true; out.innerHTML = '';
            try {
                await store.cardDB.ensureEnglish();
                const mine = toEngineDeck(deck.cards, store.cardDB);
                if (mine.length < 40) throw new Error('deck illisible');
                const fid = deckFidelity(mine);
                const opps = metaOpponents(Number(body.querySelector('#lab-count').value));
                const rows = await matchupMatrix(mine, opps, {
                    games: Number(body.querySelector('#lab-games').value),
                    onProgress: r => { if (!destroyed) prog.textContent = `Simulation… ${Math.round(r * 100)} %`; }
                });
                if (destroyed) return;
                prog.textContent = '';
                const sorted = rows.slice().sort((a, b) => a.p - b.p);
                const total = overall(rows);
                out.innerHTML = `<p><strong>Global : ${pct(total.p)}</strong> <span class="hint">(${pct(total.lo)} – ${pct(total.hi)}, ${total.games} parties)</span>
                    ${fid.ratio < 1 ? `<span class="muted"> · ${Math.round(fid.ratio * 100)} % des cartes du deck sont entièrement modélisées</span>` : ''}</p>
                    <table class="data-table"><thead><tr><th scope="col">Adversaire</th><th scope="col">Victoires</th><th scope="col"></th></tr></thead><tbody>${
                        sorted.map(r => `<tr><td>${esc(r.name)}</td><td>${pct(r.p)} <span class="hint">(${pct(r.lo)} – ${pct(r.hi)})</span></td><td>${bar(r.p, r.lo, r.hi)}</td></tr>`).join('')}</tbody></table>
                    <p class="hint"><strong>Pire matchup :</strong> ${esc(sorted[0].name)} (${pct(sorted[0].p)}) · <strong>Meilleur :</strong> ${esc(sorted[sorted.length - 1].name)} (${pct(sorted[sorted.length - 1].p)})</p>`;
            } catch (e) { console.error(e); out.innerHTML = '<p class="notice notice--error">Erreur pendant la simulation.</p>'; }
            busy = false; btn.disabled = false;
        });
    }

    // ---------- Optimiser contre la méta ----------
    function renderOptimize(deck) {
        const db = store.cardDB;
        body.innerHTML = `<h2 class="panel-title">Optimiser contre la méta</h2>
            <p class="lead">Essaie des échanges de 1 ou 2 exemplaires avec des cartes jouées dans les decks méta réels, les trie vite, puis vérifie les meilleurs sur des parties neuves contre les 10 premiers decks. Comptez quelques minutes, plus sur téléphone.</p>
            <div class="toolbar"><button id="op-run" type="button" ${BTN}>Chercher des améliorations</button><span id="lab-progress" class="toolbar-status" role="status"></span></div>
            <div id="lab-out" aria-live="polite"></div>
            <p class="fineprint">Le moteur joue comme un bot, pas comme un bon joueur, et ses taux de victoire n’ont pas été comparés à de vrais résultats : testez tout changement en partie réelle avant un tournoi.</p>`;
        const out = body.querySelector('#lab-out'), prog = body.querySelector('#lab-progress'), btn = body.querySelector('#op-run');
        btn.addEventListener('click', async () => {
            busy = true; btn.disabled = true; out.innerHTML = '';
            try {
                await db.ensureEnglish();
                const toEn = n => db.translateFullName(n, db.language, 'en');
                const toLocal = n => db.translateFullName(n, 'en', db.language);
                const entries = deck.cards.map(c => ({ fullName: toEn(c.fullName), quantity: c.quantity }));
                const getCard = n => db.englishCard(db.getCardById(toLocal(n)));
                const build = list => toEngineDeck(list.map(e => ({ fullName: toLocal(e.fullName), quantity: e.quantity })), db);
                const swaps = swapCandidates(entries, metaStore.decks, getCard);
                if (!swaps.length) { out.innerHTML = '<p class="notice">Aucun échange à essayer : ce deck contient déjà les cartes de la méta pour ses encres.</p>'; }
                else {
                    const r = await optimizeAgainstMeta(entries, swaps, metaOpponents(10).map(o => o.deck), build, {
                        onProgress: x => { if (!destroyed) prog.textContent = `Recherche… ${Math.round(x * 100)} %`; }
                    });
                    if (destroyed) return;
                    const pts = x => `${x >= 0 ? '+' : ''}${(x * 100).toFixed(1)}`;
                    out.innerHTML = `<p>Deck actuel : <strong>${pct(r.winrate)}</strong> <span class="hint">(${r.tested} échanges essayés, ${r.games} parties de vérification par version)</span></p>` +
                        (r.results.length ? `<table class="data-table"><thead><tr><th scope="col">Échange</th><th scope="col">Gain</th><th scope="col"></th></tr></thead><tbody>${r.results.map((x, i) => `<tr>
                            <td>−${x.count} ${esc(toLocal(x.out))}<br><span class="accent">+${x.count} ${esc(toLocal(x.in))}</span></td>
                            <td>${pts(x.gain)} pts <span class="hint">(± ${(x.margin * 100).toFixed(1)})</span><br><span class="${x.proven ? 'good' : 'muted'}">${x.proven ? 'gain confirmé' : 'non prouvé'}</span></td>
                            <td><button type="button" class="btn btn--sm" data-apply="${i}">Appliquer</button></td></tr>`).join('')}</tbody></table>` : '<p class="notice">Aucun échange n’a fait mieux que votre deck au premier tri.</p>');
                    out.querySelectorAll('[data-apply]').forEach(b => b.addEventListener('click', () => {
                        const d = new Deck();
                        r.results[Number(b.dataset.apply)].entries.forEach(e => d.addCard(toLocal(e.fullName), e.quantity, copyLimit(db.getCardById(toLocal(e.fullName)))));
                        busy = false;
                        store.setDeck(d);
                        showToast('Échange appliqué');
                    }));
                }
                prog.textContent = '';
            } catch (e) { console.error(e); out.innerHTML = '<p class="notice notice--error">Erreur pendant la recherche.</p>'; }
            busy = false; btn.disabled = false;
        });
    }

    // ---------- Test A/B ----------
    function renderAB(deck) {
        const db = store.cardDB;
        const names = deck.cards.map(c => c.fullName).sort((a, b) => a.localeCompare(b));
        body.innerHTML = `<h2 class="panel-title">Test A/B d’une carte</h2>
            <p class="lead">Remplacez un exemplaire par une autre carte et mesurez le gain ou la perte de taux de victoire contre les decks méta, avec les mêmes graines pour les deux versions.</p>
            <div class="toolbar">
                <label class="field">Retirer
                    <select id="ab-out">${names.map(n => `<option value="${esc(n)}">${esc(n)}</option>`).join('')}</select></label>
                <label class="field field--wide">Ajouter
                    <input id="ab-in" list="ab-list" placeholder="Nom de la carte" autocomplete="off"></label>
                <datalist id="ab-list"></datalist>
            </div>
            <div class="toolbar">${controlsHtml()}<button id="ab-run" type="button" ${BTN}>Comparer</button><span id="lab-progress" class="toolbar-status" role="status"></span></div>
            <div id="lab-out" aria-live="polite"></div>${disclaimer}`;
        const input = body.querySelector('#ab-in'), list = body.querySelector('#ab-list');
        input.addEventListener('input', () => {
            const q = input.value.trim().toLowerCase();
            if (q.length < 2) { list.innerHTML = ''; return; }
            const found = db.searchCards(q).slice(0, 20).map(c => c.fullName);
            list.innerHTML = found.map(n => `<option value="${esc(n)}"></option>`).join('');
        });
        const out = body.querySelector('#lab-out'), prog = body.querySelector('#lab-progress'), btn = body.querySelector('#ab-run');
        btn.addEventListener('click', async () => {
            const outName = body.querySelector('#ab-out').value, inName = input.value.trim();
            const inCard = db.getCardById(inName);
            if (!inCard) { out.innerHTML = '<p class="notice">Choisissez une carte existante à ajouter.</p>'; return; }
            const entries = swapCard(deck.cards, outName, inName);
            if (!entries) { out.innerHTML = '<p class="notice">Carte à retirer introuvable.</p>'; return; }
            if ((entries.find(e => e.fullName === inName)?.quantity || 0) > copyLimit(inCard)) { out.innerHTML = `<p class="notice">Maximum ${copyLimit(inCard)} exemplaires de cette carte.</p>`; return; }
            busy = true; btn.disabled = true; out.innerHTML = '';
            try {
                await db.ensureEnglish();
                const a = toEngineDeck(deck.cards, db), b = toEngineDeck(entries, db);
                const opps = metaOpponents(Number(body.querySelector('#lab-count').value));
                const r = await compareVersions(b, a, opps, {
                    games: Number(body.querySelector('#lab-games').value),
                    onProgress: x => { if (!destroyed) prog.textContent = `Simulation… ${Math.round(x * 100)} %`; }
                });
                if (destroyed) return;
                prog.textContent = '';
                const d = r.diff * 100;
                const verdict = !r.significant ? 'Écart non significatif : relancez avec plus de parties.' : d > 0 ? `✅ ${esc(inName)} améliore le deck.` : `❌ ${esc(inName)} dégrade le deck.`;
                out.innerHTML = `<p>Deck actuel : <strong>${pct(r.b.p)}</strong> · Avec le changement : <strong>${pct(r.a.p)}</strong></p>
                    <p class="result"><strong class="result-main">${d >= 0 ? '+' : ''}${d.toFixed(1)} points</strong>
                    <span class="hint">(${(r.lo * 100).toFixed(1)} à ${(r.hi * 100).toFixed(1)}, ${r.a.games} parties par version)</span></p><p>${verdict}</p>`;
            } catch (e) { console.error(e); out.innerHTML = '<p class="notice notice--error">Erreur pendant la simulation.</p>'; }
            busy = false; btn.disabled = false;
        });
    }

    // ---------- Synergies ----------
    async function renderSynergies(deck) {
        const db = store.cardDB;
        body.innerHTML = '<p class="notice">Analyse…</p>';
        await db.ensureEnglish();
        if (destroyed || current !== 'synergies') return;
        const entries = deck.cards.map(({ fullName, quantity }) => ({ card: db.englishCard(db.getCardById(fullName)), quantity })).filter(e => e.card);
        const r = analyzeSynergies(entries);
        const nm = n => esc(db.translateFullName(n, 'en', db.language));
        const ul = (arr, f, empty) => arr.length ? `<ul class="bullet-list">${arr.map(f).join('')}</ul>` : `<p class="muted">${empty}</p>`;
        const h = s => `<h3 class="panel-sub">${s}</h3>`;
        body.innerHTML = `<h2 class="panel-title">Synergies du deck</h2>
            <p class="lead">Détection sur le texte des cartes : classifications partagées, chaînes de Shift, chansons et chanteurs, objets, lieux et personnages nommés. Ce sont des pistes, pas des verdicts.</p>
            ${h('Classifications fortes')}${ul(r.groups, g => `<li><strong>${esc(g.trait)}</strong> : ${g.count} cartes</li>`, 'Aucune classification partagée par 6 cartes ou plus.')}
            ${h('Chaînes de Shift')}${ul(r.chains, c => `<li>${c.ok ? '✅' : '⚠️'} ${nm(c.name)} : ${c.bases} carte(s) de base disponible(s)${c.ok ? '' : ' (trop peu pour la poser régulièrement)'}</li>`, 'Aucune carte avec Shift.')}
            ${h('Cartes qui récompensent une classification')}${ul(r.payoffs, p => `<li>${nm(p.card)} → ${esc(p.need)} (${p.supply} partenaire${p.supply > 1 ? 's' : ''})</li>`, 'Aucune.')}
            ${r.songs ? `${h('Chansons et chanteurs')}<p>${r.songs.songs} chanson(s) · ${r.songs.singers} carte(s) avec Singer</p>` : ''}
            ${h('⚠️ Cartes ou groupes orphelins')}${ul(r.orphans, o => `<li><strong>${nm(o.card)}</strong> : ${esc(o.reason)}</li>`, 'Aucun problème détecté.')}`;
    }

    // ---------- Ma collection ----------
    function renderCollection(deck) {
        const db = store.cardDB;
        const toEn = cards => cards.map(c => ({ fullName: db.translateFullName(c.fullName, db.language, 'en'), quantity: c.quantity }));
        const draw = (msg = '') => {
            const owned = loadCollection();
            const kinds = Object.keys(owned).length, copies = Object.values(owned).reduce((s, n) => s + n, 0);
            const mine = missingFor(toEn(deck.cards), owned);
            const ranked = rankDecks(metaStore.decks, owned).slice(0, 12);
            const nm = n => esc(db.translateFullName(n, 'en', db.language));
            const miss = m => m.missing.length ? `<details class="details"><summary class="hint">voir les ${m.missingTotal} cartes manquantes</summary><ul class="bullet-list">${m.missing.map(x => `<li>${x.quantity} × ${nm(x.fullName)}</li>`).join('')}</ul></details>` : '';
            body.innerHTML = `<h2 class="panel-title">Ma collection</h2>
                <p class="lead">Collez votre collection (une carte par ligne : « 4 Nom de la carte », comme l’export de duels.ink) ou ajoutez le deck en cours. Le site dit ensuite combien de cartes il vous manque pour chaque deck méta. Elle reste dans ce navigateur.</p>
                <div class="toolbar"><label class="field field--wide">Liste de cartes<textarea id="col-text" rows="5" placeholder="4 Elsa - Snow Queen&#10;3 Mickey Mouse - Brave Little Tailor"></textarea></label></div>
                <div class="toolbar">
                    <button id="col-add" type="button" ${BTN}>Ajouter</button>
                    <button id="col-replace" type="button" ${BTN2}>Remplacer ma collection</button>
                    <button id="col-deck" type="button" ${BTN2}>Ajouter le deck en cours</button>
                    <button id="col-clear" type="button" ${BTN2}>Vider</button></div>
                <p class="hint">${msg || `Collection : ${kinds} cartes différentes, ${copies} exemplaires.`}</p>
                ${kinds ? `<h3 class="panel-sub">Deck en cours</h3><p>${mine.missingTotal === 0 ? '✅ Vous avez toutes les cartes.' : `Il vous manque <strong>${mine.missingTotal}</strong> cartes sur ${mine.total}.`}</p>${miss(mine)}
                <h3 class="panel-sub">Decks méta les plus proches de votre collection</h3>
                <table class="data-table"><tbody>${ranked.map((r, i) => `<tr><td><strong>${esc(r.deck.archetype)}</strong> <span class="hint">${r.deck.winrate != null ? r.deck.winrate + ' % de victoires' : ''}</span>${miss(r)}</td><td class="num">${r.missingTotal === 0 ? '✅ complet' : `${r.missingTotal} manquantes (${Math.round(r.ratio * 100)} %)`}</td></tr>`).join('')}</tbody></table>` : ''}`;
            const text = () => body.querySelector('#col-text').value;
            const doImport = async replace => {
                const r = await importDeckFromText(text(), db);
                saveCollection(mergeCollection(loadCollection(), toEn(r.deck.cards), { replace }));
                draw(`${r.deck.getTotalCards()} exemplaires lus${r.unknown.length ? `, ${r.unknown.length} ligne(s) non reconnue(s) : ${esc(r.unknown.slice(0, 5).join(', '))}` : ''}.`);
            };
            body.querySelector('#col-add').addEventListener('click', () => doImport(false));
            body.querySelector('#col-replace').addEventListener('click', () => doImport(true));
            body.querySelector('#col-deck').addEventListener('click', () => { saveCollection(mergeCollection(loadCollection(), toEn(deck.cards))); draw('Deck en cours ajouté.'); });
            body.querySelector('#col-clear').addEventListener('click', () => { saveCollection({}); draw('Collection vidée.'); });
        };
        draw();
    }

    // ---------- Versions du deck ----------
    function renderVersions(deck) {
        const db = store.cardDB;
        const toEn = cards => cards.map(c => ({ fullName: db.translateFullName(c.fullName, db.language, 'en'), quantity: c.quantity }));
        const toLocal = cards => cards.map(c => ({ fullName: db.translateFullName(c.fullName, 'en', db.language), quantity: c.quantity }));
        const draw = () => {
            const versions = listVersions();
            body.innerHTML = `<h2 class="panel-title">Versions du deck</h2>
                <p class="lead">Enregistrez des versions nommées de votre deck, chargez-les, et comparez deux versions : différences de cartes et test de taux de victoire contre les decks méta. Les versions restent dans ce navigateur (30 maximum).</p>
                <div class="toolbar">
                    <label class="field field--wide">Nom de la version<input id="ver-name" placeholder="Ex. : Version tournoi"></label><button id="ver-save" type="button" ${BTN}>Enregistrer le deck actuel</button></div>
                <div class="toolbar"><label class="field field--wide">Lien de partage<input id="ver-link" readonly value="${esc(shareUrl(location.href, deck.cards.map(c => ({ print: db.getCardById(c.fullName)?.id, quantity: c.quantity }))))}"></label><button id="ver-copy" type="button" ${BTN2}>Copier le lien de partage</button></div>
                ${versions.length ? `<table class="data-table"><tbody>${versions.map(v => `<tr><td><input type="checkbox" aria-label="Comparer cette version" data-ver-pick="${esc(v.id)}"></td><td><strong>${esc(v.name)}</strong> <span class="hint">${new Date(v.date).toLocaleDateString('fr-FR')} · ${v.cards.reduce((s, c) => s + c.quantity, 0)} cartes</span></td><td class="num"><button type="button" data-ver-load="${esc(v.id)}" class="btn btn--sm">Charger</button> <button type="button" data-ver-del="${esc(v.id)}" class="btn btn--sm">Supprimer</button></td></tr>`).join('')}</tbody></table>
                    <div class="toolbar">${controlsHtml()}<button id="ver-cmp" type="button" ${BTN}>Comparer les 2 cochées</button><span id="lab-progress" class="toolbar-status" role="status"></span></div>` : '<p class="notice">Aucune version enregistrée.</p>'}
                <div id="lab-out" aria-live="polite"></div>`;
            body.querySelector('#ver-copy').addEventListener('click', async () => {
                const inp = body.querySelector('#ver-link');
                try { await navigator.clipboard.writeText(inp.value); } catch (_) { inp.select(); document.execCommand?.('copy'); }
                showToast('Lien copié');
            });
            body.querySelector('#ver-save').addEventListener('click', () => {
                saveVersion(body.querySelector('#ver-name').value, toEn(deck.cards));
                draw();
            });
            body.querySelectorAll('[data-ver-load]').forEach(b => b.addEventListener('click', () => {
                const v = listVersions().find(x => x.id === b.dataset.verLoad); if (!v) return;
                const d = new Deck(); toLocal(v.cards).forEach(c => d.addCard(c.fullName, c.quantity, copyLimit(db.getCardById(c.fullName))));
                store.setDeck(d);
            }));
            body.querySelectorAll('[data-ver-del]').forEach(b => b.addEventListener('click', () => { deleteVersion(b.dataset.verDel); draw(); }));
            const cmp = body.querySelector('#ver-cmp');
            if (!cmp) return;
            cmp.addEventListener('click', async () => {
                const picks = [...body.querySelectorAll('[data-ver-pick]:checked')].map(c => versions.find(v => v.id === c.dataset.verPick));
                const out = body.querySelector('#lab-out'), prog = body.querySelector('#lab-progress');
                if (picks.length !== 2) { out.innerHTML = '<p class="notice">Cochez exactement deux versions.</p>'; return; }
                const [va, vb] = picks;   // la plus récente est listée en premier
                const diff = diffCards(vb.cards, va.cards);
                const li = (arr, f) => arr.length ? `<ul class="bullet-list">${arr.map(f).join('')}</ul>` : '<p class="muted">—</p>';
                const nm = n => esc(db.translateFullName(n, 'en', db.language));
                out.innerHTML = `<p><strong>${esc(vb.name)}</strong> → <strong>${esc(va.name)}</strong></p>
                    <div class="columns">
                        <div><h3 class="panel-sub">Ajouts</h3>${li(diff.added, c => `<li>+${c.quantity} ${nm(c.fullName)}</li>`)}</div>
                        <div><h3 class="panel-sub">Retraits</h3>${li(diff.removed, c => `<li>−${c.quantity} ${nm(c.fullName)}</li>`)}</div>
                        <div><h3 class="panel-sub">Quantités</h3>${li(diff.changed, c => `<li>${nm(c.fullName)} : ${c.from} → ${c.to}</li>`)}</div></div>
                    <div id="ver-res" class="muted" role="status">Simulation…</div>`;
                busy = true; cmp.disabled = true;
                try {
                    await db.ensureEnglish();
                    const build = cards => toEngineDeck(toLocal(cards), db);
                    const r = await compareVersions(build(va.cards), build(vb.cards), metaOpponents(Number(body.querySelector('#lab-count').value)), {
                        games: Number(body.querySelector('#lab-games').value),
                        onProgress: x => { if (!destroyed) prog.textContent = `Simulation… ${Math.round(x * 100)} %`; }
                    });
                    if (destroyed) return;
                    prog.textContent = '';
                    const d = r.diff * 100;
                    body.querySelector('#ver-res').innerHTML = `<p>« ${esc(vb.name)} » : <strong>${pct(r.b.p)}</strong> · « ${esc(va.name)} » : <strong>${pct(r.a.p)}</strong> — écart <strong class="accent">${d >= 0 ? '+' : ''}${d.toFixed(1)} pts</strong> (${(r.lo * 100).toFixed(1)} à ${(r.hi * 100).toFixed(1)}) ${r.significant ? '' : '· non significatif, relancez avec plus de parties'}</p>`;
                } catch (e) { console.error(e); body.querySelector('#ver-res').textContent = 'Erreur pendant la simulation.'; }
                busy = false; cmp.disabled = false;
            });
        };
        draw();
    }

    // ---------- Rejouer une partie ----------
    function renderReplay(deck) {
        const sorted = metaStore.decks.slice();
        body.innerHTML = `<h2 class="panel-title">Rejouer une partie simulée</h2>
            <p class="lead">Une partie complète, tour par tour, entre votre deck (joueur 1) et un deck méta (joueur 2). Utile pour voir pourquoi un matchup se perd : mains lentes, manque d’encre, défis perdus…</p>
            <div class="toolbar">
                <label class="field">Adversaire <select id="rp-opp">${sorted.map((d, i) => `<option value="${i}">${esc(d.archetype)}</option>`).join('')}</select></label>
                <label class="field">Je joue <select id="rp-first"><option value="0">en premier</option><option value="1">en second</option></select></label>
                <button id="rp-run" type="button" ${BTN}>Jouer une partie</button></div>
            <div id="lab-out" aria-live="polite"></div>`;
        const out = body.querySelector('#lab-out'), btn = body.querySelector('#rp-run');
        btn.addEventListener('click', async () => {
            busy = true; btn.disabled = true; out.innerHTML = '<p class="notice">Partie en cours…</p>';
            await new Promise(r => setTimeout(r, 30));
            try {
                const db = store.cardDB; await db.ensureEnglish();
                const meta = sorted[Number(body.querySelector('#rp-opp').value)];
                const mine = toEngineDeck(deck.cards, db);
                const theirs = toEngineDeck(meta.entries.map(e => ({ fullName: db.translateFullName(e.fullName, 'en', db.language), quantity: e.quantity })), db);
                const { result, log } = replayMatch(mine, theirs, { seed: Math.floor(Math.random() * 1e6), budget: 1200, first: Number(body.querySelector('#rp-first').value) });
                const byTurn = new Map();
                log.forEach(e => { const k = `${e.turn}|${e.who}`; (byTurn.get(k) || byTurn.set(k, []).get(k)).push(e); });
                const who = w => w === 0 ? 'Vous' : esc(meta.archetype);
                const verdict = result.winner === 0 ? '🏆 Vous gagnez' : result.winner === 1 ? '💀 Vous perdez' : 'Match nul';
                const moments = keyMoments(log).slice(0, 8);
                out.innerHTML = `<p class="result-verdict"><strong>${verdict}</strong> ${result.lore[0]} – ${result.lore[1]} de lore en ${result.turns} tours (${esc(result.reason)})</p>
                    ${moments.length ? `<p class="hint">Moments clés : ${moments.map(m => `tour ${m.entry.turn} ${esc(m.text)}`).join(' · ')}</p>` : ''}
                    ${[...byTurn.values()].map(es => { const last = es[es.length - 1]; return `<details class="details"><summary><strong>Tour ${es[0].turn}</strong> — ${who(es[0].who)} <span class="hint">(lore ${last.lore[0]} – ${last.lore[1]})</span></summary><ul class="bullet-list">${es.map(e => `<li>${esc(e.text)}${e.snap ? ` <span class="hint">· ${e.snap[e.who].board.length} cartes en jeu, ${e.snap[e.who].ink} encre</span>` : ''}</li>`).join('')}</ul></details>`; }).join('')}`;
            } catch (e) { console.error(e); out.innerHTML = '<p class="notice notice--error">Erreur pendant la partie.</p>'; }
            busy = false; btn.disabled = false;
        });
    }

    // ---------- Contribution des cartes ----------
    function renderContrib(deck) {
        body.innerHTML = `<h2 class="panel-title">Contribution de chaque carte</h2>
            <p class="lead">Pour chaque carte, on retire un exemplaire et on mesure la perte (ou le gain) de taux de victoire contre les decks méta. Les cartes en bas du classement sont des candidates à remplacer. L’analyse joue beaucoup de parties : comptez quelques minutes.</p>
            <div class="toolbar">${controlsHtml()}<button id="ct-run" type="button" ${BTN}>Analyser</button><span id="lab-progress" class="toolbar-status" role="status"></span></div>
            <div id="lab-out" aria-live="polite"></div>${disclaimer}`;
        const out = body.querySelector('#lab-out'), prog = body.querySelector('#lab-progress'), btn = body.querySelector('#ct-run');
        body.querySelector('#lab-games').value = '20'; body.querySelector('#lab-count').value = '5';
        btn.addEventListener('click', async () => {
            busy = true; btn.disabled = true; out.innerHTML = '';
            try {
                await store.cardDB.ensureEnglish();
                const opps = metaOpponents(Number(body.querySelector('#lab-count').value));
                const r = await cardContributions(deck.cards, es => toEngineDeck(es, store.cardDB), opps, {
                    games: Number(body.querySelector('#lab-games').value),
                    onProgress: x => { if (!destroyed) prog.textContent = `Analyse… ${Math.round(x * 100)} %`; }
                });
                if (destroyed) return;
                prog.textContent = '';
                out.innerHTML = `<p>Deck complet : <strong>${pct(r.base.p)}</strong> <span class="muted">(${r.base.games} parties)</span></p>
                    <table class="data-table"><thead><tr><th scope="col">Carte</th><th scope="col">Apport</th><th scope="col"></th></tr></thead><tbody>${r.cards.map(c => {
                        const d = c.delta * 100;
                        return `<tr><td>${esc(c.fullName)} <span class="muted">×${c.quantity}</span></td><td class="${c.significant ? (d > 0 ? 'good' : 'bad') : 'muted'}">${d >= 0 ? '+' : ''}${d.toFixed(1)} pts${c.significant ? '' : ' (non significatif)'}</td><td></td></tr>`;
                    }).join('')}</tbody></table>`;
            } catch (e) { console.error(e); out.innerHTML = '<p class="notice notice--error">Erreur pendant la simulation.</p>'; }
            busy = false; btn.disabled = false;
        });
    }

    // ---------- Main de départ ----------
    function renderHands(deck) {
        const db = store.cardDB;
        const cards = deck.cards.flatMap(({ fullName, quantity }) => {
            const c = db.getCardById(fullName);
            return c ? Array(quantity).fill({ fullName, cost: c.cost, inkwell: !!c.inkwell }) : [];
        });
        const first = simulateHands(cards, { trials: 5000, useMulligan: true });
        const table = drawTable(deck.cards.slice().sort((a, b) => b.quantity - a.quantity || a.fullName.localeCompare(b.fullName)), { maxTurn: 6, onPlay: true });
        const tableD = drawTable(deck.cards, { maxTurn: 6, onPlay: false });
        const cell = p => `<td class="num ${p >= 0.9 ? 'good' : p < 0.5 ? 'muted' : ''}">${Math.round(p * 100)} %</td>`;
        const head = Array.from({ length: 6 }, (_, i) => `<th scope="col" class="num">T${i + 1}</th>`).join('');
        body.innerHTML = `<h2 class="panel-title">Main de départ</h2>
            <p class="lead">5 000 mains simulées. Une main est « bonne » avec au moins 2 cartes encrables et 2 cartes de coût ≤ 3. Mulligan simulé : on remet les cartes de coût ≥ 5 et les encrables au-delà de 3.</p>
            <p><strong>Bonne main d’emblée : ${pct(first.goodBefore)}</strong> · après mulligan : <strong>${pct(first.good)}</strong> (mulligan dans ${pct(first.mulliganRate)} des cas)</p>
            <p class="hint">En moyenne, main finale : ${first.avgInkable.toFixed(1)} cartes encrables et ${first.avgCheap.toFixed(1)} cartes de coût ≤ 3.</p>
            <div class="toolbar"><button id="hand-draw" type="button" ${BTN}>Tirer une main</button></div>
            <div id="hand-out"></div>
            <h3 class="panel-sub">Probabilité d’avoir vu chaque carte</h3>
            <p class="lead">Au moins un exemplaire parmi les cartes vues au tour N, en jouant en premier (pas de pioche au tour 1). <label><input type="checkbox" id="hand-draw-first"> en jouant en second</label></p>
            <table id="hand-table" class="data-table"></table>`;
        const tbl = body.querySelector('#hand-table');
        const fill = rows => { tbl.innerHTML = `<thead><tr><th scope="col">Carte (exemplaires)</th>${head}</tr></thead><tbody>${rows.map(r => `<tr><th scope="row">${esc(r.fullName)} <span class="muted">×${r.quantity}</span></th>${r.byTurn.map(cell).join('')}</tr>`).join('')}</tbody>`; };
        fill(table);
        body.querySelector('#hand-draw-first').addEventListener('change', e => fill(e.target.checked ? tableD : table));
        body.querySelector('#hand-draw').addEventListener('click', () => {
            const shuffled = cards.slice().sort(() => Math.random() - 0.5), hand = shuffled.slice(0, 7);
            body.querySelector('#hand-out').innerHTML = `<p>${isGoodHand(hand) ? '✅ Bonne main' : '⚠️ Main à mulligan'}</p><ul class="plain-list">${hand.sort((a, b) => a.cost - b.cost).map(c => `<li>${c.cost} ⬡ — ${esc(c.fullName)}${c.inkwell ? ' <span class="muted">(encrable)</span>' : ''}</li>`).join('')}</ul>`;
        });
    }

    const onChange = () => { if (!busy && !destroyed) show(); };
    store.on('deck-changed', onChange);
    store.on('data-loaded', onChange);
    metaStore.onReady(onChange);
    drawTabs(); show();
    root.destroy = () => { destroyed = true; store.off('deck-changed', onChange); store.off('data-loaded', onChange); };
    return root;
}
