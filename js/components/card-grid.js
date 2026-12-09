// js/components/card-grid.js
import { cardImgAttrs } from '../ui/card-image.js';
export function createCardGrid({ cards, onCardClick, onHover, onLeave }) {
    const grid = document.createElement('div');
    grid.className = 'cards-grid';

    if (!cards.length) {
        grid.innerHTML = '<div style="grid-column:1/-1;text-align:center;padding:60px;color:var(--text-muted)">Aucune carte trouvée</div>';
        return grid;
    }

    cards.forEach(group => {
        const card = group.representative;
        const safeName = (card.fullName || card.name || '').replace(/"/g, '&quot;');
        const frame = document.createElement('div');
        frame.className = 'card-frame';
        frame.dataset.color = card.color || '';
        frame.dataset.fullname = safeName;
        frame.innerHTML = `<div class="card"><img ${cardImgAttrs(card)} alt="${safeName}" class="card-image" loading="lazy" decoding="async"></div>`;
        
        frame.addEventListener('click', () => onCardClick(group));
        frame.addEventListener('mouseover', () => onHover(frame));
        frame.addEventListener('mouseout', () => onLeave(frame));
        
        grid.appendChild(frame);
    });

    return grid;
}
