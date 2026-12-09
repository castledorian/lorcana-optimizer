// js/ui/tilt.js
// Effet 3D léger sur les cartes : la carte s'incline vers le pointeur avec un reflet lumineux.
// Fonctionne par délégation d'événements : aucun composant n'a besoin d'être modifié.

const TARGETS = '.card-frame, .card-pool-item, .modal-image-wrap';
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

function maxAngle(el) {
    return el.classList.contains('modal-image-wrap') ? 16 : 11;
}

function apply(el, clientX, clientY) {
    const r = el.getBoundingClientRect();
    const px = Math.min(1, Math.max(0, (clientX - r.left) / r.width));
    const py = Math.min(1, Math.max(0, (clientY - r.top) / r.height));
    const a = maxAngle(el);
    el.style.setProperty('--ry', `${((px - 0.5) * 2 * a).toFixed(2)}deg`);
    el.style.setProperty('--rx', `${((0.5 - py) * 2 * a).toFixed(2)}deg`);
    el.style.setProperty('--mx', `${(px * 100).toFixed(1)}%`);
    el.style.setProperty('--my', `${(py * 100).toFixed(1)}%`);
    el.classList.add('is-tilting');
}

function reset(el) {
    el.classList.remove('is-tilting');
    el.style.setProperty('--rx', '0deg');
    el.style.setProperty('--ry', '0deg');
}

let current = null;
let pending = null;   // dernière position du pointeur, appliquée à la prochaine image
let frame = 0;

function flush() {
    frame = 0;
    if (pending && pending.el === current) apply(pending.el, pending.x, pending.y);
    pending = null;
}

document.addEventListener('pointermove', (e) => {
    if (reduceMotion.matches) return;
    const el = e.target.closest ? e.target.closest(TARGETS) : null;
    if (current && current !== el) { reset(current); current = null; }
    if (!el) return;
    // Sur écran tactile, on n'incline que pendant un appui (glisser le doigt sur la carte).
    if (e.pointerType === 'touch' && e.buttons === 0) return;
    current = el;
    // Une seule mise à jour par image affichée, quelle que soit la fréquence de la souris.
    pending = { el, x: e.clientX, y: e.clientY };
    if (!frame) frame = requestAnimationFrame(flush);
}, { passive: true });

const release = () => { if (current) { reset(current); current = null; } };
document.addEventListener('pointerleave', release);
document.addEventListener('pointerup', (e) => { if (e.pointerType === 'touch') release(); });
document.addEventListener('pointercancel', release);
window.addEventListener('blur', release);
