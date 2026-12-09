// js/ui/pwa.js
// Enregistre le service worker et affiche un petit avis quand une nouvelle version est prête.
import { store } from '../store.js';
import { showToast } from './toast.js';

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

// ---- Bouton « Installer l'app » ----------------------------------------
const isStandalone = () =>
    window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isMobile = () => isIOS() || /android|mobile/i.test(navigator.userAgent);

export function initInstallButton() {
    if (isStandalone()) return;
    const host = document.querySelector('.page-head');
    if (!host) return;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'install-btn';
    btn.hidden = true;
    btn.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12M7 10l5 5 5-5M5 20h14"/></svg><span>Installer l'app</span>`;
    host.appendChild(btn);

    let deferred = null;
    window.addEventListener('beforeinstallprompt', event => {
        event.preventDefault();
        deferred = event;
        btn.hidden = false;
    });
    window.addEventListener('appinstalled', () => {
        deferred = null;
        btn.hidden = true;
        showToast('Application installée.');
    });
    // Sans événement d'installation (iOS Safari, Firefox...) : sur mobile on affiche quand même
    // le bouton, qui explique la démarche manuelle.
    if (isMobile()) btn.hidden = false;

    btn.addEventListener('click', async () => {
        if (deferred) {
            const prompt = deferred;
            deferred = null;
            prompt.prompt();
            const choice = await prompt.userChoice.catch(() => null);
            if (choice && choice.outcome === 'accepted') btn.hidden = true;
            else if (!isMobile()) btn.hidden = true;
            return;
        }
        showInstallHelp();
    });
}

function showInstallHelp() {
    if (document.querySelector('.install-help')) return;
    const box = document.createElement('div');
    box.className = 'install-help';
    box.setAttribute('role', 'dialog');
    const steps = isIOS()
        ? `<li>Touchez le bouton <strong>Partager</strong> (carré avec une flèche) dans Safari.</li>
           <li>Choisissez <strong>Sur l'écran d'accueil</strong>.</li>
           <li>Validez avec <strong>Ajouter</strong>.</li>`
        : `<li>Ouvrez le menu du navigateur (<strong>⋮</strong>).</li>
           <li>Choisissez <strong>Installer l'application</strong> ou <strong>Ajouter à l'écran d'accueil</strong>.</li>`;
    box.innerHTML = `
        <div class="install-help-card">
            <h2>Installer l'app sur votre téléphone</h2>
            <ol>${steps}</ol>
            <button type="button" class="install-help-close">Compris</button>
        </div>`;
    const close = () => box.remove();
    box.addEventListener('click', e => { if (e.target === box) close(); });
    box.querySelector('.install-help-close').addEventListener('click', close);
    document.body.appendChild(box);
}
