// js/ui/toast.js
// Petit message temporaire en bas de l'écran (remplace les alert() bloquants).
let current = null;

export function showToast(message, { duration = 2200 } = {}) {
    if (current) current.remove();
    const el = document.createElement('div');
    el.className = 'update-toast app-toast';
    el.setAttribute('role', 'status');
    el.textContent = message;
    document.body.appendChild(el);
    current = el;
    setTimeout(() => { if (current === el) { el.remove(); current = null; } }, duration);
}
