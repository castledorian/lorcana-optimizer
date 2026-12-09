// js/ui/card-image.js
// Images de cartes robustes : si une image ne se charge pas (lien cassé côté
// Ravensburger, langue sans image…), on essaie l'autre taille, puis la même carte
// dans les autres langues, puis on affiche une carte de remplacement avec son nom.
import cardDB from '../core/card-database.js';

function escapeAttr(str) {
    return String(str ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}

/** Liste ordonnée des URL possibles pour une carte. */
export function imageCandidates(card, size = 'thumbnail') {
    const own = size === 'full'
        ? [card?.images?.full, card?.images?.thumbnail]
        : [card?.images?.thumbnail, card?.images?.full];
    const others = cardDB.alternateImages ? cardDB.alternateImages(card) : [];
    const alt = others.flatMap(img => size === 'full' ? [img.full, img.thumbnail] : [img.thumbnail, img.full]);
    return [...new Set([...own, ...alt].filter(Boolean))];
}

/** Carte de remplacement (SVG) avec le nom de la carte. */
export function placeholderImage(card) {
    const name = String(card?.name || card?.fullName || '?').slice(0, 28);
    const version = String(card?.version || '').slice(0, 32);
    const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 367 512">
<rect width="367" height="512" rx="22" fill="#1C2438"/>
<rect x="10" y="10" width="347" height="492" rx="16" fill="none" stroke="#F2B634" stroke-width="3" opacity=".6"/>
<path d="M183 150c-18 22-27 40-27 58a27 27 0 0 0 54 0c0-18-9-36-27-58z" fill="#F2B634" opacity=".8"/>
<text x="183" y="300" fill="#EEF1F8" font-family="Georgia,serif" font-size="24" text-anchor="middle">${esc(name)}</text>
<text x="183" y="332" fill="#A3AEC6" font-family="sans-serif" font-size="16" text-anchor="middle">${esc(version)}</text>
<text x="183" y="470" fill="#A3AEC6" font-family="sans-serif" font-size="13" text-anchor="middle">Image indisponible</text>
</svg>`;
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/** Attributs HTML d'une image de carte : src + solutions de repli. */
export function cardImgAttrs(card, size = 'thumbnail') {
    const [first, ...rest] = imageCandidates(card, size);
    const src = first || placeholderImage(card);
    return `src="${escapeAttr(src)}" data-fallbacks="${escapeAttr(JSON.stringify(rest))}" data-card-name="${escapeAttr(card?.fullName)}" data-card-key="${escapeAttr(`${card?.setCode}#${card?.number}`)}"`;
}

// Un seul écouteur pour toute la page (les erreurs d'image ne remontent pas : phase de capture).
document.addEventListener('error', event => {
    const img = event.target;
    if (!(img instanceof HTMLImageElement) || !img.hasAttribute('data-fallbacks')) return;
    let rest = [];
    try { rest = JSON.parse(img.dataset.fallbacks || '[]'); } catch (_) { /* ignore */ }
    if (rest.length > 0) {
        img.dataset.fallbacks = JSON.stringify(rest.slice(1));
        img.src = rest[0];
        return;
    }
    img.removeAttribute('data-fallbacks');
    img.classList.add('img-missing');
    const [name, version] = String(img.dataset.cardName || '').split(' - ');
    img.src = placeholderImage({ name, version });
}, true);
