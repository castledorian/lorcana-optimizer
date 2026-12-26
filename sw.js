// Service worker de Lorcana Optimizer : installation sur téléphone et mode hors ligne.
// VERSION doit être identique au ?v= de index.html (vérifié par tests/pwa.test.js).
const VERSION = '2026122502';
const SHELL_CACHE = `shell-${VERSION}`;
const DATA_CACHE = 'data-v1';
const ASSET_CACHE = 'assets-v1';
const MAX_ASSETS = 400;

const SHELL = [
    './',
    'index.html',
    'manifest.webmanifest',
    'css/main.css',
    'icons/icon-192.png',
    'icons/icon-512.png',
    'icons/apple-touch-icon.png',
    'js/analyzers/card-performance-evaluator.js',
    'js/analyzers/run.js',
    'js/analyzers/tasks.js',
    'js/analyzers/worker.js',
    'js/core/card-fields.js',
    'js/core/deck-rules.js',
    'js/core/pool-filter.js',
    'js/analyzers/deck-analyzer.js',
    'js/components/card-grid.js',
    'js/components/card-pool.js',
    'js/components/deck-panel.js',
    'js/components/filters-bar.js',
    'js/components/language-selector.js',
    'js/components/modal.js',
    'js/components/pagination.js',
    'js/components/search-bar.js',
    'js/core/card-database.js',
    'js/core/card.js',
    'js/core/deck-io.js',
    'js/core/deck-storage.js',
    'js/core/deck.js',
    'js/core/meta-decks.js',
    'js/core/meta-store.js',
    'js/core/playability.js',
    'js/core/probability.js',
    'js/core/rarity.js',
    'js/engine/ai.js',
    'js/engine/cards.js',
    'js/engine/match.js',
    'js/engine/rules.js',
    'js/engine/simulate.js',
    'js/engine/worker.js',
    'js/i18n.js',
    'js/lab/collection.js',
    'js/lab/hands.js',
    'js/lab/optimize.js',
    'js/lab/replay.js',
    'js/lab/share.js',
    'js/lab/stats.js',
    'js/lab/synergies.js',
    'js/lab/versions.js',
    'js/main.js',
    'js/optimizer/copy-optimizer.js',
    'js/optimizer/meta-deck.js',
    'js/optimizer/replacement-suggester.js',
    'js/router.js',
    'js/simulation/game-simulator.js',
    'js/store.js',
    'js/ui/card-image.js',
    'js/ui/pwa.js',
    'js/ui/shell.js',
    'js/ui/tilt.js',
    'js/ui/toast.js',
    'js/views/card-browser.js',
    'js/views/deck-analyzer.js',
    'js/views/lab.js',
    'js/views/deck-builder.js'
];

self.addEventListener('install', event => {
    event.waitUntil(
        caches.open(SHELL_CACHE).then(cache => cache.addAll(SHELL.map(u => new Request(u, { cache: 'reload' }))))
    );
    // Pas de skipWaiting automatique : la page propose « Mettre à jour » à l'utilisateur.
});

self.addEventListener('activate', event => {
    event.waitUntil((async () => {
        const keys = await caches.keys();
        await Promise.all(keys.filter(k => k.startsWith('shell-') && k !== SHELL_CACHE).map(k => caches.delete(k)));
        await self.clients.claim();
    })());
});

self.addEventListener('message', event => {
    const msg = event.data || {};
    if (msg.type === 'SKIP_WAITING') self.skipWaiting();
    if (msg.type === 'CACHE_URLS' && Array.isArray(msg.urls)) {
        event.waitUntil(caches.open(DATA_CACHE).then(async cache => {
            for (const url of msg.urls) {
                if (!(await cache.match(url, { ignoreSearch: true }))) {
                    try { await cache.add(url); } catch (_) { /* hors ligne : on réessaiera */ }
                }
            }
        }));
    }
});

async function trim(cacheName, max) {
    const cache = await caches.open(cacheName);
    const keys = await cache.keys();
    for (let i = 0; i < keys.length - max; i++) await cache.delete(keys[i]);
}

// Code et pages : réseau d'abord (toujours à jour en ligne), cache si hors ligne.
async function networkFirst(request) {
    const cache = await caches.open(SHELL_CACHE);
    try {
        const response = await fetch(request);
        if (response.ok) cache.put(request, response.clone());
        return response;
    } catch (err) {
        const cached = await cache.match(request, { ignoreSearch: true })
            || (request.mode === 'navigate' ? await cache.match('index.html') : null);
        if (cached) return cached;
        throw err;
    }
}

// Données (cartes, méta) : cache immédiat puis rafraîchissement en arrière-plan.
async function staleWhileRevalidate(request, event) {
    const cache = await caches.open(DATA_CACHE);
    const cached = await cache.match(request, { ignoreSearch: true });
    const network = fetch(request).then(response => {
        if (response.ok) cache.put(request, response.clone());
        return response;
    }).catch(() => cached);
    if (cached) {
        event.waitUntil(network);
        return cached;
    }
    return network;
}

// Images de cartes et polices : cache d'abord.
async function cacheFirst(request, event) {
    const cache = await caches.open(ASSET_CACHE);
    const cached = await cache.match(request);
    if (cached) return cached;
    const response = await fetch(request);
    if (response.ok || response.type === 'opaque') {
        cache.put(request, response.clone());
        event.waitUntil(trim(ASSET_CACHE, MAX_ASSETS));
    }
    return response;
}

self.addEventListener('fetch', event => {
    const { request } = event;
    if (request.method !== 'GET') return;
    const url = new URL(request.url);

    if (url.origin === self.location.origin) {
        if (/\/(data|meta)\/[^/]+\.json$/.test(url.pathname)) {
            event.respondWith(staleWhileRevalidate(request, event));
        } else if (/\.png$|\.webp$|\.jpg$/.test(url.pathname)) {
            event.respondWith(cacheFirst(request, event));
        } else {
            event.respondWith(networkFirst(request));
        }
        return;
    }

    if (request.destination === 'image' || request.destination === 'font' || url.hostname.includes('fonts.')) {
        event.respondWith(cacheFirst(request, event));
    }
});
