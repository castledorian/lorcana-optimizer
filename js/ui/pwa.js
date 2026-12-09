// js/ui/pwa.js
// Enregistre le service worker et affiche un petit avis quand une nouvelle version est prête.
import { store } from '../store.js';

function showUpdateToast(worker) {
    if (document.querySelector('.update-toast')) return;
    const toast = document.createElement('div');
    toast.className = 'update-toast';
    toast.setAttribute('role', 'status');
    toast.innerHTML = `
        <span>Une nouvelle version est disponible.</span>
        <button type="button" class="update-toast-btn">Mettre à jour</button>
        <button type="button" class="update-toast-close" aria-label="Plus tard">×</button>`;
    toast.querySelector('.update-toast-btn').addEventListener('click', () => {
        toast.querySelector('.update-toast-btn').disabled = true;
        worker.postMessage({ type: 'SKIP_WAITING' });
    });
    toast.querySelector('.update-toast-close').addEventListener('click', () => toast.remove());
    document.body.appendChild(toast);
}

function cacheCurrentData(registration) {
    const worker = navigator.serviceWorker.controller || registration.active;
    if (!worker) return;
    worker.postMessage({
        type: 'CACHE_URLS',
        urls: [`data/${store.language}.json`, 'meta/archetypes.json', 'meta/card_winrates.json', 'meta/matchups.json']
    });
}

export function initPwa() {
    if (!('serviceWorker' in navigator)) return;

    // À la toute première installation, clients.claim() change aussi de contrôleur :
    // on ne recharge que si une ancienne version contrôlait déjà la page.
    const hadController = !!navigator.serviceWorker.controller;
    let reloading = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (reloading || !hadController) return;
        reloading = true;
        location.reload();
    });

    window.addEventListener('load', async () => {
        try {
            const registration = await navigator.serviceWorker.register('sw.js');

            const watch = worker => {
                worker.addEventListener('statechange', () => {
                    if (worker.state === 'installed' && navigator.serviceWorker.controller) showUpdateToast(worker);
                });
            };
            if (registration.waiting && navigator.serviceWorker.controller) showUpdateToast(registration.waiting);
            if (registration.installing) watch(registration.installing);
            registration.addEventListener('updatefound', () => watch(registration.installing));

            navigator.serviceWorker.ready.then(cacheCurrentData);
            store.on('language-changed', () => navigator.serviceWorker.ready.then(cacheCurrentData));

            // Vérifie les mises à jour quand l'appli revient au premier plan (et toutes les heures).
            document.addEventListener('visibilitychange', () => {
                if (document.visibilityState === 'visible') registration.update().catch(() => {});
            });
            setInterval(() => registration.update().catch(() => {}), 60 * 60 * 1000);
        } catch (err) {
            console.warn('Service worker non enregistré :', err);
        }
    });
}
