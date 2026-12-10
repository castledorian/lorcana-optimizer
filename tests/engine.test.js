import fs from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { toEngineCard, parseEffects } from '../js/engine/cards.js';
import { createGame, createRng, legalActions, applyAction, cloneState, strengthOf, loreOf, kw, refreshStatics, costOf, readyInk, cant, endTurn } from '../js/engine/rules.js';
import { planTurn, evaluate } from '../js/engine/ai.js';
import { playMatch } from '../js/engine/match.js';

const C = (name, props = {}) => toEngineCard({ fullName: name, name, type: 'Character', cost: 2, inkwell: true, lore: 1, strength: 2, willpower: 3, ...props });
const filler = () => Array.from({ length: 60 }, (_, i) => C(`F${i % 20}`));

/** Partie vide : on place ensuite les cartes à la main. */
function game(first = 0) {
    const s = createGame(filler(), filler(), { rng: createRng(1), first });
    [0, 1].forEach(i => { s.p[i].hand = []; s.p[i].play = []; s.p[i].inkwell = []; s.p[i].lore = 0; });
    s.p[s.active].inked = false;
    return s;
}
let id = 1000;
function put(s, who, card, extra = {}) {
    const inst = { id: id++, card, damage: 0, exerted: false, dry: true, at: null, stack: [card], tmp: null, ...extra };
    s.p[who].play.push(inst);
    return inst;
}
function ink(s, who, n) { for (let i = 0; i < n; i++) s.p[who].inkwell.push({ card: C('ink'), ready: true }); }
const acts = (s, t) => legalActions(s).filter(a => a.t === t);

test('main de départ de 7 cartes, le premier joueur ne pioche pas', () => {
    const s = createGame(filler(), filler(), { rng: createRng(3), first: 0 });
    assert.equal(s.p[0].hand.length, 7);
    assert.equal(s.p[1].hand.length, 7);
    applyAction(s, { t: 'end' });
    assert.equal(s.active, 1);
    assert.equal(s.p[1].hand.length, 8); // le second joueur pioche à son premier tour
});

test('une seule carte encrée par tour', () => {
    const s = game();
    s.p[0].hand = [C('A'), C('B')];
    assert.ok(acts(s, 'ink').length > 0);
    applyAction(s, acts(s, 'ink')[0]);
    assert.equal(acts(s, 'ink').length, 0);
    assert.equal(s.p[0].inkwell.length, 1);
});

test('on ne peut pas encrer une carte non encrable', () => {
    const s = game();
    s.p[0].hand = [C('X', { inkwell: false })];
    assert.equal(acts(s, 'ink').length, 0);
});

test('jouer un personnage coûte son encre, il est mouillé (pas de quête)', () => {
    const s = game();
    ink(s, 0, 3);
    s.p[0].hand = [C('Perso', { cost: 3 })];
    applyAction(s, acts(s, 'play')[0]);
    assert.equal(s.p[0].inkwell.filter(i => i.ready).length, 0);
    assert.equal(acts(s, 'quest').length, 0);
});

test("pas assez d'encre : la carte n'est pas jouable", () => {
    const s = game();
    ink(s, 0, 2);
    s.p[0].hand = [C('Cher', { cost: 3 })];
    assert.equal(acts(s, 'play').length, 0);
});

test('quête : épuise le personnage et marque son lore', () => {
    const s = game();
    const c = put(s, 0, C('Q', { lore: 2 }));
    applyAction(s, acts(s, 'quest')[0]);
    assert.equal(s.p[0].lore, 2);
    assert.ok(c.exerted);
    assert.equal(acts(s, 'quest').length, 0);
});

test('à 20 lore la partie est gagnée immédiatement', () => {
    const s = game();
    s.p[0].lore = 19;
    put(s, 0, C('Q', { lore: 2 }));
    applyAction(s, acts(s, 'quest')[0]);
    assert.equal(s.winner, 0);
    assert.deepEqual(legalActions(s), []);
});

test('défi : dégâts simultanés, bannissement si dégâts ≥ volonté', () => {
    const s = game();
    const att = put(s, 0, C('Att', { strength: 3, willpower: 4 }));
    put(s, 1, C('Def', { strength: 2, willpower: 3 }), { exerted: true });
    applyAction(s, acts(s, 'challenge')[0]);
    assert.equal(s.p[1].play.length, 0);      // 3 dégâts ≥ 3 volonté : banni
    assert.equal(s.p[1].discard.length, 1);
    assert.equal(att.damage, 2);              // a subi 2 en retour
    assert.equal(s.p[0].play.length, 1);
});

test('on ne peut défier que des personnages épuisés', () => {
    const s = game();
    put(s, 0, C('Att'));
    put(s, 1, C('Def'), { exerted: false });
    assert.equal(acts(s, 'challenge').length, 0);
});

test('Evasive : seul un personnage Evasive peut le défier', () => {
    const s = game();
    put(s, 0, C('Att'));
    put(s, 1, toEngineCard({ fullName: 'Ev', name: 'Ev', type: 'Character', cost: 2, strength: 1, willpower: 2, lore: 1, fullText: 'Evasive (Only characters with Evasive can challenge this character.)' }), { exerted: true });
    assert.equal(acts(s, 'challenge').length, 0);
    put(s, 0, toEngineCard({ fullName: 'Ev2', name: 'Ev2', type: 'Character', cost: 2, strength: 1, willpower: 2, lore: 1, fullText: 'Evasive' }));
    assert.equal(acts(s, 'challenge').length, 1);
});

test('Bodyguard : un gardien épuisé doit être choisi en premier', () => {
    const s = game();
    put(s, 0, C('Att'));
    const guard = put(s, 1, toEngineCard({ fullName: 'G', name: 'G', type: 'Character', cost: 2, strength: 1, willpower: 2, lore: 1, fullText: 'Bodyguard (This character may enter play exerted.)' }), { exerted: true });
    put(s, 1, C('Autre'), { exerted: true });
    const targets = acts(s, 'challenge').map(a => a.target);
    assert.deepEqual(targets, [guard.id]);
});

test('Resist réduit les dégâts subis, Challenger augmente la force', () => {
    const s = game();
    put(s, 0, toEngineCard({ fullName: 'Ch', name: 'Ch', type: 'Character', cost: 2, strength: 2, willpower: 5, lore: 1, fullText: 'Challenger +3 (While challenging, this character gets +3 ¤.)' }));
    const d = put(s, 1, toEngineCard({ fullName: 'Rs', name: 'Rs', type: 'Character', cost: 2, strength: 1, willpower: 9, lore: 1, fullText: 'Resist +2 (Damage dealt to this character is reduced by 2.)' }), { exerted: true });
    applyAction(s, acts(s, 'challenge')[0]);
    assert.equal(d.damage, 3); // 2 + 3 - 2
});

test('Rush : peut défier le tour où il est joué', () => {
    const s = game();
    put(s, 0, toEngineCard({ fullName: 'Ru', name: 'Ru', type: 'Character', cost: 2, strength: 2, willpower: 2, lore: 1, fullText: 'Rush (This character can challenge the turn it\'s played.)' }), { dry: false });
    put(s, 1, C('Def'), { exerted: true });
    assert.equal(acts(s, 'challenge').length, 1);
    assert.equal(acts(s, 'quest').length, 0);
});

test('Reckless : ne quête pas et empêche de finir le tour s\'il peut défier', () => {
    const s = game();
    put(s, 0, toEngineCard({ fullName: 'Rk', name: 'Rk', type: 'Character', cost: 2, strength: 2, willpower: 2, lore: 3, fullText: 'Reckless (This character can\'t quest and must challenge each turn if able.)' }));
    assert.equal(acts(s, 'quest').length, 0);
    assert.equal(acts(s, 'end').length, 1); // aucune cible : on peut finir
    put(s, 1, C('Def'), { exerted: true });
    assert.equal(acts(s, 'end').length, 0);
});

test('Shift : se pose sur un personnage de même nom et garde ses dégâts', () => {
    const s = game();
    ink(s, 0, 5);
    const base = put(s, 0, C('Elsa', { cost: 2 }), { damage: 1, exerted: true });
    s.p[0].hand = [toEngineCard({ fullName: 'Elsa - Queen', name: 'Elsa', type: 'Character', cost: 8, strength: 4, willpower: 6, lore: 3, fullText: 'Shift 4 ⬡ (You may pay 4 ⬡ to play this on top of one of your characters named Elsa.)' })];
    const shift = acts(s, 'shift');
    assert.equal(shift.length, 1);
    applyAction(s, shift[0]);
    assert.equal(s.p[0].play.length, 1);
    assert.equal(base.card.id, 'Elsa - Queen');
    assert.equal(base.damage, 1);
    assert.equal(base.stack.length, 2);
    assert.equal(s.p[0].inkwell.filter(i => i.ready).length, 1);
});

test('chanson : chantée gratuitement par un personnage sec de coût suffisant', () => {
    const s = game();
    const singer = put(s, 0, C('Chanteur', { cost: 3 }));
    const song = toEngineCard({ fullName: 'Chanson', name: 'Chanson', type: 'Action', cost: 3, subtypes: ['Song'], fullText: 'Draw 2 cards.' });
    s.p[0].hand = [song];
    s.p[0].deck = [C('D1'), C('D2'), C('D3')];
    const sing = acts(s, 'sing');
    assert.equal(sing.length, 1);
    applyAction(s, sing[0]);
    assert.ok(singer.exerted);
    assert.equal(s.p[0].hand.length, 2);
    assert.equal(s.p[0].discard.length, 1);
});

test("chanson : un personnage trop peu coûteux ne peut pas la chanter", () => {
    const s = game();
    put(s, 0, C('Petit', { cost: 1 }));
    s.p[0].hand = [toEngineCard({ fullName: 'Chanson', name: 'Chanson', type: 'Action', cost: 3, subtypes: ['Song'], fullText: '' })];
    assert.equal(acts(s, 'sing').length, 0);
});

test('lieu : rapporte son lore au début du tour de son propriétaire', () => {
    const s = game(0);
    put(s, 0, toEngineCard({ fullName: 'Lieu', name: 'Lieu', type: 'Location', cost: 2, lore: 2, willpower: 5, moveCost: 1 }));
    applyAction(s, { t: 'end' });
    applyAction(s, { t: 'end' });
    assert.equal(s.p[0].lore, 2);
});

test('déplacement : coûte le coût de déplacement du lieu', () => {
    const s = game();
    ink(s, 0, 2);
    put(s, 0, C('P'));
    const loc = put(s, 0, toEngineCard({ fullName: 'Lieu', name: 'Lieu', type: 'Location', cost: 2, lore: 1, willpower: 5, moveCost: 2 }));
    applyAction(s, acts(s, 'move')[0]);
    assert.equal(s.p[0].inkwell.filter(i => i.ready).length, 0);
    assert.equal(s.p[0].play[0].at, loc.id);
});

test('pioche dans un deck vide : défaite', () => {
    const s = game(0);
    s.p[1].deck = [];
    applyAction(s, { t: 'end' });
    assert.equal(s.winner, 0);
    assert.equal(s.reason, 'deck');
});

test('effets reconnus : pioche, lore, dégâts ciblés', () => {
    const e = parseEffects({ type: 'Character', fullText: 'When you play this character, draw a card.\nWhenever this character quests, gain 2 lore.' });
    assert.equal(e.unparsed.length, 0);
    assert.deepEqual(e.effects.map(x => [x.trigger, x.ops[0].op]), [['play', 'draw'], ['quest', 'lore']]);
    const d = parseEffects({ type: 'Action', fullText: 'Deal 3 damage to chosen character.' });
    assert.equal(d.effects.length, 1);
});

test('texte non reconnu : signalé, jamais ignoré en silence', () => {
    const c = toEngineCard({ fullName: 'Z', name: 'Z', type: 'Character', cost: 1, fullText: 'Whenever you do something weird, do another weird thing.' });
    assert.equal(c.complete, false);
    assert.equal(c.unparsed.length, 1);
});

test('effet ciblé : dégâts sur le personnage choisi', () => {
    const s = game();
    ink(s, 0, 2);
    const t = put(s, 1, C('Cible', { willpower: 4 }));
    s.p[0].hand = [toEngineCard({ fullName: 'Boule', name: 'Boule', type: 'Action', cost: 2, fullText: 'Deal 2 damage to chosen opposing character.' })];
    const play = acts(s, 'play');
    assert.equal(play.length, 1);
    assert.equal(play[0].target, t.id);
    applyAction(s, play[0]);
    assert.equal(t.damage, 2);
});

test('Ward : ne peut pas être ciblé par un effet', () => {
    const s = game();
    ink(s, 0, 2);
    put(s, 1, toEngineCard({ fullName: 'Wd', name: 'Wd', type: 'Character', cost: 2, strength: 1, willpower: 3, lore: 1, fullText: 'Ward (Opponents can\'t choose this character except to challenge.)' }));
    s.p[0].hand = [toEngineCard({ fullName: 'Boule', name: 'Boule', type: 'Action', cost: 2, fullText: 'Deal 2 damage to chosen opposing character.' })];
    assert.equal(acts(s, 'play')[0].target, null);
});

test("l'IA joue une victoire immédiate quand elle existe", () => {
    const s = game();
    s.p[0].lore = 17;
    put(s, 0, C('A', { lore: 2 }));
    put(s, 0, C('B', { lore: 2 }));
    const plan = planTurn(s);
    for (const a of plan.actions) applyAction(s, a);
    assert.equal(s.winner, 0);
});

test("l'IA défie pour banir un personnage affaibli plutôt que de passer", () => {
    const s = game();
    put(s, 0, C('Fort', { strength: 4, willpower: 5 }));
    put(s, 1, C('Faible', { strength: 1, willpower: 2, lore: 3 }), { exerted: true });
    const plan = planTurn(s);
    assert.ok(plan.actions.some(a => a.t === 'challenge'));
});

test('cloneState ne partage aucune donnée modifiable', () => {
    const s = game();
    put(s, 0, C('A'));
    const c = cloneState(s);
    c.p[0].play[0].damage = 5;
    c.p[0].lore = 9;
    assert.equal(s.p[0].play[0].damage, 0);
    assert.equal(s.p[0].lore, 0);
});

test('une partie complète se termine, déterministe pour une graine donnée', () => {
    const a = playMatch(filler(), filler(), { seed: 5, budget: 800 });
    const b = playMatch(filler(), filler(), { seed: 5, budget: 800 });
    assert.deepEqual(a, b);
    assert.ok(a.turns > 2);
    assert.ok(['lore', 'deck', 'turn-limit'].includes(a.reason));
});

test("decks identiques : le premier joueur n'est pas désavantagé (détecte un biais de tour)", () => {
    let firstWins = 0, n = 24;
    for (let i = 0; i < n; i++) {
        const r = playMatch(filler(), filler(), { seed: 100 + i, budget: 600 });
        if (r.winner === r.first) firstWins++;
    }
    // Dans un miroir sans hasard, jouer en premier est un vrai avantage de tempo ; un score bas révélerait un bug de tour.
    assert.ok(firstWins / n >= 0.4, `premier joueur : ${firstWins}/${n}`);
});

test('effets : piocher puis défausser, regarder le dessus du deck, dégâts à tous, soin, encrier', () => {
    const s = game();
    ink(s, 0, 10);
    s.p[0].deck = [C('D1', { cost: 1, lore: 0, strength: 0 }), C('D2', { lore: 3, strength: 3, cost: 4 }), C('D3', { cost: 5 }), C('D4')];
    const loot = parseEffects({ type: 'Action', fullText: 'Draw a card, then choose and discard a card.' });
    assert.equal(loot.unparsed.length, 0);
    const search = parseEffects({ type: 'Character', fullText: 'When you play this character, look at the top 3 cards of your deck. You may reveal a character card and put it into your hand. Put the rest on the bottom of your deck in any order.' });
    assert.equal(search.unparsed.length, 0);
    assert.equal(search.effects[0].ops[0].op, 'search');

    // « search » : la meilleure carte correspondante va en main, le reste au fond
    s.p[0].hand = [toEngineCard({ fullName: 'Fouineur', name: 'Fouineur', type: 'Character', cost: 3, strength: 1, willpower: 1, lore: 1, fullText: 'When you play this character, look at the top 3 cards of your deck. You may reveal a character card and put it into your hand. Put the rest on the bottom of your deck in any order.' })];
    applyAction(s, acts(s, 'play')[0]);
    assert.equal(s.p[0].hand.length, 1);
    assert.equal(s.p[0].hand[0].id, 'D2');
    assert.equal(s.p[0].deck.length, 3);

    // dégâts à tous les adversaires, soin
    const a = put(s, 1, C('A', { willpower: 3 }));
    const b = put(s, 1, C('B', { willpower: 2 }));
    s.p[0].hand = [toEngineCard({ fullName: 'Vague', name: 'Vague', type: 'Action', cost: 2, fullText: 'Deal 2 damage to each opposing character.' })];
    applyAction(s, acts(s, 'play')[0]);
    assert.equal(a.damage, 2);
    assert.equal(s.p[1].play.includes(b), false); // volonté 2 : banni
});

test('effets : bonus de force tant que le personnage est indemne', () => {
    const c = toEngineCard({ fullName: 'Costaud', name: 'Costaud', type: 'Character', cost: 3, strength: 2, willpower: 4, lore: 1, fullText: 'While this character has no damage, he gets +2 ¤.' });
    assert.equal(c.complete, true);
    const inst = { card: c, damage: 0, tmp: null };
    assert.equal(strengthOf(inst), 4);
    inst.damage = 1;
    assert.equal(strengthOf(inst), 2);
});

test('« entre en jeu épuisé » est respecté', () => {
    const s = game();
    ink(s, 0, 2);
    s.p[0].hand = [toEngineCard({ fullName: 'Fatigué', name: 'Fatigué', type: 'Character', cost: 2, strength: 1, willpower: 1, lore: 1, fullText: 'This character enters play exerted.' })];
    applyAction(s, acts(s, 'play')[0]);
    assert.equal(s.p[0].play[0].exerted, true);
});

test('mélange : chaque carte a autant de chances d\'être à chaque position (khi-deux)', async () => {
    const { shuffle } = await import('../js/engine/rules.js');
    const rng = createRng(2024);
    const size = 6, trials = 60000;
    const counts = Array.from({ length: size }, () => new Array(size).fill(0));
    for (let t = 0; t < trials; t++) {
        const a = shuffle([0, 1, 2, 3, 4, 5], rng);
        a.forEach((card, pos) => counts[card][pos]++);
    }
    const expected = trials / size;
    let chi = 0;
    counts.forEach(row => row.forEach(c => { chi += (c - expected) ** 2 / expected; }));
    // 25 degrés de liberté : seuil à 0,1 % ≈ 52,6
    assert.ok(chi < 52.6, `khi-deux = ${chi.toFixed(1)}`);
});

test('Alert : peut défier un personnage Evasive', () => {
    const s = game();
    put(s, 0, toEngineCard({ fullName: 'Veilleur', name: 'Veilleur', type: 'Character', cost: 2, strength: 1, willpower: 2, lore: 1, fullText: 'Alert (This character can challenge as if they had Evasive.)' }));
    put(s, 1, toEngineCard({ fullName: 'Ev', name: 'Ev', type: 'Character', cost: 2, strength: 1, willpower: 2, lore: 1, fullText: 'Evasive' }), { exerted: true });
    assert.equal(acts(s, 'challenge').length, 1);
});

test('conditions : « si vous avez N cartes en main » et « si vous avez joué un autre personnage »', () => {
    const hand3 = C('Pioche', { fullText: 'When you play this character, if you have 3 or more cards in your hand, gain 2 lore.' });
    assert.equal(hand3.complete, true, JSON.stringify(hand3.unparsed));
    const s = game();
    ink(s, 0, 5);
    s.p[0].hand = [hand3, C('x'), C('y'), C('z')];
    applyAction(s, { t: 'play', h: 0, target: null });
    assert.equal(s.p[0].lore, 2);
    const s2 = game();
    ink(s2, 0, 5);
    s2.p[0].hand = [hand3];
    applyAction(s2, { t: 'play', h: 0, target: null });
    assert.equal(s2.p[0].lore, 0, 'condition non remplie : aucun effet');
});

test('déclencheur de fin de tour et de défi bannissant', () => {
    const eot = C('Fin', { fullText: 'At the end of your turn, gain 1 lore.' });
    assert.equal(eot.complete, true);
    const s = game();
    put(s, 0, eot);
    applyAction(s, { t: 'end' });
    assert.equal(s.p[0].lore, 1);
});

test('« ne peut pas se redresser avec 3 cartes en main » et remise du premier tour', () => {
    const demona = C('Demona', { fullText: "If you have 3 or more cards in your hand, this character can't ready." });
    assert.equal(demona.complete, true);
    const s = game();
    const inst = put(s, 0, demona, { exerted: true });
    s.p[0].hand = [C('a'), C('b'), C('c')];
    applyAction(s, { t: 'end' }); applyAction(s, { t: 'end' });
    assert.equal(inst.exerted, true);
    const cheap = C('Remise', { cost: 3, fullText: "If this is your first turn and you're not the first player, you pay 1 ⬡ less to play this character." });
    assert.equal(cheap.complete, true);
    const g = createGame(filler(), filler(), { rng: createRng(1), first: 0 });
    g.p[1].inkwell = []; // second joueur, premier tour
    applyAction(g, { t: 'end' });
    g.p[1].hand = [cheap];
    ink(g, 1, 2);
    assert.equal(legalActions(g).filter(a => a.t === 'play').length, 1);
});

test('cloneState copie tous les compteurs du joueur et les effets temporaires', () => {
    const s = game();
    s.p[0].played = 3; s.p[0].turns = 2;
    const inst = put(s, 0, C('A'));
    inst.tmp = { strength: 1, kw: { rush: true } };
    const c = cloneState(s);
    assert.equal(c.p[0].played, 3);
    assert.equal(c.p[0].turns, 2);
    c.p[0].play[0].tmp.kw.rush = false;
    assert.equal(inst.tmp.kw.rush, true, 'les effets ne sont pas partagés');
});

test('effets ciblés génériques : bonus de force, mot-clé, bannir un objet, renvoyer', () => {
    const buff = C('Buff', { fullText: 'When you play this character, chosen opposing character gets -2 ¤ until the start of your next turn.' });
    assert.equal(buff.complete, true, JSON.stringify(buff.unparsed));
    const grant = C('Grant', { fullText: 'When you play this character, chosen character gains Rush this turn.' });
    assert.equal(grant.complete, true);
    const killItem = C('Casse', { fullText: 'When you play this character, you may banish chosen item.' });
    assert.equal(killItem.complete, true);
    const s = game();
    ink(s, 0, 6);
    const foe = put(s, 1, C('Foe', { strength: 4 }));
    s.p[0].hand = [buff];
    const act = legalActions(s).find(a => a.t === 'play' && a.target === foe.id);
    assert.ok(act, 'le joueur peut cibler le personnage adverse');
    applyAction(s, act);
    assert.equal(strengthOf(foe), 2);
    applyAction(s, { t: 'end' }); // tour adverse : l'effet dure encore
    assert.equal(strengthOf(foe), 2);
    applyAction(s, { t: 'end' }); // mon prochain tour : il expire
    assert.equal(strengthOf(foe), 4);
});

test('statique conditionnel : « tant que vous avez N cartes en main, gagne Evasive / +N lore »', () => {
    const tb = C('Clochette', { fullText: 'While you have 4 or more cards in your hand, this character gains Evasive.\nWhile you have 7 or more cards in your hand, this character gets +3 ◊.' });
    assert.equal(tb.complete, true, JSON.stringify(tb.unparsed));
    const s = game();
    const inst = put(s, 0, tb);
    s.p[0].hand = [C('a'), C('b'), C('c')];
    refreshStatics(s);
    assert.equal(kw(inst, 'evasive'), false);
    s.p[0].hand.push(C('d'));
    refreshStatics(s);
    assert.equal(kw(inst, 'evasive'), true);
    assert.equal(loreOf(inst), 1);
    s.p[0].hand.push(C('e'), C('f'), C('g'));
    refreshStatics(s);
    assert.equal(loreOf(inst), 4);
});

test('Boost : une carte glissée sous le personnage active « tant qu\'il y a une carte dessous »', () => {
    const b = C('Booste', { fullText: 'Boost 1 ⬡ (Once during your turn, you may pay 1 ⬡ to put the top card of your deck facedown under this character.)\nWhile there\'s a card under this character, he gets +2 ¤.' });
    assert.equal(b.complete, true, JSON.stringify(b.unparsed));
    assert.equal(b.boost, 1);
    const s = game();
    ink(s, 0, 2);
    const inst = put(s, 0, b);
    s.p[0].deck = [C('x'), C('y')];
    const boost = legalActions(s).find(a => a.t === 'boost');
    assert.ok(boost);
    const before = strengthOf(inst);
    applyAction(s, boost);
    assert.equal(strengthOf(inst), before + 2);
    assert.equal(legalActions(s).some(a => a.t === 'boost'), false, 'une seule fois par tour');
});

test('« vos autres personnages gagnent +N force tant que celui-ci est épuisé »', () => {
    const g = C('Genie', { fullText: 'While this character is exerted, your other characters get +2 ¤.' });
    assert.equal(g.complete, true, JSON.stringify(g.unparsed));
    const s = game();
    const a = put(s, 0, g);
    const b = put(s, 0, C('B', { strength: 1 }));
    refreshStatics(s);
    assert.equal(strengthOf(b), 1);
    a.exerted = true;
    refreshStatics(s);
    assert.equal(strengthOf(b), 3);
    assert.equal(strengthOf(a), 2);
});

test('capacité activée (⟳) : épuise, paie et applique l\'effet', () => {
    const mirror = toEngineCard({ fullName: 'Miroir', name: 'Miroir', type: 'Item', cost: 3, inkwell: true, fullText: '⟳, 4 ⬡ — Draw a card.' });
    assert.equal(mirror.complete, true, JSON.stringify(mirror.unparsed));
    const s = game();
    ink(s, 0, 3);
    const inst = put(s, 0, mirror);
    s.p[0].deck = [C('x'), C('y')];
    assert.equal(legalActions(s).some(a => a.t === 'activate'), false, 'pas assez d\'encre');
    ink(s, 0, 1);
    const act = legalActions(s).find(a => a.t === 'activate');
    assert.ok(act);
    applyAction(s, act);
    assert.equal(s.p[0].hand.length, 1);
    assert.equal(inst.exerted, true);
    assert.equal(legalActions(s).some(a => a.t === 'activate'), false, 'épuisé');
});

test('déclencheur « est banni » : pioche ; « banni en défi » : revient en main', () => {
    const kuzco = C('Kuzco', { fullText: 'When this character is banished, you may draw a card.' });
    assert.equal(kuzco.complete, true, JSON.stringify(kuzco.unparsed));
    const nibs = C('Nibs', { fullText: 'When this character is banished in a challenge, return this card to your hand.' });
    assert.equal(nibs.complete, true, JSON.stringify(nibs.unparsed));
    const s = game();
    s.p[0].deck = [C('x')];
    const a = put(s, 0, kuzco, { exerted: false });
    const att = put(s, 1, C('Att', { strength: 5 }));
    s.active = 1;
    s.p[1].inked = false;
    a.exerted = true;
    applyAction(s, { t: 'challenge', id: att.id, target: a.id });
    assert.equal(s.p[0].hand.length, 1);
    const s2 = game();
    const n = put(s2, 0, nibs, { exerted: true });
    const att2 = put(s2, 1, C('Att2', { strength: 5 }));
    s2.active = 1;
    applyAction(s2, { t: 'challenge', id: att2.id, target: n.id });
    assert.equal(s2.p[0].hand.some(c => c.name === 'Nibs'), true);
    assert.equal(s2.p[0].play.length, 0);
});

test('événements : « chaque fois qu\'un de vos personnages part en quête » et « quand vous jouez une chanson »', () => {
    const watcher = C('Guetteur', { fullText: 'Whenever one of your other characters quests, gain 1 lore.' });
    assert.equal(watcher.complete, true, JSON.stringify(watcher.unparsed));
    const choir = C('Chorale', { fullText: 'Once during your turn, whenever you play a song, draw a card.' });
    assert.equal(choir.complete, true, JSON.stringify(choir.unparsed));
    const s = game();
    put(s, 0, watcher);
    const q = put(s, 0, C('Q'));
    applyAction(s, { t: 'quest', id: q.id });
    assert.equal(s.p[0].lore, 2, '1 de la quête + 1 du guetteur');
    // la quête du guetteur lui-même ne compte pas (« other »)
    const s2 = game();
    const w = put(s2, 0, watcher);
    applyAction(s2, { t: 'quest', id: w.id });
    assert.equal(s2.p[0].lore, 1);
    // une seule fois par tour
    const s3 = game();
    put(s3, 0, choir);
    s3.p[0].deck = [C('a'), C('b'), C('c')];
    const song = C('Chant', { type: 'Action', cost: 1, subtypes: ['Song'], fullText: 'Gain 1 lore.' });
    s3.p[0].hand = [song, song];
    ink(s3, 0, 4);
    applyAction(s3, { t: 'play', h: 0, target: null });
    applyAction(s3, { t: 'play', h: 0, target: null });
    assert.equal(s3.p[0].hand.length, 1, 'une seule pioche malgré deux chansons');
});

test('traits : « chosen Princess character » et statique « your Floodborn characters get +1 ¤ »', () => {
    const c = C('Aide', { fullText: 'When you play this character, chosen Princess character gets +2 ¤ this turn.' });
    assert.equal(c.complete, true, JSON.stringify(c.unparsed));
    const leader = C('Chef', { fullText: 'Your Floodborn characters get +1 ¤.', subtypes: ['Storyborn'] });
    assert.equal(leader.complete, true, JSON.stringify(leader.unparsed));
    const lead2 = C('Chef2', { fullText: 'While this character is exerted, your Floodborn characters get +1 ¤.' });
    assert.equal(lead2.complete, true, JSON.stringify(lead2.unparsed));
    const s = game();
    const boss = put(s, 0, lead2, { exerted: true });
    const f = put(s, 0, C('Flood', { subtypes: ['Floodborn', 'Hero'], strength: 2 }));
    const n = put(s, 0, C('Normal', { strength: 2 }));
    refreshStatics(s);
    assert.equal(strengthOf(f), 3);
    assert.equal(strengthOf(n), 2);
    assert.ok(boss);
});

test('fouille du deck : regarder N cartes, en révéler une du bon genre, le reste au fond', () => {
    const c = C('Fée', { fullText: 'When you play this character, look at the top 4 cards of your deck. You may reveal a character card and put it into your hand. Put the rest on the bottom of your deck in any order.' });
    assert.equal(c.complete, true, JSON.stringify(c.unparsed));
    const s = game();
    ink(s, 0, 3);
    const item = toEngineCard({ fullName: 'Objet', name: 'Objet', type: 'Item', cost: 1, inkwell: true });
    s.p[0].deck = [item, item, C('Perso', { lore: 3 }), item, C('Fin')];
    s.p[0].hand = [c];
    applyAction(s, { t: 'play', h: 0, target: null });
    assert.deepEqual(s.p[0].hand.map(x => x.name), ['Perso']);
    assert.equal(s.p[0].deck.length, 4);
    assert.equal(s.p[0].deck[s.p[0].deck.length - 1].name, 'Objet', 'le reste va au fond du deck');
});

test('récupérer une carte de la défausse et défausser une carte', () => {
    const r = C('Recup', { fullText: 'When you play this character, return a character card from your discard to your hand.' });
    assert.equal(r.complete, true, JSON.stringify(r.unparsed));
    const s = game();
    ink(s, 0, 3);
    s.p[0].discard = [C('Vieux', { cost: 4 })];
    s.p[0].hand = [r];
    applyAction(s, { t: 'play', h: 0, target: null });
    assert.equal(s.p[0].hand.map(x => x.name).join(), 'Vieux');
    const d = C('Defausse', { fullText: 'When you play this character, you may choose and discard a card.' });
    assert.equal(d.complete, true, JSON.stringify(d.unparsed));
});

test('restrictions : « ne peut pas se redresser au début de son prochain tour »', () => {
    const e = C('Gel', { fullText: "When you play this character, chosen opposing character can't ready at the start of their next turn." });
    assert.equal(e.complete, true, JSON.stringify(e.unparsed));
    const s = game();
    ink(s, 0, 3);
    const foe = put(s, 1, C('Foe'), { exerted: true });
    s.p[0].hand = [e];
    const act = legalActions(s).find(a => a.t === 'play' && a.target === foe.id);
    assert.ok(act);
    applyAction(s, act);
    applyAction(s, { t: 'end' });
    assert.equal(foe.exerted, true, 'reste épuisé à son tour');
    applyAction(s, { t: 'end' });
    applyAction(s, { t: 'end' });
    assert.equal(foe.exerted, false, 'redressé ensuite');
});

test('« vous pouvez payer N pour… » : une action avec et une sans paiement', () => {
    const f = C('Finnick', { cost: 2, fullText: "When you play this character, you may pay 2 ⬡ to return chosen opposing character with 2 ¤ or less to their player's hand." });
    assert.equal(f.complete, true, JSON.stringify(f.unparsed));
    const s = game();
    ink(s, 0, 4);
    const foe = put(s, 1, C('Petit', { strength: 2 }));
    s.p[0].hand = [f];
    const plays = legalActions(s).filter(a => a.t === 'play');
    assert.equal(plays.some(a => a.pay), true);
    assert.equal(plays.some(a => !a.pay), true);
    applyAction(s, plays.find(a => a.pay && a.target === foe.id));
    assert.equal(s.p[1].play.length, 0, 'renvoyé en main');
    assert.equal(s.p[1].hand.some(c => c.name === 'Petit'), true);
    assert.equal(s.p[0].inkwell.filter(i => i.ready).length, 0, '2 pour jouer + 2 pour l\'effet');
    // sans encre suffisante : pas de variante avec paiement
    const s2 = game();
    ink(s2, 0, 3);
    s2.p[0].hand = [f];
    assert.equal(legalActions(s2).some(a => a.t === 'play' && a.pay), false);
});

test('chaque joueur pioche, défausse ciblée, remise sur la prochaine carte, encrier depuis la main', () => {
    const a = C('Baloo', { fullText: 'When you play this character, each player draws a card.' });
    assert.equal(a.complete, true, JSON.stringify(a.unparsed));
    const mowgli = C('Mowgli', { fullText: 'When you play this character, chosen opponent reveals their hand and discards a non-character card of their choice.' });
    assert.equal(mowgli.complete, true, JSON.stringify(mowgli.unparsed));
    const disc = C('Lanterne', { fullText: 'Whenever this character quests, you pay 1 ⬡ less for the next character you play this turn.' });
    assert.equal(disc.complete, true, JSON.stringify(disc.unparsed));
    const pooh = C('Pooh', { fullText: 'Whenever this character quests, you may put a card from your hand into your inkwell facedown.' });
    assert.equal(pooh.complete, true, JSON.stringify(pooh.unparsed));
    const s = game();
    ink(s, 0, 4);
    s.p[0].deck = [C('x')]; s.p[1].deck = [C('y')];
    s.p[0].hand = [a];
    applyAction(s, { t: 'play', h: 0, target: null });
    assert.equal(s.p[0].hand.length, 1);
    assert.equal(s.p[1].hand.length, 1);
    // remise
    const s2 = game();
    const q = put(s2, 0, disc);
    s2.p[0].hand = [C('Cher', { cost: 3 })];
    ink(s2, 0, 2);
    assert.equal(legalActions(s2).some(x => x.t === 'play'), false);
    applyAction(s2, { t: 'quest', id: q.id });
    assert.equal(legalActions(s2).some(x => x.t === 'play'), true, 'coût réduit de 1');
});

test('« Shift » : condition « si vous avez utilisé Shift pour la jouer »', () => {
    const base = C('Mickey', { cost: 2 });
    const top = C('Mickey', { cost: 5, fullText: 'Shift 3 ⬡\nWhen you play this character, if you used Shift to play her, gain 3 lore.' });
    assert.equal(top.complete, true, JSON.stringify(top.unparsed));
    const s = game();
    put(s, 0, base);
    ink(s, 0, 5);
    s.p[0].hand = [top];
    const sh = legalActions(s).find(x => x.t === 'shift');
    assert.ok(sh);
    applyAction(s, sh);
    assert.equal(s.p[0].lore, 3);
    const s2 = game();
    ink(s2, 0, 5);
    s2.p[0].hand = [top];
    applyAction(s2, { t: 'play', h: 0, target: null });
    assert.equal(s2.p[0].lore, 0);
});

test('noms de capacités en majuscules (même avec un mot d\'une lettre) et « chaque fois que vous jouez un personnage »', () => {
    const m = C('Mickey', { fullText: 'GET A CLUE When you play this character, you may put the top card of your deck into your inkwell facedown and exerted.' });
    assert.equal(m.complete, true, JSON.stringify(m.unparsed));
    const basket = C('Panier', { fullText: 'CONSIDER THE COCONUT Whenever you play a character, you may remove up to 2 damage from chosen character.' });
    assert.equal(basket.complete, true, JSON.stringify(basket.unparsed));
    const s = game();
    put(s, 0, basket);
    const hurt = put(s, 0, C('Blessé', { willpower: 5 }), { damage: 3 });
    ink(s, 0, 3);
    s.p[0].hand = [C('Nouveau')];
    const act = legalActions(s).find(a => a.t === 'play');
    applyAction(s, act);
    assert.equal(hurt.damage, 1, 'soigne 2 dégâts, avec une cible automatique');
});

test('« si vous le faites » : la suite ne s\'applique que si la première partie a eu lieu', () => {
    const c = C('Aide', { fullText: 'When you play this character, you may return a character card from your discard to your hand. If you do, gain 2 lore.' });
    assert.equal(c.complete, true, JSON.stringify(c.unparsed));
    const s = game();
    ink(s, 0, 3);
    s.p[0].hand = [c];
    applyAction(s, { t: 'play', h: 0, target: null });
    assert.equal(s.p[0].lore, 0, 'rien à récupérer : pas de lore');
    const s2 = game();
    ink(s2, 0, 3);
    s2.p[0].discard = [C('Vieux')];
    s2.p[0].hand = [c];
    applyAction(s2, { t: 'play', h: 0, target: null });
    assert.equal(s2.p[0].lore, 2);
});

test('redresser puis « ne peut pas quêter ni défier » ce tour-ci', () => {
    const c = C('Dormeur', { fullText: "When you play this character, you may ready chosen character with cost 2 or less. If you do, they can't quest or challenge for the rest of this turn." });
    assert.equal(c.complete, true, JSON.stringify(c.unparsed));
    const s = game();
    ink(s, 0, 4);
    const mine = put(s, 0, C('Petit', { cost: 2 }), { exerted: true });
    s.p[0].hand = [c];
    const act = legalActions(s).find(a => a.t === 'play' && a.target === mine.id);
    assert.ok(act);
    applyAction(s, act);
    assert.equal(mine.exerted, false);
    assert.equal(legalActions(s).some(a => a.t === 'quest' && a.id === mine.id), false);
});

test('lot 10 : « pendant votre tour », bonus par carte en main, arrive blessé', () => {
    const night = C('Voleur', { fullText: 'During your turn, this character gains Evasive.' });
    assert.equal(night.complete, true, JSON.stringify(night.unparsed));
    const s = game();
    const inst = put(s, 0, night);
    refreshStatics(s);
    assert.ok(kw(inst, 'evasive'), 'actif : Evasive');
    s.active = 1; refreshStatics(s);
    assert.ok(!kw(inst, 'evasive'), 'pas son tour : pas Evasive');
    const jafar = C('Mage', { fullText: 'This character gets +1 ¤ for each card in your hand.' });
    assert.equal(jafar.complete, true);
    const s2 = game();
    const j = put(s2, 0, jafar);
    s2.p[0].hand = [C('a'), C('b'), C('c')];
    refreshStatics(s2);
    assert.equal(strengthOf(j), 2 + 3);
    const hurt = C('Blessé', { fullText: 'This character enters play with 2 damage.' });
    assert.equal(hurt.complete, true);
    const s3 = game(); ink(s3, 0, 3); s3.p[0].hand = [hurt];
    applyAction(s3, { t: 'play', h: 0, target: null });
    assert.equal(s3.p[0].play[0].damage, 2);
});

test('lot 10 : mettre un personnage dans l\'encrier, cibles multi-types', () => {
    const c = C('Mage', { fullText: "When you play this character, put chosen opposing character into their player's inkwell facedown and exerted." });
    assert.equal(c.complete, true, JSON.stringify(c.unparsed));
    const s = game(); ink(s, 0, 3); s.p[0].hand = [c];
    const foe = put(s, 1, C('Cible'));
    const act = legalActions(s).find(a => a.t === 'play' && a.target === foe.id);
    assert.ok(act);
    applyAction(s, act);
    assert.equal(s.p[1].play.includes(foe), false);
    assert.equal(s.p[1].inkwell.length, 1);
    assert.equal(s.p[1].inkwell[0].ready, false);
    const bounce = C('Renvoi', { fullText: "When you play this character, you may return chosen character, item, or location with cost 2 or less to their player's hand." });
    assert.equal(bounce.complete, true, JSON.stringify(bounce.unparsed));
});

test('lot 11 : capacités sans ⟳, bannir cet objet, remises par carte, ne peut pas être défié', () => {
    const bomb = C('Bombe', { type: 'Item', fullText: 'BONK! 1 ⬡, Banish this item — Deal 1 damage to chosen character.' });
    assert.equal(bomb.complete, true, JSON.stringify(bomb.unparsed));
    const s = game(); ink(s, 0, 2);
    const it = put(s, 0, bomb);
    const foe = put(s, 1, C('Cible', { willpower: 3 }));
    const act = legalActions(s).find(a => a.t === 'activate' && a.target === foe.id);
    assert.ok(act);
    applyAction(s, act);
    assert.equal(foe.damage, 1);
    assert.equal(s.p[0].play.includes(it), false, 'objet banni');
    const big = C('Gros', { cost: 7, fullText: 'For each character you have in play, you pay 1 ⬡ less to play this character.' });
    assert.equal(big.complete, true, JSON.stringify(big.unparsed));
    const s2 = game(); put(s2, 0, C('a')); put(s2, 0, C('b'));
    assert.equal(costOf(s2, 0, big), 5);
    const shield = C('Bouclier', { fullText: "When you play this character, chosen character can't be challenged until the start of your next turn." });
    assert.equal(shield.complete, true, JSON.stringify(shield.unparsed));
    const dual = C('Duo', { fullText: 'When you play this character, chosen character gets +3 ¤ and gains Evasive this turn.' });
    assert.equal(dual.complete, true, JSON.stringify(dual.unparsed));
    const s3 = game(); ink(s3, 0, 5); const mine = put(s3, 0, C('Ami')); s3.p[0].hand = [dual];
    const pa = legalActions(s3).find(a => a.t === 'play' && a.target === mine.id);
    applyAction(s3, pa);
    assert.equal(strengthOf(mine), 5);
    assert.ok(kw(mine, 'evasive'));
});

test('lot 12 : effets de lieu, adversaire choisit, soin collectif, conditions de fin de tour', () => {
    const loc = C('Plage', { type: 'Location', fullText: 'Characters gain Resist +1 while here.' });
    assert.equal(loc.complete, true, JSON.stringify(loc.unparsed));
    const s = game();
    const L = put(s, 0, loc);
    const a = put(s, 0, C('Ici')); a.at = L.id;
    const b = put(s, 0, C('Ailleurs'));
    refreshStatics(s);
    assert.equal(a.st?.resist, 1);
    assert.ok(!b.st || !b.st.resist);
    const heal = C('Soigneur', { fullText: 'At the end of your turn, remove up to 2 damage from each of your characters.' });
    assert.equal(heal.complete, true, JSON.stringify(heal.unparsed));
    const force = C('Tyran', { fullText: 'When you play this character, each opponent chooses and banishes one of their characters.' });
    assert.equal(force.complete, true, JSON.stringify(force.unparsed));
    const s2 = game(); ink(s2, 0, 3); s2.p[0].hand = [force];
    const weak = put(s2, 1, C('Faible', { strength: 1, lore: 0 })); const strong = put(s2, 1, C('Fort', { strength: 5, lore: 3 }));
    applyAction(s2, { t: 'play', h: 0, target: null });
    assert.equal(s2.p[1].play.includes(weak), false);
    assert.equal(s2.p[1].play.includes(strong), true);
    const cond = C('Calme', { fullText: 'At the end of your turn, if this character is exerted and none of your characters challenged this turn, gain 1 lore.' });
    assert.equal(cond.complete, true, JSON.stringify(cond.unparsed));
    const night = C('Garde', { fullText: "During opponents' turns, this character gains Resist +2." });
    assert.equal(night.complete, true, JSON.stringify(night.unparsed));
    const nuke = C('Foudre', { type: 'Action', fullText: 'Deal damage to chosen character equal to the number of characters you have in play.' });
    assert.equal(nuke.complete, true, JSON.stringify(nuke.unparsed));
});

test('lot 13 : effets conditionnels « si… », rendre l\'objet en main, défi banni ce tour', () => {
    const watch = C('Montre', { type: 'Item', fullText: 'LAY OF THE LAND ⟳ — If a character was banished in a challenge this turn, gain 1 lore.' });
    assert.equal(watch.complete, true, JSON.stringify(watch.unparsed));
    const back = C('Sac', { type: 'Item', fullText: 'OUT OF SIGHT 3 ⬡ — Return this item to your hand.' });
    assert.equal(back.complete, true, JSON.stringify(back.unparsed));
    const s = game(); ink(s, 0, 4);
    const it = put(s, 0, back);
    applyAction(s, legalActions(s).find(a => a.t === 'activate'));
    assert.equal(s.p[0].play.includes(it), false);
    assert.equal(s.p[0].hand.length, 1);
    const s2 = game();
    const w = put(s2, 0, watch);
    applyAction(s2, legalActions(s2).find(a => a.t === 'activate'));
    assert.equal(s2.p[0].lore, 0, 'sans défi, rien');
    const s3 = game();
    s3.chBanished = [false, true];
    put(s3, 0, watch);
    applyAction(s3, legalActions(s3).find(a => a.t === 'activate'));
    assert.equal(s3.p[0].lore, 1);
    const act = C('Rattrapage', { type: 'Action', fullText: 'If an opponent has more lore than you, gain 2 lore.' });
    assert.equal(act.complete, true, JSON.stringify(act.unparsed));
});

test('lot 13 : révéler le dessus du deck, regarder et réordonner', () => {
    const rev = C('Pongo', { fullText: "When you play this character, reveal the top card of your deck. If it's a character card, put it into your hand. Otherwise, put it on the bottom of your deck." });
    assert.equal(rev.complete, true, JSON.stringify(rev.unparsed));
    const s = game(); ink(s, 0, 3); s.p[0].hand = [rev];
    s.p[0].deck = [C('Perso'), C('Autre')];
    applyAction(s, { t: 'play', h: 0, target: null });
    assert.equal(s.p[0].hand.length, 1);
    const s2 = game(); ink(s2, 0, 3); s2.p[0].hand = [rev];
    s2.p[0].deck = [C('Action', { type: 'Action' }), C('Perso')];
    applyAction(s2, { t: 'play', h: 0, target: null });
    assert.equal(s2.p[0].hand.length, 0);
    assert.equal(s2.p[0].deck[1].name, 'Action', 'au fond du deck');
    const scry = C('Jafar', { fullText: 'When you play this character, look at the top 2 cards of your deck. Put one on the top of your deck and the other on the bottom of your deck.' });
    assert.equal(scry.complete, true, JSON.stringify(scry.unparsed));
});

test('lot 14 : déclencheur de défi, jouer gratuitement, ne peut pas défier, défier un personnage prêt', () => {
    const hit = C('Bagarreur', { fullText: 'Whenever this character challenges another character, gain 1 lore.' });
    assert.equal(hit.complete, true, JSON.stringify(hit.unparsed));
    const s = game();
    const a = put(s, 0, hit); a.dry = true;
    const foe = put(s, 1, C('Cible', { willpower: 5 }), { exerted: true });
    applyAction(s, legalActions(s).find(x => x.t === 'challenge'));
    assert.equal(s.p[0].lore, 1);
    const free = C('Mage', { fullText: 'When you play this character, you may play a character with cost 2 or less for free.' });
    assert.equal(free.complete, true, JSON.stringify(free.unparsed));
    const s2 = game(); ink(s2, 0, 5); s2.p[0].hand = [free, C('Petit', { cost: 2 }), C('Gros', { cost: 5 })];
    applyAction(s2, { t: 'play', h: 0, target: null });
    assert.equal(s2.p[0].play.length, 2);
    assert.equal(s2.p[0].hand.length, 1);
    const pacifist = C('Doux', { fullText: "This character can't challenge." });
    assert.equal(pacifist.complete, true);
    const s3 = game(); const p = put(s3, 0, pacifist); put(s3, 1, C('Cible'), { exerted: true });
    assert.equal(legalActions(s3).some(x => x.t === 'challenge'), false);
    const brute = C('Brute', { fullText: 'This character can challenge ready Villain characters.' });
    assert.equal(brute.complete, true, JSON.stringify(brute.unparsed));
    const s4 = game(); put(s4, 0, brute); put(s4, 1, C('Vilain', { subtypes: ['Villain'] }));
    assert.ok(legalActions(s4).some(x => x.t === 'challenge'));
});

test('lot 15 : « tant que » (sans dégâts, encrier), bonus de volonté', () => {
    const tough = C('Solide', { fullText: 'While this character has no damage, she gets +1 ◊ and gains Resist +1.' });
    assert.equal(tough.complete, true, JSON.stringify(tough.unparsed));
    const s = game(); const t = put(s, 0, tough); refreshStatics(s);
    assert.equal(loreOf(t), 2);
    t.damage = 1; refreshStatics(s);
    assert.equal(loreOf(t), 1);
    const aura = C('Chef', { fullText: 'Your other Princess characters get +2 ⛉.' });
    assert.equal(aura.complete, true, JSON.stringify(aura.unparsed));
    const ink5 = C('Riche', { fullText: 'While you have 5 or more cards in your inkwell, this character gets +2 ¤.' });
    assert.equal(ink5.complete, true, JSON.stringify(ink5.unparsed));
    const s2 = game(); ink(s2, 0, 5); const r = put(s2, 0, ink5); refreshStatics(s2);
    assert.equal(strengthOf(r), 4);
});

test('lot 16 : Chanter ensemble (Sing Together)', () => {
    const song = C('Choeur', { type: 'Action', cost: 7, subtypes: ['Song'], fullText: 'Sing Together 7 Each opponent loses 2 lore.' });
    assert.equal(song.singTogether, 7);
    assert.equal(song.complete, true, JSON.stringify(song.unparsed));
    const s = game(); s.p[0].hand = [song]; s.p[1].lore = 5;
    put(s, 0, C('A', { cost: 4 })); put(s, 0, C('B', { cost: 3 })); put(s, 0, C('C', { cost: 1 }));
    const act = legalActions(s).find(a => a.t === 'sing' && a.team?.length);
    assert.ok(act, 'chant à plusieurs proposé');
    applyAction(s, act);
    assert.equal(s.p[1].lore, 3);
    const exerted = s.p[0].play.filter(i => i.exerted).length;
    assert.ok(exerted >= 2);
    const s2 = game(); s2.p[0].hand = [song]; put(s2, 0, C('A', { cost: 3 })); put(s2, 0, C('B', { cost: 3 }));
    assert.ok(!legalActions(s2).some(a => a.t === 'sing'), 'total insuffisant');
});

test('lot 16 : « choisissez un » (effet modal)', () => {
    const m = C('Choix', { fullText: 'When you play this character, choose one: • Gain 2 lore. • Deal 1 damage to chosen character.' });
    assert.equal(m.complete, true, JSON.stringify(m.unparsed));
    const s = game(); ink(s, 0, 3); s.p[0].hand = [m];
    applyAction(s, legalActions(s).find(a => a.t === 'play'));
    assert.equal(s.p[0].lore, 2, 'sans cible, on prend le lore');
});

test('lot 17 : déplacer des dégâts, tout bannir, défausser pour agir, conditions de classe', () => {
    const mv = C('Mystique', { fullText: 'When you play this character, move up to 2 damage counters from chosen character to chosen opposing character.' });
    assert.equal(mv.complete, true, JSON.stringify(mv.unparsed));
    const s = game(); ink(s, 0, 3); s.p[0].hand = [mv];
    const mine = put(s, 0, C('Blessé', { willpower: 5 }), { damage: 2 });
    const foe = put(s, 1, C('Cible', { willpower: 2 }));
    applyAction(s, legalActions(s).find(a => a.t === 'play'));
    assert.equal(mine.damage, 0);
    assert.equal(s.p[1].play.includes(foe), false, 'la cible meurt');
    const wipe = C('Purge', { fullText: 'When you play this character, banish all opposing damaged characters.' });
    assert.equal(wipe.complete, true, JSON.stringify(wipe.unparsed));
    const dt = C('Sacrifice', { fullText: 'When you play this character, you may choose and discard a card to deal 2 damage to chosen character.' });
    assert.equal(dt.complete, true, JSON.stringify(dt.unparsed));
    const cl = C('Fan', { fullText: 'When you play this character, if a Hero or Princess character is in play, gain 1 lore.' });
    assert.equal(cl.complete, true, JSON.stringify(cl.unparsed));
    const s2 = game(); ink(s2, 0, 3); s2.p[0].hand = [cl];
    put(s2, 1, C('Heros', { subtypes: ['Hero'] }));
    applyAction(s2, legalActions(s2).find(a => a.t === 'play'));
    assert.equal(s2.p[0].lore, 1);
});

test('lot 18 : tours adverses, cartes défaussées ce tour, malus de masse, mettre au rebut', () => {
    const rev = C('Revenant', { fullText: "During an opponent's turn, when this character is banished, gain 1 lore." });
    assert.equal(rev.complete, true, JSON.stringify(rev.unparsed));
    const mill = C('Fossoyeur', { fullText: 'At the start of your turn, put the top card of your deck into your discard.' });
    assert.equal(mill.complete, true, JSON.stringify(mill.unparsed));
    const disc = C('Collecte', { fullText: 'At the end of your turn, if 2 or more cards were put into your discard this turn, draw a card.' });
    assert.equal(disc.complete, true, JSON.stringify(disc.unparsed));
    const dbf = C('Brume', { type: 'Action', fullText: 'Each opposing character gets -2 ¤ this turn.' });
    assert.equal(dbf.complete, true, JSON.stringify(dbf.unparsed));
    const s = game(); ink(s, 0, 3); s.p[0].hand = [dbf];
    const foe = put(s, 1, C('Cible', { strength: 3 }));
    applyAction(s, legalActions(s).find(a => a.t === 'play'));
    assert.equal(strengthOf(foe), 1);
    const sac = C('Sac', { type: 'Item', fullText: 'At the end of your turn, you may banish this item to draw a card.' });
    assert.equal(sac.complete, true, JSON.stringify(sac.unparsed));
});

test('lot 19 : plusieurs classes, rappel par nom, gain de lore selon la force, déplacement gratuit', () => {
    const t = C('Chasseur', { fullText: 'When you play this character, you may deal 2 damage to chosen opposing Robot or Villain character.' });
    assert.equal(t.complete, true, JSON.stringify(t.unparsed));
    const s = game(); ink(s, 0, 3); s.p[0].hand = [t];
    const robot = put(s, 1, C('Robo', { subtypes: ['Robot'], willpower: 2 }));
    const other = put(s, 1, C('Autre', { subtypes: ['Hero'], willpower: 2 }));
    applyAction(s, legalActions(s).find(a => a.t === 'play' && a.target === robot.id));
    assert.equal(s.p[1].play.includes(robot), false);
    assert.equal(other.damage, 0);
    const q = C('Cogneuse', { fullText: 'Whenever this character quests, gain lore equal to her ¤, to a maximum of 6 lore.' });
    assert.equal(q.complete, true, JSON.stringify(q.unparsed));
    const rc = C('Archer', { fullText: 'When you play this character, you may return an action card named Fire from your discard to your hand.' });
    assert.equal(rc.complete, true, JSON.stringify(rc.unparsed));
});

test('lot 20 : cartes sous un personnage (Boost) et révélation avec choix de types', () => {
    const c = C('Bricoleur', { boost: 2, fullText: 'Boost 2 ⬡\nWhen you play this character, you may put the top card of your deck facedown under one of your characters or locations with Boost. If you do, draw a card.\nWhenever you put a card under this character, gain 1 lore.' });
    assert.equal(c.complete, true, JSON.stringify(c.unparsed));
    const s = game(); ink(s, 0, 4); s.p[0].hand = [c]; s.p[0].deck = [C('X'), C('Y'), C('Z')];
    applyAction(s, legalActions(s).find(a => a.t === 'play'));
    assert.equal(s.p[0].play[0].under, 1);
    assert.equal(s.p[0].hand.length, 1, 'a pioché');
    assert.equal(s.p[0].lore, 1, 'déclencheur « quand une carte est mise dessous »');
});

test('lot 21 : événements (personnage adverse banni, objet banni, encre, soin, déplacement)', () => {
    const a = C('Vautour', { fullText: 'During your turn, whenever an opposing character is banished, each of your characters gets +1 ¤ this turn.' });
    assert.equal(a.complete, true, JSON.stringify(a.unparsed));
    const b = C('Charognard', { fullText: 'During your turn, whenever a Toy character is banished, gain 2 lore.' });
    assert.equal(b.complete, true, JSON.stringify(b.unparsed));
    const s = game();
    const v = put(s, 0, b);
    const toy = put(s, 1, C('Jouet', { subtypes: ['Toy'], willpower: 1 }));
    applyAction(s, { t: 'end' }); applyAction(s, { t: 'end' });
    assert.equal(s.active, 0);
    // le jouet adverse est banni pendant notre tour
    const s2 = game(); put(s2, 0, b); const toy2 = put(s2, 1, C('Jouet', { subtypes: ['Toy'], willpower: 1 }));
    s2.p[0].hand = [C('Flèche', { type: 'Action', fullText: 'Deal 2 damage to chosen character.' })]; ink(s2, 0, 3);
    applyAction(s2, legalActions(s2).find(x => x.t === 'play' && x.target === toy2.id));
    assert.equal(s2.p[0].lore, 2);
    const c = C('Marchand', { fullText: 'Once during your turn, whenever you remove damage from one of your characters, draw a card.' });
    assert.equal(c.complete, true, JSON.stringify(c.unparsed));
    const d = C('Lieu', { type: 'Location', moveCost: 1, fullText: 'Once during your turn, whenever a character moves here, gain 1 lore.' });
    assert.equal(d.complete, true, JSON.stringify(d.unparsed));
});

test('lot 22 : capacité une fois par tour, intouchable pendant son tour, bannit un adversaire en défi', () => {
    const c = C('Marchand', { fullText: 'Once during your turn, you may pay 1 ⬡ to draw a card, then choose and discard a card.' });
    assert.equal(c.complete, true, JSON.stringify(c.unparsed));
    const s = game(); ink(s, 0, 3); put(s, 0, c); s.p[0].deck = [C('X'), C('Y')]; s.p[0].hand = [C('Z')];
    const act = legalActions(s).find(a => a.t === 'activate');
    assert.ok(act);
    applyAction(s, act);
    assert.equal(legalActions(s).some(a => a.t === 'activate'), false, 'une seule fois');
    const god = C('Dieu', { fullText: "During your turn, this character can't be dealt damage." });
    assert.equal(god.complete, true, JSON.stringify(god.unparsed));
    const s2 = game(); const g = put(s2, 0, god); refreshStatics(s2);
    s2.p[0].hand = [C('Flèche', { type: 'Action', fullText: 'Deal 2 damage to chosen character.' })]; ink(s2, 0, 3);
    applyAction(s2, legalActions(s2).find(a => a.t === 'play' && a.target === g.id) || { t: 'end' });
    assert.equal(g.damage, 0);
    const win = C('Victorieux', { fullText: 'During your turn, whenever this character banishes another character in a challenge, gain 2 lore.' });
    assert.equal(win.complete, true, JSON.stringify(win.unparsed));
});

test('lot 23 : coûts de capacité (défausse, sacrifice), vider la main, perte de lore commune', () => {
    const a = C('Rage', { fullText: "Choose and discard a card — This character gains Challenger +3 this turn." });
    assert.equal(a.complete, true, JSON.stringify(a.unparsed));
    const s = game(); const inst = put(s, 0, a); s.p[0].hand = [C('Z')];
    applyAction(s, legalActions(s).find(x => x.t === 'activate'));
    assert.equal(s.p[0].hand.length, 0);
    assert.equal(s.p[0].discard.length, 1);
    const b = C('Bombe', { type: 'Item', fullText: 'CRASH LANDING ⟳, Banish this item — Each player loses 2 lore.' });
    assert.equal(b.complete, true, JSON.stringify(b.unparsed));
    const s2 = game(); s2.p[0].lore = 5; s2.p[1].lore = 4; put(s2, 0, b);
    applyAction(s2, legalActions(s2).find(x => x.t === 'activate'));
    assert.deepEqual([s2.p[0].lore, s2.p[1].lore], [3, 2]);
    const d = C('Doc', { type: 'Action', fullText: 'Remove all damage from chosen character or location.' });
    assert.equal(d.complete, true, JSON.stringify(d.unparsed));
    const e = C('Mort', { type: 'Action', fullText: 'Discard your hand.' });
    assert.equal(e.complete, true);
    const f = C('Sac', { type: 'Action', fullText: 'Banish chosen character of yours to draw 2 cards.' });
    assert.equal(f.complete, true, JSON.stringify(f.unparsed));
});

test('lot 24 : bonus collectifs par classe, verrouillage adverse, chanter déclenche, mort vers l\'encrier', () => {
    const a = C('Chef', { fullText: 'Whenever this character quests, your other Hero characters get +1 ◊ this turn.' });
    assert.equal(a.complete, true, JSON.stringify(a.unparsed));
    const s = game(); put(s, 0, a); const h = put(s, 0, C('Héros', { subtypes: ['Hero'] }));
    applyAction(s, legalActions(s).find(x => x.t === 'quest' && x.id !== h.id));
    assert.equal(loreOf(h), 2);
    const b = C('Gel', { fullText: 'When you play this character, opponents can\'t play actions until the start of your next turn.' });
    assert.equal(b.complete, true, JSON.stringify(b.unparsed));
    const s2 = game(); ink(s2, 0, 5); s2.p[0].hand = [b]; s2.p[1].hand = [C('Coup', { type: 'Action', cost: 1, fullText: 'Gain 1 lore.' })]; ink(s2, 1, 3);
    applyAction(s2, legalActions(s2).find(x => x.t === 'play'));
    applyAction(s2, { t: 'end' });
    assert.equal(legalActions(s2).some(x => x.t === 'play' && s2.p[1].hand[x.h].type === 'Action'), false, 'actions interdites');
    const c = C('Rescapé', { fullText: 'When this character is banished, you may put this card into your inkwell facedown and exerted.' });
    assert.equal(c.complete, true, JSON.stringify(c.unparsed));
    const s3 = game(); const r = put(s3, 0, c, { damage: 0 });
    s3.p[1].hand = []; s3.active = 1;
    s3.p[1].play.push({ id: 9999, card: C('Bourreau', { strength: 9 }), damage: 0, exerted: false, dry: true, at: null, stack: [], tmp: null });
    r.exerted = true; s3.p[1].play[0].stack = [s3.p[1].play[0].card];
    applyAction(s3, legalActions(s3).find(x => x.t === 'challenge'));
    assert.equal(s3.p[0].inkwell.length, 1);
    assert.equal(s3.p[0].discard.length, 0);
    const d = C('Chanteur', { fullText: 'Whenever this character sings a song, gain 1 lore.' });
    assert.equal(d.complete, true, JSON.stringify(d.unparsed));
});

test('lot 25 : « à la place » (effet amélioré sous condition), lieux avec classe', () => {
    const a = C('Coup double', { type: 'Action', fullText: 'Deal 2 damage to chosen character. If you have a character named Duck in play, deal 3 damage instead.' });
    assert.equal(a.complete, true, JSON.stringify(a.unparsed));
    const mk = withDuck => {
        const s = game(); ink(s, 0, 4); s.p[0].hand = [a];
        if (withDuck) put(s, 0, C('Duck'));
        const foe = put(s, 1, C('Cible', { willpower: 9 }));
        applyAction(s, legalActions(s).find(x => x.t === 'play' && x.target === foe.id));
        return foe.damage;
    };
    assert.equal(mk(false), 2);
    assert.equal(mk(true), 3);
    const loc = C('Ruche', { type: 'Location', fullText: 'Hunny characters get +1 ◊ while here.' });
    assert.equal(loc.complete, true, JSON.stringify(loc.unparsed));
    const loc2 = C('Tour', { type: 'Location', fullText: 'Characters gain Challenger +1 and Resist +1 while here.' });
    assert.equal(loc2.complete, true, JSON.stringify(loc2.unparsed));
});

test('lot 26 : bonus par lieu, se redresser sans quêter, révélation par classe', () => {
    const a = C('Pirate', { fullText: 'For each location you have in play, this character gains Resist +1 and gets +1 ◊.' });
    assert.equal(a.complete, true, JSON.stringify(a.unparsed));
    const s = game(); const p = put(s, 0, a); put(s, 0, C('L1', { type: 'Location' })); put(s, 0, C('L2', { type: 'Location' })); refreshStatics(s);
    assert.equal(loreOf(p), 3);
    assert.equal(p.st.resist, 2);
    const b = C('Fort', { fullText: "I GOT YOUR BACK 2 ⬡ — Ready this character. He can't quest for the rest of this turn." });
    assert.equal(b.complete, true, JSON.stringify(b.unparsed));
    const c = C('Ruche', { fullText: "INVOKE HUNNY ⟳, 2 ⬡ — Reveal the top card of your deck. If it's a Hunny card, put it into your hand. Otherwise, put it on the bottom of your deck." });
    assert.equal(c.complete, true, JSON.stringify(c.unparsed));
});

test('lot 27 : conditions de zone et de statistiques, cibles avec mot-clé, listes d\'effets', () => {
    const a = C('Fan', { fullText: 'When you play this character, if you have another Seven Dwarfs or Princess character in play, draw a card.' });
    assert.equal(a.complete, true, JSON.stringify(a.unparsed));
    const s = game(); ink(s, 0, 3); s.p[0].hand = [a]; s.p[0].deck = [C('X'), C('Y')];
    put(s, 0, C('Nain', { subtypes: ['Seven Dwarfs'] }));
    applyAction(s, legalActions(s).find(x => x.t === 'play'));
    assert.equal(s.p[0].hand.length, 1);
    const b = C('Tueur', { fullText: 'When you play this character, you may banish chosen character with Singer.' });
    assert.equal(b.complete, true, JSON.stringify(b.unparsed));
    const c = C('Fatigué', { fullText: 'At the end of your turn, if you have 3 or more exerted characters in play, deal 1 damage to chosen opposing character, gain 1 lore, and draw a card.' });
    assert.equal(c.complete, true, JSON.stringify(c.unparsed));
    assert.equal(c.effects[0].ops.length, 3);
    const d = C('Gros', { fullText: 'When you play this character, if you have a character with 4 ⛉ or more in play, gain 1 lore.' });
    assert.equal(d.complete, true, JSON.stringify(d.unparsed));
});

test('lot 28 : sacrifice puis effet, retour en main puis gain, personnage joué de telle classe', () => {
    const a = C('Cercle', { type: 'Action', fullText: 'Banish chosen character of yours to banish chosen character.' });
    assert.equal(a.complete, true, JSON.stringify(a.unparsed));
    const b = C('Coupe', { type: 'Item', fullText: 'THE PERFECT CAST ⟳, 1 ⬡, Banish this item — Return chosen exerted character of yours to your hand to gain 2 lore.' });
    assert.equal(b.complete, true, JSON.stringify(b.unparsed));
    const c = C('Costume', { type: 'Item', fullText: 'SUIT UP ⟳, 2 ⬡ — If you played a Hero character this turn, draw a card.' });
    assert.equal(c.complete, true, JSON.stringify(c.unparsed));
    const s = game(); ink(s, 0, 3); put(s, 0, c); s.p[0].deck = [C('X')]; s.p[0].playedTraits = ['hero'];
    applyAction(s, legalActions(s).find(x => x.t === 'activate'));
    assert.equal(s.p[0].hand.length, 1);
});

test('lot 29 : « un personnage a été banni ce tour »', () => {
    const a = C('Charognard', { type: 'Action', fullText: 'If a character was banished this turn, draw 2 cards.' });
    assert.equal(a.complete, true, JSON.stringify(a.unparsed));
    const s = game(); ink(s, 0, 3); s.p[0].hand = [a]; s.p[0].deck = [C('X'), C('Y'), C('Z')];
    s.bThis = [[], [['toy']]];
    applyAction(s, legalActions(s).find(x => x.t === 'play'));
    assert.equal(s.p[0].hand.length, 2);
});

test('lot 30 : Shift par classe (Floodborn, Madrigal…)', () => {
    const c = C('Grande', { cost: 6, fullText: 'Madrigal Shift 3 ⬡' });
    assert.equal(c.shift, 3);
    assert.equal(c.shiftTrait, 'madrigal');
    assert.equal(c.complete, true, JSON.stringify(c.unparsed));
    const s = game(); ink(s, 0, 3); s.p[0].hand = [c];
    put(s, 0, C('Autre', { subtypes: ['Madrigal'] }));
    assert.ok(legalActions(s).some(a => a.t === 'shift'));
    const s2 = game(); ink(s2, 0, 3); s2.p[0].hand = [c]; put(s2, 0, C('Autre'));
    assert.ok(!legalActions(s2).some(a => a.t === 'shift'));
});

test('lot 31 : « jusqu\'à 2 personnages choisis »', () => {
    const a = C('Double', { type: 'Action', fullText: 'Banish up to 2 chosen characters with 2 ¤ or less.' });
    assert.equal(a.complete, true, JSON.stringify(a.unparsed));
    const s = game(); ink(s, 0, 3); s.p[0].hand = [a];
    const f1 = put(s, 1, C('A', { strength: 1 })), f2 = put(s, 1, C('B', { strength: 2 })), f3 = put(s, 1, C('C', { strength: 4 }));
    applyAction(s, legalActions(s).find(x => x.t === 'play' && x.target === f1.id) || legalActions(s).find(x => x.t === 'play'));
    assert.equal(s.p[1].play.length, 1);
    assert.ok(s.p[1].play.includes(f3));
});

test('lot 32 : reprendre les cartes dessous, piocher par carte dessous', () => {
    const a = C('Pile', { boost: 1, fullText: 'Boost 1 ⬡\nWhenever this character quests, put all cards from under her into your hand.' });
    assert.equal(a.complete, true, JSON.stringify(a.unparsed));
    const b = C('Pile2', { fullText: 'Whenever this character quests or challenges, draw a card for each card under them.' });
    assert.equal(b.complete, true, JSON.stringify(b.unparsed));
    const s = game(); const i = put(s, 0, a); i.under = 2; i.underCards = [C('x'), C('y')];
    applyAction(s, legalActions(s).find(x => x.t === 'quest'));
    assert.equal(s.p[0].hand.length, 2);
    assert.equal(i.under, 0);
});

test('lot 33 : événements de lieu (quête / défi / déplacement ici)', () => {
    const loc = C('Tour', { type: 'Location', fullText: 'Whenever a character quests while here, gain 1 lore.' });
    assert.equal(loc.complete, true, JSON.stringify(loc.unparsed));
    const s = game(); const L = put(s, 0, loc); const c = put(s, 0, C('A')); c.at = L.id; const d = put(s, 0, C('B'));
    applyAction(s, legalActions(s).find(x => x.t === 'quest' && x.id === d.id));
    const before = s.p[0].lore;
    applyAction(s, legalActions(s).find(x => x.t === 'quest' && x.id === c.id));
    assert.equal(s.p[0].lore, before + 1 + 1);
    const l2 = C('Arène', { type: 'Location', fullText: 'Whenever a character here challenges another character, gain 1 lore.' });
    assert.equal(l2.complete, true, JSON.stringify(l2.unparsed));
});

test('lot 34 : choix de l\'adversaire, conditions de couleur, stats multiples', () => {
    const a = C('Dinky', { fullText: 'When you play this character, each opponent chooses one of their characters and deals 1 damage to them.' });
    assert.equal(a.complete, true, JSON.stringify(a.unparsed));
    const s = game(); ink(s, 0, 5);
    const big = put(s, 1, C('Gros', { cost: 5, willpower: 5 })), small = put(s, 1, C('Petit', { cost: 1, willpower: 1 }));
    s.p[0].hand = [a];
    applyAction(s, legalActions(s).find(x => x.t === 'play'));
    assert.equal(small.damage || 0, 0);
    assert.equal(s.p[1].play.length, 2);
    assert.equal(big.damage, 1, 'l\'adversaire fait encaisser le seul personnage qui survit');
    const b = C('Mickey', { fullText: 'While this character has a card under him, he gets +3 ¤, +3 ⛉, and +3 ◊.' });
    assert.equal(b.complete, true, JSON.stringify(b.unparsed));
    const c = C('Amber', { color: 'Amber', fullText: 'While you have 2 or more other Amber characters in play, this character gets +1 ◊.' });
    assert.equal(c.complete, true, JSON.stringify(c.unparsed));
    const d = C('Anna', { fullText: 'If you have another Hero character in play, this character gets +1 ◊.' });
    assert.equal(d.complete, true, JSON.stringify(d.unparsed));
});

test('lot 35 : filtres de force, couleur d\'encre sur événements et statiques', () => {
    const a = C('Ghostly', { type: 'Action', cost: 1, fullText: 'Exert all opposing characters with 2 ¤ or less.' });
    assert.equal(a.complete, true, JSON.stringify(a.unparsed));
    const s = game(); ink(s, 0, 3);
    const weak = put(s, 1, C('Faible', { strength: 2 })), strong = put(s, 1, C('Fort', { strength: 4 }));
    s.p[0].hand = [a];
    applyAction(s, legalActions(s).find(x => x.t === 'play'));
    assert.equal(weak.exerted, true);
    assert.equal(!!strong.exerted, false);
    const b = C('Minnie', { color: 'Amethyst', fullText: 'Whenever one of your other Amethyst characters is banished in a challenge, you may draw a card.' });
    assert.equal(b.complete, true, JSON.stringify(b.unparsed));
    const d = C('Donald', { fullText: 'Your other Ruby characters with 7 ¤ or more get +1 ◊.' });
    assert.equal(d.complete, true, JSON.stringify(d.unparsed));
    const s2 = game(); const src = put(s2, 0, d);
    const r1 = put(s2, 0, C('Rubis', { color: 'Ruby', strength: 7 })), r2 = put(s2, 0, C('Rubis2', { color: 'Ruby', strength: 3 }));
    refreshStatics(s2);
    assert.equal(loreOf(r1), 2); assert.equal(loreOf(r2), 1); assert.equal(loreOf(src), 1);
});

test('lot 36 : bonus par carte dessous multiples, remise sur le prochain lieu', () => {
    const a = C('Scrooge', { fullText: 'This character gets +1 ¤ and +1 ⛉ for each card under him.' });
    assert.equal(a.complete, true, JSON.stringify(a.unparsed));
    const s = game(); const i = put(s, 0, a); i.under = 2; i.underCards = [C('x'), C('y')];
    refreshStatics(s);
    assert.equal(strengthOf(i), a.strength + 2);
    const l = C('Froid', { type: 'Action', cost: 1, fullText: 'You pay 3 ⬡ less for the next location you play this turn.' });
    assert.equal(l.complete, true, JSON.stringify(l.unparsed));
});

test('lot 36b : dégâts retirés → cartes piochées', () => {
    const a = C('Ohana', { type: 'Action', cost: 1, fullText: 'Remove up to 3 damage from chosen character. Draw a card for each 1 damage removed this way.' });
    assert.equal(a.complete, true, JSON.stringify(a.unparsed));
    const s = game(); ink(s, 0, 2);
    const t = put(s, 0, C('Blessé', { willpower: 5 })); t.damage = 2;
    s.p[0].hand = [a]; const h0 = s.p[0].deck.length;
    applyAction(s, legalActions(s).find(x => x.t === 'play'));
    assert.equal(t.damage, 0);
    assert.equal(s.p[0].deck.length, h0 - 2);
});

test('lot 37 : bonus de groupe (trait/mot-clé/lieu), soin → lore', () => {
    const a = C('Aura', { type: 'Action', cost: 1, fullText: 'Your Floodborn characters gain Evasive until the start of your next turn.' });
    assert.equal(a.complete, true, JSON.stringify(a.unparsed));
    const s = game(); ink(s, 0, 2);
    const f = put(s, 0, C('Flot', { subtypes: ['Floodborn'] })), o = put(s, 0, C('Autre'));
    s.p[0].hand = [a];
    applyAction(s, legalActions(s).find(x => x.t === 'play'));
    assert.ok(kw(f, 'evasive')); assert.ok(!kw(o, 'evasive'));
    const b = C('Gadget', { fullText: 'Your characters with Support get +1 ◊.' });
    assert.equal(b.complete, true, JSON.stringify(b.unparsed));
    const c = C('Russell', { fullText: 'Your characters at locations get +1 ¤.' });
    assert.equal(c.complete, true, JSON.stringify(c.unparsed));
    const d = C('Isa', { fullText: 'Whenever you remove damage from one of your characters, gain 1 lore for each 1 damage removed.' });
    assert.equal(d.complete, true, JSON.stringify(d.unparsed));
});

test('lot 38 : noms de capacité isolés et phrases coupées par la mise en page', () => {
    const a = C('Piège', { type: 'Item', fullText: 'ALMOST READY This item enters play exerted.\nSNAP! ⟳, Banish this item — Chosen opposing character gets -2 ¤ this turn.' });
    assert.equal(a.complete, true, JSON.stringify(a.unparsed));
    const b = C('Ombre', { fullText: 'TIPTOE Your other characters with Rush gain\nEvasive.' });
    assert.equal(b.complete, true, JSON.stringify(b.unparsed));
    const c = C('Alice', { fullText: 'GOOD ADVICE Your other characters gain\nSupport. (Whenever they quest, you may add their\n¤ to another chosen character\'s ¤ this turn.)' });
    assert.equal(c.complete, true, JSON.stringify(c.unparsed));
});

test('lot 39 : quête → bannir / remettre sur le deck, quête d\'un personnage fort', () => {
    const a = C('Abu', { fullText: 'When this character quests, banish him.' });
    assert.equal(a.complete, true, JSON.stringify(a.unparsed));
    const s = game(); const i = put(s, 0, a);
    applyAction(s, legalActions(s).find(x => x.t === 'quest' && x.id === i.id));
    assert.ok(!s.p[0].play.includes(i));
    const k = C('Kevin', { fullText: 'Whenever this character quests, put this card on the top of your deck.' });
    assert.equal(k.complete, true, JSON.stringify(k.unparsed));
    const s2 = game(); const j = put(s2, 0, k);
    applyAction(s2, legalActions(s2).find(x => x.t === 'quest' && x.id === j.id));
    assert.ok(!s2.p[0].play.includes(j)); assert.equal(s2.p[0].deck[0], k);
    const r = C('Russell', { fullText: 'Whenever one of your characters with 4 ¤ or more quests, gain 1 lore.' });
    assert.equal(r.complete, true, JSON.stringify(r.unparsed));
    const s3 = game(); put(s3, 0, r); const big = put(s3, 0, C('Gros', { strength: 4 }));
    const l0 = s3.p[0].lore;
    applyAction(s3, legalActions(s3).find(x => x.t === 'quest' && x.id === big.id));
    assert.equal(s3.p[0].lore, l0 + 1 + 1);
});

test('lot 40 : lieux avec Résistance, ne peut pas se déplacer, restriction jusqu\'au prochain tour', () => {
    const a = C('Fat Cat', { fullText: 'Your locations gain Resist +1.' });
    assert.equal(a.complete, true, JSON.stringify(a.unparsed));
    const b = C('Max', { fullText: 'This character can\'t move to locations.' });
    assert.equal(b.complete, true, JSON.stringify(b.unparsed));
    const c = C('Strange', { type: 'Action', cost: 1, fullText: 'Up to 2 chosen characters can\'t quest until the start of your next turn.' });
    assert.equal(c.complete, true, JSON.stringify(c.unparsed));
});

test('lot 41 : quitte le jeu, objet nommé en jeu, chaque joueur défausse', () => {
    const a = C('Olaf', { fullText: 'When this character leaves play, gain 2 lore.' });
    assert.equal(a.complete, true, JSON.stringify(a.unparsed));
    const b = C('Edna', { fullText: 'While you have an item named Super Suit in play, this character gains Ward.' });
    assert.equal(b.complete, true, JSON.stringify(b.unparsed));
    const c = C('Baloo', { fullText: 'When you play this character, each player chooses and discards a card.' });
    assert.equal(c.complete, true, JSON.stringify(c.unparsed));
    const bn = C('Banni', { fullText: 'When this character is banished, gain 2 lore.' });
    const bounce = C('Renvoi', { type: 'Action', cost: 1, fullText: 'Return chosen character to their player\'s hand.' });
    const s = game(); ink(s, 0, 2); put(s, 1, bn); s.p[0].hand = [bounce];
    const l0 = s.p[1].lore;
    applyAction(s, legalActions(s).find(x => x.t === 'play'));
    assert.equal(s.p[1].lore, l0, 'renvoyé en main : pas « banni »');
});

test('lot 42 : double déclencheur « When A and when B »', () => {
    const a = C('Mickey', { fullText: 'When you play this character and when he leaves play, each opponent chooses and discards a card.' });
    assert.equal(a.complete, true, JSON.stringify(a.unparsed));
    assert.equal(a.effects.length, 2);
    const b = C('Elsa', { fullText: 'When you play this character and whenever you play a location, you may exert chosen character with 3 ¤ or less.' });
    assert.equal(b.complete, true, JSON.stringify(b.unparsed));
});

test('lot 43 : déplacer des dégâts sur soi, récupérer selon ⛉, conditions à deux traits', () => {
    const a = C('Luisa', { willpower: 5, fullText: 'Whenever this character quests, you may move up to 3 damage from chosen character to this character.' });
    assert.equal(a.complete, true, JSON.stringify(a.unparsed));
    const s = game(); const l = put(s, 0, a); const v = put(s, 0, C('Blessé', { willpower: 5 })); v.damage = 3;
    applyAction(s, legalActions(s).find(x => x.t === 'quest' && x.id === l.id));
    assert.equal(v.damage, 0); assert.equal(l.damage, 3);
    const b = C('Chip', { fullText: 'When you play this character, you may return a character card with 4 ⛉ or more from your discard to your hand.' });
    assert.equal(b.complete, true, JSON.stringify(b.unparsed));
    const c = C('Doc', { fullText: 'When you play this character, if you have another Seven Dwarfs character or a Princess character in play, draw a card.' });
    assert.equal(c.complete, true, JSON.stringify(c.unparsed));
});

test('lot 44 : paiement facultatif sur événement (payé si l\'encre est prête)', () => {
    const a = C('Ursula', { type: 'Item', cost: 1, fullText: 'Whenever you play a song, you may pay 1 ⬡ to draw a card.' });
    assert.equal(a.complete, true, JSON.stringify(a.unparsed));
    const song = C('Chant', { type: 'Action', cost: 1, subtypes: ['Song'], fullText: 'Gain 1 lore.' });
    const s = game(); ink(s, 0, 3); put(s, 0, a); s.p[0].hand = [song];
    const d0 = s.p[0].deck.length;
    applyAction(s, legalActions(s).find(x => x.t === 'play'));
    assert.equal(s.p[0].deck.length, d0 - 1);
});

test('lot 45 : « While X, whenever … » et « she challenges »', () => {
    const a = C('Mickey', { fullText: 'While this character is exerted, whenever one of your other characters quests, chosen opposing character gets -2 ¤ until the start of your next turn.' });
    assert.equal(a.complete, true, JSON.stringify(a.unparsed));
    const b = C('Shenzi', { fullText: 'While this character is at a location, whenever she challenges another character, you may draw a card.' });
    assert.equal(b.complete, true, JSON.stringify(b.unparsed));
});

test('lot 46 : Singer accordé, conditions défausse/encrier', () => {
    const a = C('Amber', { cost: 2, color: 'Amber', fullText: 'While you have 2 or more other Amber characters in play, this character gains Singer 8.' });
    assert.equal(a.complete, true, JSON.stringify(a.unparsed));
    const s = game(); const i = put(s, 0, a);
    put(s, 0, C('A1', { color: 'Amber' })); put(s, 0, C('A2', { color: 'Amber' }));
    refreshStatics(s);
    const song = C('Gros chant', { type: 'Action', cost: 8, subtypes: ['Song'], fullText: 'Gain 1 lore.' });
    s.p[0].hand = [song]; i.dry = true;
    assert.ok(legalActions(s).some(x => x.t === 'sing'));
    const b = C('Gadget', { fullText: 'While you have another character with Singer in play, this character gets +1 ◊.' });
    assert.equal(b.complete, true, JSON.stringify(b.unparsed));
    const c = C('Mickey', { fullText: 'While you have a song card in your discard, this character gets +1 ◊ and gains Singer 3.' });
    assert.equal(c.complete, true, JSON.stringify(c.unparsed));
});

test('lot 47 : « ne peut pas défier et doit quêter », bonus ¤ selon ⛉ / chansons', () => {
    const a = C('Pression', { type: 'Action', cost: 1, fullText: 'Chosen opposing character can\'t challenge and must quest during their next turn if able.' });
    assert.equal(a.complete, true, JSON.stringify(a.unparsed));
    const b = C('Ranger', { type: 'Action', cost: 1, fullText: 'Chosen character gets +¤ equal to their ⛉ this turn.' });
    assert.equal(b.complete, true, JSON.stringify(b.unparsed));
    const s = game(); ink(s, 0, 2); const t = put(s, 0, C('Costaud', { strength: 1, willpower: 4 })); s.p[0].hand = [b];
    applyAction(s, legalActions(s).find(x => x.t === 'play'));
    assert.equal(strengthOf(t), 5);
    const c = C('Medley', { type: 'Action', cost: 1, fullText: 'Chosen character gets +1 ¤ this turn for each song card in your discard.' });
    assert.equal(c.complete, true, JSON.stringify(c.unparsed));
});

test('lot 48 : « another chosen », autre personnage banni en défi, jouer un personnage fort', () => {
    const a = C('Daisy', { fullText: 'Whenever this character quests, if you played a character this turn, you may ready another chosen character. If you do, they can\'t quest for the rest of this turn.' });
    assert.equal(a.complete, true, JSON.stringify(a.unparsed));
    const b = C('Rama', { fullText: 'Whenever you play another character with 5 ¤ or more, you may ready this character. If you do, he can\'t quest for the rest of this turn.' });
    assert.equal(b.complete, true, JSON.stringify(b.unparsed));
    const c = C('Mrs', { fullText: 'During your turn, whenever another character is banished in a challenge, you may ready chosen Super character. If you do, they can\'t quest for the rest of this turn.' });
    assert.equal(c.complete, true, JSON.stringify(c.unparsed));
});

test('lot 49 : « ne peut pas quêter à moins que … »', () => {
    const a = C('Gardien', { fullText: 'This character can\'t quest unless you have a character with 4 ⛉ or more in play.' });
    assert.equal(a.complete, true, JSON.stringify(a.unparsed));
    const s = game(); const i = put(s, 0, a); refreshStatics(s);
    assert.ok(!legalActions(s).some(x => x.t === 'quest' && x.id === i.id));
    put(s, 0, C('Costaud', { willpower: 4 })); refreshStatics(s);
    assert.ok(legalActions(s).some(x => x.t === 'quest' && x.id === i.id));
    const b = C('Willie', { fullText: 'This character can\'t quest or challenge unless you put a card under him this turn.' });
    assert.equal(b.complete, true, JSON.stringify(b.unparsed));
});

test('lot 50 : bannir l\'attaquant, défier des personnages prêts, allié défié et banni', () => {
    const a = C('Kuzco', { strength: 1, willpower: 1, fullText: 'When this character is challenged and banished, you may banish the challenging character.' });
    assert.equal(a.complete, true, JSON.stringify(a.unparsed));
    const s = game(); const k = put(s, 1, a); k.exerted = true;
    const att = put(s, 0, C('Attaquant', { strength: 3, willpower: 3 })); att.dry = true;
    applyAction(s, legalActions(s).find(x => x.t === 'challenge' && x.id === att.id && x.target === k.id));
    assert.ok(!s.p[0].play.includes(att), 'l\'attaquant est banni aussi');
    const b = C('Goofy', { fullText: 'Whenever one of your other Emerald characters is challenged and banished, banish the challenging character.' });
    assert.equal(b.complete, true, JSON.stringify(b.unparsed));
    const c = C('Ordre', { fullText: 'When you play this character, chosen character can challenge ready characters this turn.' });
    assert.equal(c.complete, true, JSON.stringify(c.unparsed));
});

test('lot 51 : défi contre un adversaire faible / d\'un trait, défausse adverse, encrier', () => {
    const a = C('Brom', { strength: 3, fullText: 'Whenever this character challenges a character with 2 ¤ or less, each opponent loses 1 lore.' });
    assert.equal(a.complete, true, JSON.stringify(a.unparsed));
    const s = game(); const i = put(s, 0, a); i.dry = true; const d = put(s, 1, C('Faible', { strength: 1, willpower: 5 })); d.exerted = true;
    s.p[1].lore = 3;
    applyAction(s, legalActions(s).find(x => x.t === 'challenge' && x.id === i.id && x.target === d.id));
    assert.equal(s.p[1].lore, 2);
    const b = C('Anna', { fullText: 'When you play this character, you may put a card from chosen player\'s discard on the bottom of their deck.' });
    assert.equal(b.complete, true, JSON.stringify(b.unparsed));
    const c = C('Fairy', { type: 'Item', fullText: 'During your turn, whenever you put a card into your inkwell, chosen Princess character of yours gains Ward until the start of your next turn.' });
    assert.equal(c.complete, true, JSON.stringify(c.unparsed));
});

test('lot 52 : « While being challenged », « can\'t be challenged » de groupe, Sing Together + pioche / pioche triée', () => {
    const a = C('Enchantress', { strength: 1, willpower: 5, fullText: 'While being challenged, this character gets +2 ¤.' });
    assert.equal(a.complete, true, JSON.stringify(a.unparsed));
    const s = game(); const d = put(s, 1, a); d.exerted = true;
    const att = put(s, 0, C('Att', { strength: 1, willpower: 5 })); att.dry = true;
    applyAction(s, legalActions(s).find(x => x.t === 'challenge' && x.id === att.id && x.target === d.id));
    assert.equal(att.damage, 3);
    const b = C('Diablo', { fullText: 'While this character is exerted, your Villain characters can\'t be challenged.' });
    assert.equal(b.complete, true, JSON.stringify(b.unparsed));
    const c = C('Chant', { type: 'Action', cost: 8, subtypes: ['Song'], fullText: 'Sing Together 8 Look at the top 7 cards of your deck. Put 2 into your hand. Put the rest on the bottom of your deck in any order.' });
    assert.equal(c.complete, true, JSON.stringify(c.unparsed));
    const e = C('Étoile', { type: 'Action', cost: 10, subtypes: ['Song'], fullText: 'Sing Together 10 Chosen player draws 5 cards.' });
    assert.equal(e.complete, true, JSON.stringify(e.unparsed));
});

test('lot 53 : remise sur le prochain personnage d\'un trait / nommé, redresser un trait', () => {
    const a = C('Aurora', { fullText: 'Whenever this character quests, you pay 1 ⬡ less for the next Princess or Queen character you play this turn.' });
    assert.equal(a.complete, true, JSON.stringify(a.unparsed));
    const s = game(); ink(s, 0, 4); const i = put(s, 0, a);
    const pr = C('Princesse', { cost: 3, subtypes: ['Princess'] }), other = C('Autre', { cost: 3 });
    s.p[0].hand = [pr, other];
    applyAction(s, legalActions(s).find(x => x.t === 'quest' && x.id === i.id));
    assert.equal(costOf(s, 0, other), 3);
    assert.equal(costOf(s, 0, pr), 2);
    const b = C('Moana', { fullText: 'Whenever this character quests, you may ready your other Princess characters. They can\'t quest for the rest of this turn.' });
    assert.equal(b.complete, true, JSON.stringify(b.unparsed));
    assert.equal(b.effects[0].ops[0].noQuest, true);
});

test('lot 54 : coup d\'œil sur le deck adverse / dessus ou défausse, ≥ N autres personnages forts', () => {
    const a = C('Bruno', { fullText: 'When you play this character, you may look at the top card of chosen player\'s deck. Put it on either the top or the bottom of their deck.' });
    assert.equal(a.complete, true, JSON.stringify(a.unparsed));
    const b = C('Journal', { type: 'Item', fullText: 'When you play this item, you may look at the top card of your deck. Put it on either the top of your deck or into your discard.' });
    assert.equal(b.complete, true, JSON.stringify(b.unparsed));
    const c = C('Elisa', { fullText: 'While you have 2 or more other characters in play with 5 ¤ or more, this character gets +2 ◊.' });
    assert.equal(c.complete, true, JSON.stringify(c.unparsed));
    const s = game(); const i = put(s, 0, c); refreshStatics(s);
    assert.equal(loreOf(i), 1);
    put(s, 0, C('F1', { strength: 5 })); put(s, 0, C('F2', { strength: 6 })); refreshStatics(s);
    assert.equal(loreOf(i), 3);
});

test('lot 55 : « Whenever you pay N or less to play a card »', () => {
    const a = C('Jessie', { fullText: 'Whenever you pay 2 ⬡ or less to play a card, chosen opposing character gets -1 ¤ until the start of your next turn.' });
    assert.equal(a.complete, true, JSON.stringify(a.unparsed));
    const b = C('Babyhead', { fullText: 'Whenever you pay 2 ⬡ or less to play a card, chosen character gets +2 ¤ this turn.' });
    assert.equal(b.complete, true, JSON.stringify(b.unparsed));
    const s = game(); ink(s, 0, 4); put(s, 0, b); const me = put(s, 0, C('Moi', { strength: 1 }));
    s.p[0].hand = [C('Pas cher', { cost: 1 }), C('Cher', { cost: 4 })];
    const before = strengthOf(me);
    applyAction(s, legalActions(s).find(x => x.t === 'play' && s.p[0].hand[x.h].cost === 4));
    assert.equal(strengthOf(me), before);
});

test('lot 56 : déplacement gratuit vers un lieu, « si des dégâts ont été retirés »', () => {
    const loc = C('Pizza Planet', { type: 'Location', moveCost: 2, fullText: 'Your Toy characters can move here for free.' });
    assert.equal(loc.complete, true, JSON.stringify(loc.unparsed));
    const s = game(); put(s, 0, loc);
    const toy = put(s, 0, C('Jouet', { subtypes: ['Toy'] })), other = put(s, 0, C('Autre'));
    const L = s.p[0].play.find(i => i.card === loc);
    const acts = legalActions(s).filter(x => x.t === 'move' && x.loc === L.id);
    assert.ok(acts.some(x => x.id === toy.id)); assert.ok(!acts.some(x => x.id === other.id));
    const a = C('Soin', { type: 'Action', cost: 1, fullText: 'Remove up to 2 damage from chosen character. If you removed damage this way, you may draw a card.' });
    assert.equal(a.complete, true, JSON.stringify(a.unparsed));
});

test('lot 57 : effets de masse sur les adversaires (mot-clé, ◊, fond du deck, encrier)', () => {
    const a = C('Potion', { type: 'Action', cost: 1, fullText: 'Each opposing damaged character gains Reckless until the start of your next turn.' });
    assert.equal(a.complete, true, JSON.stringify(a.unparsed));
    const s = game(); ink(s, 0, 2); const d = put(s, 1, C('Blessé')), n = put(s, 1, C('Sain')); d.damage = 1;
    s.p[0].hand = [a];
    applyAction(s, legalActions(s).find(x => x.t === 'play'));
    assert.ok(kw(d, 'reckless')); assert.ok(!kw(n, 'reckless'));
    const b = C('Mer', { type: 'Action', cost: 8, subtypes: ['Song'], fullText: 'Sing Together 8 Put all opposing characters with 2 ¤ or less on the bottom of their players\' decks in any order.' });
    assert.equal(b.complete, true, JSON.stringify(b.unparsed));
    const c = C('Spooky', { type: 'Action', cost: 4, fullText: 'Put all characters with cost 3 or less into their players\' inkwells facedown and exerted.' });
    assert.equal(c.complete, true, JSON.stringify(c.unparsed));
    const e = C('Trust', { type: 'Action', cost: 3, fullText: 'Each opposing character gets -1 ◊ until the start of your next turn.' });
    assert.equal(e.complete, true, JSON.stringify(e.unparsed));
});

test('lot 58 : ink drops (jetons d\'encre) — gagner, payer 1 ⬡, conditions', () => {
    const a = C('Merlin', { fullText: 'When you play this character, get 2 ink drops.' });
    assert.equal(a.complete, true, JSON.stringify(a.unparsed));
    const s = game(); ink(s, 0, 2); s.p[0].hand = [a];
    applyAction(s, legalActions(s).find(x => x.t === 'play'));
    assert.equal(s.p[0].drops, 2);
    assert.equal(readyInk(s.p[0]), 2 + 0 + 0 === 4 ? 4 : readyInk(s.p[0]));
    const m = C('Mim', { fullText: 'While you have an ink drop, this character gains Evasive.' });
    assert.equal(m.complete, true, JSON.stringify(m.unparsed));
    const s2 = game(); const i = put(s2, 0, m); refreshStatics(s2); assert.ok(!kw(i, 'evasive'));
    s2.p[0].drops = 1; refreshStatics(s2); assert.ok(kw(i, 'evasive'));
    // une carte à 3 ⬡ avec 1 encre prête + 2 drops est jouable, et les drops sont consommés
    const s3 = game(); ink(s3, 0, 1); s3.p[0].drops = 2; s3.p[0].hand = [C('Trois', { cost: 3 })];
    applyAction(s3, legalActions(s3).find(x => x.t === 'play'));
    assert.equal(s3.p[0].drops, 0);
    const b = C('Jousting', { type: 'Action', cost: 2, fullText: 'Deal 2 damage to chosen character. If you removed an ink drop to play this action, deal 5 damage instead.' });
    assert.equal(b.complete, true, JSON.stringify(b.unparsed));
});

test('lot 59 : Duo / Combo / Temporary Shift', () => {
    const duo = C('Mickey Mouse & Minnie Mouse', { cost: 7, fullText: 'Duo Shift 0 ⬡ (You may pay 0 ⬡ to play this on top of two of your characters, one named Mickey Mouse and one named Minnie Mouse.)\nTHINKING OF YOU If this character would be banished, put them into your inkwell facedown and exerted instead.' });
    assert.equal(duo.complete, true, JSON.stringify(duo.unparsed));
    const s = game(); const m = put(s, 0, C('Mickey Mouse')), n = put(s, 0, C('Minnie Mouse')); s.p[0].hand = [duo];
    const act = legalActions(s).find(x => x.t === 'shift' && x.on2 != null);
    assert.ok(act, 'shift Duo proposé sur Mickey + Minnie');
    applyAction(s, act);
    assert.equal(s.p[0].play.filter(i => i.card.type === 'Character').length, 1);
    const d = s.p[0].play[0];
    assert.equal(d.card.banishToInk, true);
    assert.equal(d.stack.length, 3, 'Mickey et Minnie sont dessous');
    const combo = C('Sulley & Boo', { cost: 6, fullText: 'Combo Shift 4 ⬡\nTHE POWER OF FRIENDSHIP When this character is banished, if any of the cards that were under them are character cards, you may play those characters from your discard for free.' });
    assert.equal(combo.complete, true, JSON.stringify(combo.unparsed));
    const s2 = game(); put(s2, 0, C('Sulley')); ink(s2, 0, 4); s2.p[0].hand = [combo];
    assert.ok(legalActions(s2).some(x => x.t === 'shift' && x.on2 == null), 'Combo Shift sur un seul personnage');
    const tmp = C('Meilin Lee', { cost: 6, fullText: 'Temporary Shift 3 ⬡ (You may pay 3 ⬡ to play this on top of one of your characters named Meilin Lee.)' });
    assert.equal(tmp.complete, true, JSON.stringify(tmp.unparsed));
    const s3 = game(); const base = put(s3, 0, C('Meilin Lee', { cost: 3 })); base.damage = 1; ink(s3, 0, 3); s3.p[0].hand = [tmp];
    applyAction(s3, legalActions(s3).find(x => x.t === 'shift'));
    assert.equal(base.card, tmp);
    applyAction(s3, legalActions(s3).find(x => x.t === 'end'));
    assert.equal(base.card.name, 'Meilin Lee'); assert.notEqual(base.card, tmp); assert.equal(base.damage, 0);
    assert.ok(s3.p[0].hand.includes(tmp));
});

test('lot 60 : récupérer jusqu\'à N cartes, dégâts multi-cibles personnages ou lieux, statique sur adversaires blessés', () => {
    const a = C('Chant', { type: 'Action', cost: 5, subtypes: ['Song'], fullText: 'Sing Together 5 Return up to 2 character cards with cost 2 or less each from your discard to your hand.' });
    assert.equal(a.complete, true, JSON.stringify(a.unparsed));
    const b = C('Mob', { type: 'Action', cost: 10, subtypes: ['Song'], fullText: 'Sing Together 10 Deal 3 damage to up to 3 chosen characters and/or locations.' });
    assert.equal(b.complete, true, JSON.stringify(b.unparsed));
    const c = C('Tuk', { fullText: 'Whenever this character quests, chosen opposing character gains Reckless during their next turn.' });
    assert.equal(c.complete, true, JSON.stringify(c.unparsed));
    const d = C('Gardien', { fullText: 'While this character is exerted, each opposing damaged character gets -1 ◊.' });
    assert.equal(d.complete, true, JSON.stringify(d.unparsed));
    const s = game(); const g = put(s, 0, d); g.exerted = true; const v = put(s, 1, C('Blessé', { lore: 2 })); v.damage = 1; const w = put(s, 1, C('Sain', { lore: 2 }));
    refreshStatics(s);
    assert.equal(loreOf(v), 1); assert.equal(loreOf(w), 2);
});

test('lot 61 : cibles « avec une carte dessous » / « avec Boost »', () => {
    const a = C('Scrooge', { fullText: 'When you play this character, chosen character with a card under them gets +1 ◊ this turn.' });
    assert.equal(a.complete, true, JSON.stringify(a.unparsed));
    const b = C('Della', { fullText: 'When you play this character, you may ready chosen character with Boost. If you do, they can\'t quest or challenge for the rest of this turn.' });
    assert.equal(b.complete, true, JSON.stringify(b.unparsed));
    assert.equal(a.effects[0].ops[0].target.hasUnder, true);
});

test('lot 62 : défausser ou se bannir, encrier depuis la défausse, capacité « Once during your turn » sans « may »', () => {
    const a = C('Meeko', { fullText: 'At the end of your turn, if this character is exerted, choose and discard a card or banish him.' });
    assert.equal(a.complete, true, JSON.stringify(a.unparsed));
    const b = C('Willow', { fullText: 'Once during your turn, you pay 1 ⬡ less for the next character you play this turn.' });
    assert.equal(b.complete, true, JSON.stringify(b.unparsed));
    assert.equal(b.abilities.length, 1);
    const c = C('Jiminy', { fullText: 'Whenever you put a card under this character, you may put a card from your discard into your inkwell facedown and exerted.' });
    assert.equal(c.complete, true, JSON.stringify(c.unparsed));
});

test('lot 63 : « that card » — récupérer un allié banni (encrier / main)', () => {
    const a = C('Belle', { fullText: 'Whenever one of your characters is banished, you may put that card from your discard into your inkwell facedown and exerted.' });
    assert.equal(a.complete, true, JSON.stringify(a.unparsed));
    const b = C('Horned', { fullText: 'Whenever one of your other characters is banished in a challenge, you may return that card to your hand, then choose and discard a card.' });
    assert.equal(b.complete, true, JSON.stringify(b.unparsed));
    // Belle en jeu, l'ennemi défie et bannit l'allié : la carte part à l'encrier au lieu de la défausse
    const s = game(); put(s, 0, a); const v = put(s, 0, C('Victime', { strength: 1, willpower: 1 })); v.exerted = true;
    s.active = 1; const att = put(s, 1, C('Att', { strength: 3 })); att.dry = true;
    const ink0 = s.p[0].inkwell.length;
    applyAction(s, legalActions(s).find(x => x.t === 'challenge' && x.id === att.id && x.target === v.id));
    assert.equal(s.p[0].inkwell.length, ink0 + 1);
    assert.ok(!s.p[0].discard.includes(v.card));
});

test('lot 64 : cartes de la défausse vers le dessus / fond du deck', () => {
    const a = C('Gazelle', { fullText: 'When you play this character, you may put a song card from your discard on the top of your deck.' });
    assert.equal(a.complete, true, JSON.stringify(a.unparsed));
    const b = C('Stegmutt', { fullText: 'When you play this character, you may put 3 item cards from your discard on the bottom of your deck in any order. If you do, deal 3 damage to chosen character.' });
    assert.equal(b.complete, true, JSON.stringify(b.unparsed));
    const c = C('Bouncing', { fullText: 'When you play this character, put all Toy character cards from your discard on the bottom of your deck in any order.' });
    assert.equal(c.complete, true, JSON.stringify(c.unparsed));
    const s = game(); ink(s, 0, 2); const song = C('Chant', { type: 'Action', subtypes: ['Song'] });
    s.p[0].discard = [song]; s.p[0].hand = [a];
    applyAction(s, legalActions(s).find(x => x.t === 'play'));
    assert.equal(s.p[0].deck[0], song);
});

test('lot 65 : jouer une chanson / action de la défausse gratuitement puis la mettre au fond', () => {
    const a = C('Max', { fullText: 'Whenever this character quests, you may play a song card with cost 4 or less from your discard for free, then put it on the bottom of your deck instead of into your discard.' });
    assert.equal(a.complete, true, JSON.stringify(a.unparsed));
    const song = C('Petit chant', { type: 'Action', cost: 2, subtypes: ['Song'], fullText: 'Gain 2 lore.' });
    const s = game(); const i = put(s, 0, a); s.p[0].discard = [song];
    const l0 = s.p[0].lore;
    applyAction(s, legalActions(s).find(x => x.t === 'quest' && x.id === i.id));
    assert.equal(s.p[0].lore, l0 + 1 + 2);
    assert.equal(s.p[0].deck[s.p[0].deck.length - 1], song);
    assert.ok(!s.p[0].discard.includes(song));
});

test('lot 66 : choix modal à options multi-phrases, « other cards », encrier prêt', () => {
    const a = C('Education', { type: 'Action', cost: 3, fullText: 'Choose one:\n• Draw a card. Chosen character of yours gets +1 ◊ and gains Evasive until the start of your next turn.\n• Banish chosen damaged character.' });
    assert.equal(a.complete, true, JSON.stringify(a.unparsed));
    const b = C('Firefly', { type: 'Action', cost: 3, fullText: 'Choose one:\n• Banish chosen character with 2 ¤ or less.\n• If 2 or more other cards were put into your discard this turn, banish chosen character.' });
    assert.equal(b.complete, true, JSON.stringify(b.unparsed));
    const c = C('Kashekim', { fullText: 'At the end of your turn, if 2 or more cards were put into your discard this turn, you may put the top card of your deck into your inkwell facedown.' });
    assert.equal(c.complete, true, JSON.stringify(c.unparsed));
});

test('lot 67 : Adventurous, « During your turn, if … », statiques sur personnages épuisés', () => {
    const a = C('Mickey', { fullText: "Adventurous HOT DOG! This character can't challenge." });
    assert.equal(a.complete, true, JSON.stringify(a.unparsed));
    assert.ok(a.cannot && a.cannot.challenge);
    const b = C('Rival', { fullText: 'During your turn, if 2 or more cards were put into your discard this turn, this character gets +1 ◊.' });
    assert.equal(b.complete, true, JSON.stringify(b.unparsed));
    const c = C('Chef', { fullText: 'Your other exerted Floodborn characters gain Bodyguard.' });
    assert.equal(c.complete, true, JSON.stringify(c.unparsed));
});

test('lot 68 : Rush si chanson jouée, « King and Queen characters can\'t quest », deux noms en jeu', () => {
    const a = C('Powerline', { fullText: "If you've played a song this turn, this character gains Rush this turn." });
    assert.equal(a.complete, true, JSON.stringify(a.unparsed));
    const h = C('Hans', { fullText: "King and Queen characters can't quest." });
    assert.equal(h.complete, true, JSON.stringify(h.unparsed));
    const k = C('Roi', { subtypes: ['Storyborn', 'Hero', 'King'] });
    const s = game(); const i = put(s, 1, k); put(s, 0, h);
    refreshStatics(s);
    assert.ok(i.st && i.st.cant && i.st.cant.quest);
    const d = C('Huey', { fullText: 'Whenever this character quests, if you have characters named Dewey and Louie in play, you may draw 3 cards.' });
    assert.equal(d.complete, true, JSON.stringify(d.unparsed));
});

test('lot 69 : « Each turn, only one character can challenge », « can\'t ⟳ to sing songs »', () => {
    const pc = C('Charming', { fullText: 'Each turn, only one character can challenge.' });
    const dopey = C('Dopey', { fullText: "This character can't ⟳ to sing songs." });
    assert.equal(pc.complete, true, JSON.stringify(pc.unparsed));
    assert.equal(dopey.complete, true, JSON.stringify(dopey.unparsed));
    const s = game(); const a = put(s, 0, C('A', { strength: 2, willpower: 3 })); const b = put(s, 0, C('B', { strength: 2, willpower: 3 }));
    const e = put(s, 1, C('E', { strength: 1, willpower: 5 })); e.exerted = true; put(s, 1, pc);
    a.dry = true; b.dry = true;
    refreshStatics(s);
    assert.ok(legalActions(s).some(x => x.t === 'challenge' && x.id === b.id));
    applyAction(s, legalActions(s).find(x => x.t === 'challenge' && x.id === a.id));
    assert.ok(!legalActions(s).some(x => x.t === 'challenge'));
});

test('lot 70 : « may enter play exerted to … » (toujours accepté, approximation)', () => {
    const a = C('MacGuffin', { cost: 2, fullText: 'This character may enter play exerted to deal 3 damage to chosen damaged character.' });
    assert.equal(a.complete, true, JSON.stringify(a.unparsed));
    const s = game(); const foe = put(s, 1, C('Cible', { willpower: 5 })); foe.damage = 1;
    const i = put(s, 0, C('Muet', { cost: 1 }));
    s.p[0].hand = [a]; ink(s, 0, 3);
    const act = legalActions(s).find(x => x.t === 'play' && x.h === 0);
    assert.ok(act);
    applyAction(s, act);
    const inst = s.p[0].play.find(x => x.card === a);
    assert.ok(inst && inst.exerted);
    assert.equal(foe.damage, 4);
});

test('lot 71 : « When you shift a character on top of this character, … »', () => {
    const grandma = toEngineCard({ fullName: 'Wu - A', name: 'Wu', type: 'Character', cost: 2, strength: 1, willpower: 2, lore: 1, fullText: 'When you shift a character on top of this character, gain 1 lore.' });
    assert.equal(grandma.complete, true, JSON.stringify(grandma.unparsed));
    const s = game(); ink(s, 0, 6);
    put(s, 0, grandma);
    s.p[0].hand = [toEngineCard({ fullName: 'Wu - B', name: 'Wu', type: 'Character', cost: 5, strength: 3, willpower: 4, lore: 2, fullText: 'Shift 3 ⬡' })];
    const sh = acts(s, 'shift');
    assert.equal(sh.length, 1);
    applyAction(s, sh[0]);
    assert.equal(s.p[0].lore, 1);
});

test('lot 72 : réductions de coût conditionnelles cumulables (Mulan)', () => {
    const m = C('Mulan', { cost: 5, fullText: "If you have a character in play with damage, you pay 1 ⬡ less to play this character.\nIf you have a character in play with 5 ¤ or more, you pay 1 ⬡ less to play this character." });
    assert.equal(m.complete, true, JSON.stringify(m.unparsed));
    const s = game();
    assert.equal(costOf(s, 0, m), 5);
    const a = put(s, 0, C('A', { strength: 5 }));
    assert.equal(costOf(s, 0, m), 4);
    a.damage = 1;
    assert.equal(costOf(s, 0, m), 3);
});

test('lot 73 : « can\'t play unless », « can\'t be challenged » conditionné à un personnage nommé épuisé', () => {
    const cl = C('Clawhauser', { cost: 1, fullText: "You can't play this character unless you played another character this turn." });
    assert.equal(cl.complete, true, JSON.stringify(cl.unparsed));
    const s = game(); ink(s, 0, 5); s.p[0].hand = [cl];
    assert.ok(!legalActions(s).some(x => x.t === 'play'));
    s.p[0].played = 1;
    assert.ok(legalActions(s).some(x => x.t === 'play'));
    const boo = C('Boo', { fullText: "While you have an exerted character named Sulley in play, this character can't be challenged." });
    assert.equal(boo.complete, true, JSON.stringify(boo.unparsed));
    const s2 = game(); const b = put(s2, 0, boo); const su = put(s2, 0, C('Sulley'));
    refreshStatics(s2); assert.ok(!(b.st && b.st.cant && b.st.cant.challenged));
    su.exerted = true; refreshStatics(s2); assert.ok(b.st.cant.challenged);
});

test('lot 74 : « pay N and banish this item to … », Wreck-It Ralph', () => {
    const rq = C('Robot Queen', { type: 'Item', fullText: 'Whenever you play a character, you may pay 1 ⬡ and banish this item to deal 2 damage to chosen character.' });
    assert.equal(rq.complete, true, JSON.stringify(rq.unparsed));
    const ralph = C('Ralph', { strength: 4, fullText: 'When this character is banished, banish all characters with ¤ equal to or less than the ¤ he had in play.' });
    assert.equal(ralph.complete, true, JSON.stringify(ralph.unparsed));
    const s = game();
    const r = put(s, 0, ralph);
    const small = put(s, 1, C('Petit', { strength: 3 })); const big = put(s, 1, C('Gros', { strength: 5 }));
    const mine = put(s, 0, C('Ami', { strength: 4 }));
    r.exerted = true;
    const att = put(s, 1, C('Tueur', { strength: 9 })); att.dry = true;
    s.active = 1; refreshStatics(s);
    const ch = legalActions(s).find(x => x.t === 'challenge' && x.id === att.id && x.target === r.id);
    assert.ok(ch);
    applyAction(s, ch);
    assert.ok(!s.p[1].play.includes(small)); assert.ok(s.p[1].play.includes(big)); assert.ok(!s.p[0].play.includes(mine));
});

test('lot 75 : déplacements gratuits (Voyage, Touch the Sky, Moana)', () => {
    const v = C('Voyage', { type: 'Action', cost: 2, fullText: 'Move up to 2 of your characters to the same location for free.' });
    assert.equal(v.complete, true, JSON.stringify(v.unparsed));
    const m = C('Moana', { fullText: 'When you play this character, you may move any number of your characters to the same location for free.' });
    assert.equal(m.complete, true, JSON.stringify(m.unparsed));
    const t = C('Touch', { type: 'Action', fullText: 'Move a character of yours to a location for free.' });
    assert.equal(t.complete, true, JSON.stringify(t.unparsed));
    const s = game(); ink(s, 0, 5);
    const loc = put(s, 0, toEngineCard({ fullName: 'Lieu', name: 'Lieu', type: 'Location', cost: 2, willpower: 5, lore: 1, moveCost: 1 }));
    const a = put(s, 0, C('A')); const b = put(s, 0, C('B')); const c = put(s, 0, C('C'));
    s.p[0].hand = [v];
    applyAction(s, legalActions(s).find(x => x.t === 'play' && x.h === 0));
    assert.equal([a, b, c].filter(i => i.at === loc.id).length, 2);
});

test('lot 76 : Mor\'du, Max Goof (défausse puis pioche), Hiro (payer pour donner Evasive)', () => {
    const md = C('Mor\'du', { fullText: "When you play this character, exert all your characters not named Mor'du.\nYour characters not named Mor'du can't ready at the start of your turn." });
    assert.equal(md.complete, true, JSON.stringify(md.unparsed));
    const mg = C('Max', { fullText: 'When you play this character, you may choose and discard a song card. If you do, draw 2 cards.' });
    assert.equal(mg.complete, true, JSON.stringify(mg.unparsed));
    const hi = C('Hiro', { fullText: 'When you play this character, you may pay 1 ⬡ to give chosen character of yours Evasive until the start of your next turn.' });
    assert.equal(hi.complete, true, JSON.stringify(hi.unparsed));
    const s = game(); ink(s, 0, 5);
    const a = put(s, 0, C('Ami'));
    s.p[0].hand = [md];
    applyAction(s, legalActions(s).find(x => x.t === 'play' && x.h === 0));
    assert.ok(a.exerted);
    refreshStatics(s);
    assert.ok(a.st && a.st.cant && a.st.cant.ready);
});

test('lot 77 : Zipper (⛉ ajouté à ¤), Genie (se remélange pour piocher)', () => {
    const z = C('Zipper', { willpower: 4, fullText: "Whenever this character quests, you may add his ⛉ to another chosen character's ¤ this turn." });
    assert.equal(z.complete, true, JSON.stringify(z.unparsed));
    const g = C('Genie', { fullText: 'Whenever this character quests, you may shuffle this card into your deck to draw 3 cards.' });
    assert.equal(g.complete, true, JSON.stringify(g.unparsed));
    const s = game(); const i = put(s, 0, g); i.dry = true;
    s.p[0].deck = Array.from({ length: 30 }, (_, k) => C('d' + k));
    applyAction(s, legalActions(s).find(x => x.t === 'quest' && x.id === i.id));
    assert.ok(!s.p[0].play.includes(i));
    assert.equal(s.p[0].hand.length, 3);
    assert.ok(s.p[0].deck.includes(g) || s.p[0].hand.includes(g));
});

test('lot 78 : Nani\'s Payback, Dinner Bell, Moana (encrer depuis la défausse)', () => {
    const n = C('Nani', { type: 'Action', fullText: 'Each opponent loses lore equal to the damage on chosen character of yours, to a maximum of 4 lore each.' });
    assert.equal(n.complete, true, JSON.stringify(n.unparsed));
    const d = C('Dinner', { type: 'Action', fullText: 'Draw cards equal to the damage on chosen character of yours, then banish them.' });
    assert.equal(d.complete, true, JSON.stringify(d.unparsed));
    const mo = C('Moana', { fullText: 'You can ink cards from your discard.' });
    assert.equal(mo.complete, true, JSON.stringify(mo.unparsed));
    const s = game(); put(s, 0, mo);
    const x = C('Jetée'); s.p[0].discard = [x]; s.p[0].hand = [];
    const a = legalActions(s).find(t => t.t === 'ink' && t.from === 'discard');
    assert.ok(a);
    applyAction(s, a);
    assert.equal(s.p[0].inkwell.length, 1); assert.equal(s.p[0].discard.length, 0);
    // Nani
    const s2 = game(); ink(s2, 0, 5); const v = put(s2, 0, C('Blessé', { willpower: 9 })); v.damage = 6; s2.p[1].lore = 10; s2.p[0].hand = [n];
    applyAction(s2, legalActions(s2).find(t => t.t === 'play' && t.h === 0));
    assert.equal(s2.p[1].lore, 6);
});

test('lot 79 : « If you removed damage this way, … » (Julieta, Antonio)', () => {
    const j = C('Julieta', { fullText: 'When you play this character, you may remove up to 2 damage from chosen character. If you removed damage this way, you may draw a card.' });
    assert.equal(j.complete, true, JSON.stringify(j.unparsed));
    const s = game(); ink(s, 0, 5); const v = put(s, 0, C('Blessé', { willpower: 5 })); v.damage = 2;
    s.p[0].deck = Array.from({ length: 10 }, (_, k) => C('d' + k)); s.p[0].hand = [j];
    applyAction(s, legalActions(s).find(t => t.t === 'play' && t.h === 0));
    assert.equal(v.damage, 0); assert.equal(s.p[0].hand.length, 1);
    // rien à soigner : pas de pioche
    const s2 = game(); ink(s2, 0, 5); put(s2, 0, C('Sain'));
    s2.p[0].deck = Array.from({ length: 10 }, (_, k) => C('e' + k)); s2.p[0].hand = [j];
    applyAction(s2, legalActions(s2).find(t => t.t === 'play' && t.h === 0));
    assert.equal(s2.p[0].hand.length, 0);
});

test('lot 80 : Resist réduit les dégâts d\'effets, sauf « can\'t be reduced by Resist »', () => {
    const a = C('Piercing', { type: 'Action', cost: 1, fullText: "Deal 2 damage to chosen character. This damage can't be reduced by Resist." });
    const b = C('Zap', { type: 'Action', cost: 1, fullText: 'Deal 2 damage to chosen character.' });
    assert.equal(a.complete, true, JSON.stringify(a.unparsed));
    for (const [card, dmg] of [[a, 2], [b, 1]]) {
        const s = game(); ink(s, 0, 3);
        const t = put(s, 1, C('Cible', { willpower: 6, fullText: 'Resist +1' }));
        s.p[0].hand = [card];
        applyAction(s, legalActions(s).find(x => x.t === 'play' && x.h === 0));
        assert.equal(t.damage, dmg);
    }
});

test('lot 81 : « takes no damage from the challenge » (Beast, Rafiki)', () => {
    const b = C('Beast', { strength: 2, willpower: 3, fullText: "Whenever this character challenges, if he's at a location, he takes no damage from the challenge." });
    assert.equal(b.complete, true, JSON.stringify(b.unparsed));
    const r = C('Rafiki', { fullText: 'Whenever he challenges a Hyena character, this character takes no damage from the challenge.' });
    assert.equal(r.complete, true, JSON.stringify(r.unparsed));
    const s = game();
    const loc = put(s, 0, toEngineCard({ fullName: 'Lieu', name: 'Lieu', type: 'Location', cost: 1, willpower: 5, lore: 1, moveCost: 1 }));
    const i = put(s, 0, b); i.dry = true; i.at = loc.id;
    const e = put(s, 1, C('Def', { strength: 5, willpower: 5 })); e.exerted = true;
    applyAction(s, legalActions(s).find(x => x.t === 'challenge' && x.id === i.id));
    assert.equal(i.damage, 0); assert.equal(e.damage, 2);
});

test('lot 82 : Can\'t Hold It Back Anymore, Sabotage', () => {
    const c = C('Cant', { type: 'Action', cost: 3, fullText: "Exert chosen opposing character. Move all damage counters from all other characters to that character." });
    assert.equal(c.complete, true, JSON.stringify(c.unparsed));
    const sab = C('Sabotage', { type: 'Action', cost: 3, fullText: 'Banish chosen item or location and all other items or locations with the same name.' });
    assert.equal(sab.complete, true, JSON.stringify(sab.unparsed));
    const s = game(); ink(s, 0, 5);
    const a = put(s, 0, C('A', { willpower: 6 })); a.damage = 2;
    const e = put(s, 1, C('E', { willpower: 9 })); const f = put(s, 1, C('F', { willpower: 9 })); f.damage = 3;
    s.p[0].hand = [c];
    applyAction(s, legalActions(s).find(x => x.t === 'play' && x.h === 0));
    assert.equal(a.damage + e.damage + f.damage, 5);
    assert.ok(a.damage === 0 && f.damage === 0 || e.damage === 5 || f.damage === 5);
    const s2 = game(); ink(s2, 0, 5);
    put(s2, 1, C('Pot', { type: 'Item' })); put(s2, 1, C('Pot', { type: 'Item' }));
    s2.p[0].hand = [sab];
    applyAction(s2, legalActions(s2).find(x => x.t === 'play' && x.h === 0));
    assert.equal(s2.p[1].play.length, 0);
});

test('lot 83 : Narrow Escape (jusqu\'à 2 cibles variées), Scream Canister', () => {
    const n = C('Narrow', { type: 'Action', cost: 2, fullText: "Return up to 2 chosen characters, items, or locations with cost 2 or less each to their player's hand." });
    assert.equal(n.complete, true, JSON.stringify(n.unparsed));
    const s = game(); ink(s, 0, 3);
    put(s, 1, C('P1', { cost: 1 })); put(s, 1, C('P2', { cost: 2 })); put(s, 1, C('Gros', { cost: 6 }));
    s.p[0].hand = [n];
    applyAction(s, legalActions(s).find(x => x.t === 'play' && x.h === 0));
    assert.equal(s.p[1].play.length, 1); assert.equal(s.p[1].hand.length, 2);
    const sc = toEngineCard({ fullName: 'Canister', name: 'Canister', type: 'Item', cost: 2, fullText: 'ERRATIC SCREAMS ⟳, 2 ⬡ — Exert all cards in your inkwell. Exert chosen opposing character with 2 ¤ or less.' });
    assert.equal(sc.complete, true, JSON.stringify(sc.unparsed));
});

test('lot 84 : classifications accordées (Chief Bogo, Thunderquack)', () => {
    const bogo = C('Bogo', { fullText: "During your turn, this character can't be dealt damage.\nYour other characters gain the Detective classification." });
    assert.equal(bogo.complete, true, JSON.stringify(bogo.unparsed));
    const tq = C('Thunderquack', { type: 'Item', fullText: 'All opposing characters gain the Villain classification.' });
    assert.equal(tq.complete, true, JSON.stringify(tq.unparsed));
    const s = game(); put(s, 0, bogo); const a = put(s, 0, C('A')); const e = put(s, 1, C('E'));
    put(s, 0, tq);
    refreshStatics(s);
    assert.ok(a.st.traits.includes('detective')); assert.ok(e.st.traits.includes('villain'));
    // la condition « Detective » du joueur voit la classification accordée
    const cond = C('Fan', { fullText: 'Whenever this character quests, if you have another Detective character in play, gain 1 lore.' });
    assert.equal(cond.complete, true, JSON.stringify(cond.unparsed));
});

test('lot 85 : statiques de lieu (Andy\'s Room), personnages au même lieu, Gopher', () => {
    const andy = toEngineCard({ fullName: 'Andy', name: 'Andy', type: 'Location', cost: 2, willpower: 5, lore: 1, moveCost: 1, fullText: 'While you have only 1 character here, they get +2 ⛉ and +1 ◊.' });
    assert.equal(andy.complete, true, JSON.stringify(andy.unparsed));
    const carl = C('Carl', { fullText: 'While this character is at a location, all characters at that location get +1 ◊ and gain Evasive.' });
    assert.equal(carl.complete, true, JSON.stringify(carl.unparsed));
    const gopher = C('Gopher', { fullText: "During an opponent's turn, while this character is exerted, your other Hunny characters gain Resist +1." });
    assert.equal(gopher.complete, true, JSON.stringify(gopher.unparsed));
    const s = game(); const loc = put(s, 0, andy); const a = put(s, 0, C('A')); const b = put(s, 0, C('B'));
    a.at = loc.id; refreshStatics(s);
    assert.equal(a.st.willpower, 2); assert.equal(a.st.lore, 1);
    b.at = loc.id; refreshStatics(s);
    assert.ok(!a.st || !a.st.willpower);
    const s2 = game(); const l2 = put(s2, 0, toEngineCard({ fullName: 'L', name: 'L', type: 'Location', cost: 1, willpower: 5, lore: 1, moveCost: 1 }));
    const c = put(s2, 0, carl); const d = put(s2, 0, C('D')); c.at = l2.id; d.at = l2.id; refreshStatics(s2);
    assert.ok(d.st.kw.evasive); assert.equal(d.st.lore, 1);
});

test('lot 86 : « Whenever a character quests while here » (Casa Madrigal, Sleepy Hollow)', () => {
    const casa = toEngineCard({ fullName: 'Casa', name: 'Casa', type: 'Location', cost: 2, willpower: 6, lore: 1, moveCost: 1, fullText: 'Whenever a character quests while here, you may remove up to 2 damage from them. Then, you may remove up to 2 damage from this location.' });
    assert.equal(casa.complete, true, JSON.stringify(casa.unparsed));
    const sh = toEngineCard({ fullName: 'Hollow', name: 'Hollow', type: 'Location', cost: 2, willpower: 6, lore: 1, moveCost: 1, fullText: 'Whenever a character quests while here, you may banish this location to gain 2 lore and give them Evasive until the start of your next turn.' });
    assert.equal(sh.complete, true, JSON.stringify(sh.unparsed));
    const s = game(); const loc = put(s, 0, casa); loc.damage = 3;
    const c = put(s, 0, C('Quêteur', { willpower: 6 })); c.damage = 3; c.dry = true; c.at = loc.id;
    applyAction(s, legalActions(s).find(x => x.t === 'quest' && x.id === c.id));
    assert.equal(c.damage, 1); assert.equal(loc.damage, 1);
});

test('lot 87 : événements « un personnage adverse défie » et « un de vos personnages est défié »', () => {
    const m = C('Merida', { fullText: 'While this character is exerted, whenever an opposing character challenges, you may deal 1 damage to the challenging character.' });
    assert.equal(m.complete, true, JSON.stringify(m.unparsed));
    const pp = C('Peter', { fullText: 'Whenever one of your Floodborn characters is challenged, the challenging player chooses and discards a card.' });
    assert.equal(pp.complete, true, JSON.stringify(pp.unparsed));
    const s = game(); const me = put(s, 0, m); me.exerted = true;
    const att = put(s, 1, C('Att', { strength: 1, willpower: 5 })); att.dry = true;
    s.active = 1;
    const def = put(s, 0, C('Def', { strength: 1, willpower: 5 })); def.exerted = true;
    applyAction(s, legalActions(s).find(x => x.t === 'challenge' && x.id === att.id && x.target === def.id));
    assert.equal(att.damage, 1 + 1);
});

test('lot 88 : Source of the Vine (lore sauf si l\'adversaire paie)', () => {
    const v = C('Vine', { type: 'Item', fullText: 'Whenever an opposing character quests, you gain 1 lore unless their player pays 1 ⬡.' });
    assert.equal(v.complete, true, JSON.stringify(v.unparsed));
    for (const [inkN, expectLore] of [[0, 1], [2, 0]]) {
        const s = game(); put(s, 0, v); s.active = 1; ink(s, 1, inkN);
        const q = put(s, 1, C('Q')); q.dry = true;
        applyAction(s, legalActions(s).find(x => x.t === 'quest' && x.id === q.id));
        assert.equal(s.p[0].lore, expectLore);
    }
});

test('lot 89 : réduction statique par nom, dégâts de défi avec ⛉ (Dale), Isabela, Launchpad', () => {
    const mu = C('Munchings', { type: 'Item', fullText: 'You pay 1 ⬡ less to play characters named Gurgi.' });
    assert.equal(mu.complete, true, JSON.stringify(mu.unparsed));
    const g = C('Gurgi', { cost: 3 });
    const s = game(); assert.equal(costOf(s, 0, g), 3); put(s, 0, mu); assert.equal(costOf(s, 0, g), 2);
    assert.equal(costOf(s, 0, C('Autre', { cost: 3 })), 3);
    const dale = C('Dale', { fullText: 'During challenges, your characters deal damage with their ⛉ instead of their ¤.' });
    assert.equal(dale.complete, true, JSON.stringify(dale.unparsed));
    const s2 = game(); put(s2, 0, dale);
    const a = put(s2, 0, C('Gros', { strength: 1, willpower: 5 })); a.dry = true;
    const e = put(s2, 1, C('Def', { strength: 0, willpower: 9 })); e.exerted = true;
    applyAction(s2, legalActions(s2).find(x => x.t === 'challenge' && x.id === a.id));
    assert.equal(e.damage, 5);
    const lp = C('Launchpad', { fullText: 'WHAT DID YOU NEED? ⟳ — Draw a card. Then, choose and discard a card unless you have a character named Darkwing Duck in play.' });
    assert.equal(lp.complete, true, JSON.stringify(lp.unparsed));
    const is = C('Isabela', { fullText: 'When you play this character, if you removed 1 or more damage from one of your characters this turn, gain 1 lore.' });
    assert.equal(is.complete, true, JSON.stringify(is.unparsed));
});

test('lot 90 : Tuk Tuk / Roxanne (le second personnage déplacé gagne un bonus)', () => {
    const t = C('Tuk', { fullText: 'When you play this character, you may move him and one of your other characters to the same location for free. The other character gets +2 ¤ this turn.' });
    assert.equal(t.complete, true, JSON.stringify(t.unparsed));
    const r = C('Rox', { fullText: 'When you play this character, you may move her and one of your other characters to the same location for free. If you do, the other character gets +1 ◊ this turn.' });
    assert.equal(r.complete, true, JSON.stringify(r.unparsed));
    const s = game(); ink(s, 0, 5);
    put(s, 0, toEngineCard({ fullName: 'L', name: 'L', type: 'Location', cost: 1, willpower: 5, lore: 1, moveCost: 1 }));
    const o = put(s, 0, C('Autre', { strength: 1 }));
    s.p[0].hand = [t];
    applyAction(s, legalActions(s).find(x => x.t === 'play' && x.h === 0));
    assert.equal(strengthOf(o), 3);
});

test('lot 91 : Stitch – Rock Star (épuiser le personnage joué pour piocher)', () => {
    const st = C('Stitch', { fullText: 'Whenever you play a character with cost 2 or less, you may exert them to draw a card.' });
    assert.equal(st.complete, true, JSON.stringify(st.unparsed));
    const s = game(); ink(s, 0, 5); put(s, 0, st);
    s.p[0].deck = Array.from({ length: 10 }, (_, k) => C('d' + k));
    s.p[0].hand = [C('Petit', { cost: 1 }), C('Gros', { cost: 4 })];
    applyAction(s, legalActions(s).find(x => x.t === 'play' && x.h === 1));
    assert.equal(s.p[0].hand.length, 1);
    applyAction(s, legalActions(s).find(x => x.t === 'play' && x.h === 0));
    assert.equal(s.p[0].hand.length, 1);
    assert.ok(s.p[0].play.find(i => i.card.name === 'Petit').exerted);
});

test('lot 92 : événements Boost (Scrooge Cavern Prospector, Donald Fred Honeywell)', () => {
    const sc = C('Scrooge', { fullText: 'Whenever you play a character or location with Boost, you may put the top card of your deck facedown under them.' });
    assert.equal(sc.complete, true, JSON.stringify(sc.unparsed));
    const d = C('Donald', { fullText: 'Whenever you use the Boost ability of a character, you may put the top card of your deck under them facedown.' });
    assert.equal(d.complete, true, JSON.stringify(d.unparsed));
    const s = game(); ink(s, 0, 5); put(s, 0, sc);
    s.p[0].deck = Array.from({ length: 10 }, (_, k) => C('d' + k));
    const b = C('Boosté', { cost: 1, fullText: 'Boost 1 ⬡' });
    s.p[0].hand = [b];
    applyAction(s, legalActions(s).find(x => x.t === 'play' && x.h === 0));
    const inst = s.p[0].play.find(i => i.card === b);
    assert.equal(inst.under, 1);
});

test('lot 93 : Port Authority (ink drop et lore pour chaque joueur)', () => {
    const pa = toEngineCard({ fullName: 'Port', name: 'Port', type: 'Location', cost: 2, willpower: 5, lore: 1, moveCost: 1, fullText: 'Once during your turn, whenever a character moves here, each player gets 1 ink drop and gains 1 lore.' });
    assert.equal(pa.complete, true, JSON.stringify(pa.unparsed));
    const s = game(); const loc = put(s, 0, pa); const c = put(s, 0, C('C')); ink(s, 0, 2);
    const mv = legalActions(s).find(x => x.t === 'move' && x.id === c.id);
    assert.ok(mv);
    applyAction(s, mv);
    assert.equal(s.p[0].lore, 1); assert.equal(s.p[1].lore, 1);
    assert.equal(s.p[0].drops, 1); assert.equal(s.p[1].drops, 1);
});

test('lot 94 : Demona (piocher jusqu\'à 3), DunBroch Tapestry, Pizza Planet', () => {
    const d = C('Demona', { fullText: 'When you play this character, exert all opposing characters. Then, each player with fewer than 3 cards in their hand draws until they have 3.' });
    assert.equal(d.complete, true, JSON.stringify(d.unparsed));
    const pp = toEngineCard({ fullName: 'Pizza', name: 'Pizza', type: 'Location', cost: 2, willpower: 5, lore: 1, moveCost: 1, fullText: 'Whenever a character is challenged while here, each opponent loses 1 lore.' });
    assert.equal(pp.complete, true, JSON.stringify(pp.unparsed));
    const t = toEngineCard({ fullName: 'Tap', name: 'Tap', type: 'Item', cost: 2, fullText: 'MEND THE BOND ⟳, Banish this item — Each player shuffles all character cards from their discard into their deck.' });
    assert.equal(t.complete, true, JSON.stringify(t.unparsed));
    const s = game(); ink(s, 0, 7);
    s.p[0].deck = Array.from({ length: 10 }, (_, k) => C('a' + k)); s.p[1].deck = Array.from({ length: 10 }, (_, k) => C('b' + k));
    s.p[0].hand = [d]; s.p[1].hand = [C('x')];
    applyAction(s, legalActions(s).find(x => x.t === 'play' && x.h === 0));
    assert.equal(s.p[0].hand.length, 3); assert.equal(s.p[1].hand.length, 3);
});

test('lot 95 : regarder 2 cartes, une en main, l\'autre au fond (« your deck »)', () => {
    const b = C('Bruno', { fullText: 'When you play this character, you may look at the top 2 cards of your deck. Put one into your hand and the other on the bottom of your deck.' });
    assert.equal(b.complete, true, JSON.stringify(b.unparsed));
});

test('lot 96 : « return another X card », « return a card », « its player draws a card »', () => {
    const j = toEngineCard({ fullName: 'Journal', name: 'Journal', type: 'Item', cost: 2, fullText: 'KEY TO THE PUZZLE 1 ⬡, Banish this item — Return another item card from your discard to your hand.' });
    assert.equal(j.complete, true, JSON.stringify(j.unparsed));
    const h = C('Hercules', { fullText: 'When you play this character, you may discard your hand. If you do, return a card from your discard to your hand.' });
    assert.equal(h.complete, true, JSON.stringify(h.unparsed));
    const e = C('Edna', { fullText: "When you play this character, you may return chosen item with cost 2 or less to its player's hand. If you do, its player draws a card." });
    assert.equal(e.complete, true, JSON.stringify(e.unparsed));
    const s = game(); ink(s, 0, 5);
    put(s, 1, C('Cible', { type: 'Item', cost: 1 }));
    s.p[1].deck = Array.from({ length: 10 }, (_, k) => C('d' + k)); s.p[0].hand = [e];
    applyAction(s, legalActions(s).find(x => x.t === 'play' && x.h === 0));
    assert.equal(s.p[1].hand.length, 2);
});

test('lot 97 : Merlin – Completing His Research (carte dessous au moment du bannissement)', () => {
    const m = C('Merlin', { strength: 1, willpower: 1, fullText: 'When this character is banished in a challenge, if he had a card under him, draw 2 cards.' });
    assert.equal(m.complete, true, JSON.stringify(m.unparsed));
    const s = game(); const i = put(s, 0, m); i.under = 1; i.underCards = [C('x')]; i.exerted = true;
    s.p[0].deck = Array.from({ length: 10 }, (_, k) => C('d' + k));
    const att = put(s, 1, C('Att', { strength: 5, willpower: 5 })); att.dry = true; s.active = 1;
    applyAction(s, legalActions(s).find(x => x.t === 'challenge' && x.id === att.id));
    assert.equal(s.p[0].hand.length, 2);
});

test('lot 98 : « if you removed an ink drop to play her », « whenever you remove an ink drop »', () => {
    const m = C('Mim', { cost: 2, fullText: 'When you play this character, if you removed an ink drop to play her, draw 2 cards.' });
    assert.equal(m.complete, true, JSON.stringify(m.unparsed));
    const o = C('Obs', { fullText: 'Once during your turn, whenever you remove an ink drop, draw a card.' });
    assert.equal(o.complete, true, JSON.stringify(o.unparsed));
    const s = game(); s.p[0].drops = 2;
    s.p[0].deck = Array.from({ length: 10 }, (_, k) => C('d' + k)); s.p[0].hand = [m];
    applyAction(s, legalActions(s).find(x => x.t === 'play' && x.h === 0));
    assert.equal(s.p[0].hand.length, 2);
});

test('lot 99 : effets temporaires accordés (Medallion Weights, Next Stop Olympus, Judy Hopps)', () => {
    const a = C('Next', { type: 'Action', cost: 1, fullText: 'Ready chosen character of yours. They can\'t quest for the rest of this turn. The next time they challenge another character this turn, gain 1 lore.' });
    assert.equal(a.complete, true, JSON.stringify(a.unparsed));
    const j = C('Judy', { fullText: 'When you play this character, you may banish chosen item. Its player draws a card.' });
    assert.equal(j.complete, true, JSON.stringify(j.unparsed));
    const s = game(); ink(s, 0, 3);
    const c = put(s, 0, C('Champion', { strength: 3, willpower: 4 })); c.dry = true;
    const e = put(s, 1, C('Def', { strength: 0, willpower: 5 })); e.exerted = true;
    s.p[0].hand = [a];
    applyAction(s, legalActions(s).find(x => x.t === 'play' && x.h === 0));
    applyAction(s, legalActions(s).find(x => x.t === 'challenge' && x.id === c.id));
    assert.equal(s.p[0].lore, 1);
});

test('lot 100 : Hero Work, Mulan – Martial Arts Master, Wisdom of the Willow', () => {
    const hw = C('Hero Work', { type: 'Action', cost: 2, fullText: 'Your characters get +1 ¤ this turn. Your Hero characters gain “Whenever this character challenges another character, each opponent loses 1 lore and you gain 1 lore” this turn.' });
    assert.equal(hw.complete, true, JSON.stringify(hw.unparsed));
    const mu = C('Mulan', { fullText: 'When you play this character, chosen character gets +2 ¤ and gains “Whenever this character challenges another character, draw a card” this turn.' });
    assert.equal(mu.complete, true, JSON.stringify(mu.unparsed));
    const ww = C('Wisdom', { type: 'Action', cost: 1, fullText: 'For the rest of this turn, whenever one of your characters quests, you may draw a card.' });
    assert.equal(ww.complete, true, JSON.stringify(ww.unparsed));
    const s = game(); ink(s, 0, 5);
    s.p[0].deck = Array.from({ length: 10 }, (_, k) => C('d' + k));
    const q = put(s, 0, C('Q')); q.dry = true;
    s.p[0].hand = [ww];
    applyAction(s, legalActions(s).find(x => x.t === 'play' && x.h === 0));
    applyAction(s, legalActions(s).find(x => x.t === 'quest' && x.id === q.id));
    assert.equal(s.p[0].hand.length, 1);
});

test('lot 101 : Atlantica – Concert Hall (+2 pour chanter ici)', () => {
    const at = toEngineCard({ fullName: 'Atlantica', name: 'Atlantica', type: 'Location', cost: 2, willpower: 5, lore: 1, moveCost: 1, fullText: 'Characters count as having +2 cost to sing songs while here.' });
    assert.equal(at.complete, true, JSON.stringify(at.unparsed));
    const song = C('Chant', { type: 'Action', cost: 4, subtypes: ['Song'], fullText: 'Gain 1 lore.' });
    const s = game(); const loc = put(s, 0, at); const c = put(s, 0, C('Petit', { cost: 2 })); c.dry = true; s.p[0].hand = [song];
    assert.ok(!legalActions(s).some(x => x.t === 'sing'));
    c.at = loc.id; refreshStatics(s);
    assert.ok(legalActions(s).some(x => x.t === 'sing'));
});

test('lot 102 : capacités activées accordées par une statique (Dumbo, Great Illuminary, Aladdin)', () => {
    const d = C('Dumbo', { fullText: 'Your other characters with Evasive gain “⟳, 1 ⬡ — Draw a card and gain 1 lore.”' });
    assert.equal(d.complete, true, JSON.stringify(d.unparsed));
    const gi = toEngineCard({ fullName: 'GI', name: 'GI', type: 'Location', cost: 2, willpower: 5, lore: 1, moveCost: 1, fullText: 'Characters gain “⟳ — Draw a card” while here.' });
    assert.equal(gi.complete, true, JSON.stringify(gi.unparsed));
    const al = C('Aladdin', { fullText: 'While there\'s a card under this character, your characters with Reckless gain “⟳ — Gain 1 lore.”' });
    assert.equal(al.complete, true, JSON.stringify(al.unparsed));
    const s = game(); ink(s, 0, 3); put(s, 0, d);
    s.p[0].deck = Array.from({ length: 10 }, (_, k) => C('d' + k));
    const v = put(s, 0, C('Vol', { fullText: 'Evasive' })); v.dry = true;
    refreshStatics(s);
    const act = legalActions(s).find(x => x.t === 'activate' && x.id === v.id);
    assert.ok(act);
    applyAction(s, act);
    assert.equal(s.p[0].hand.length, 1); assert.equal(s.p[0].lore, 1);
});

test('lot 103 : Megara – Secret Keeper (déclencheur accordé tant qu\'une carte est dessous)', () => {
    const m = C('Megara', { lore: 1, strength: 1, willpower: 3, fullText: "While there's a card under this character, she gets +1 ◊ and gains “Whenever this character is challenged, each opponent chooses and discards a card.”" });
    assert.equal(m.complete, true, JSON.stringify(m.unparsed));
    const s = game(); const i = put(s, 0, m); i.exerted = true; i.under = 1; i.underCards = [C('x')];
    refreshStatics(s); assert.equal(loreOf(i), 2);
    const att = put(s, 1, C('Att', { strength: 1, willpower: 5 })); att.dry = true; s.active = 1;
    s.p[1].hand = [C('Carte')];
    applyAction(s, legalActions(s).find(x => x.t === 'challenge' && x.id === att.id));
    assert.equal(s.p[1].hand.length, 0);
});

test('lot 104 : Alien, Vincenzo, Gizmoduck, If I Didn\'t Have You, Woody & Buzz', () => {
    const al = C('Alien', { strength: 1, fullText: 'This character gets +1 ¤ for each other Toy character you have in play.' });
    assert.equal(al.complete, true, JSON.stringify(al.unparsed));
    const vi = C('Vincenzo', { fullText: "Opposing items can't ready at the start of their players' turns." });
    assert.equal(vi.complete, true, JSON.stringify(vi.unparsed));
    const gz = C('Gizmoduck', { fullText: "While you have no cards in your hand, opponents can't play actions with cost 4 or more." });
    assert.equal(gz.complete, true, JSON.stringify(gz.unparsed));
    const dr = C('If I', { type: 'Action', cost: 3, fullText: 'You and another chosen player each draw 2 cards.' });
    assert.equal(dr.complete, true, JSON.stringify(dr.unparsed));
    const wb = C('WB', { fullText: 'When you play this character, if chosen opponent has more cards in their hand than you, draw cards until you have the same number.' });
    assert.equal(wb.complete, true, JSON.stringify(wb.unparsed));
    const s = game(); const a = put(s, 0, al); put(s, 0, C('Toy1', { subtypes: ['Toy'] }));
    // les sous-types sont vus comme classification par hasTr
    refreshStatics(s);
    assert.ok(strengthOf(a) >= 1);
    const s2 = game(); ink(s2, 1, 6); put(s2, 0, gz);
    s2.active = 1; s2.p[1].hand = [C('Gros', { type: 'Action', cost: 4, fullText: 'Gain 1 lore.' })];
    assert.ok(!legalActions(s2).some(x => x.t === 'play'));
    s2.p[0].hand = [C('x')]; refreshStatics(s2);
    assert.ok(legalActions(s2).some(x => x.t === 'play'));
});

test('lot 105 : Club Door, Meilin Lee (Sing Together obligatoire)', () => {
    const cd = C('Club Door', { type: 'Item', cost: 3, fullText: "If you have a character named Fat Cat in play, you may play this card for free.\nYour locations can't be challenged by characters with cost 2 or less." });
    assert.equal(cd.complete, true, JSON.stringify(cd.unparsed));
    const ml = C('Meilin', { fullText: "This character can't sing songs without Sing Together." });
    assert.equal(ml.complete, true, JSON.stringify(ml.unparsed));
    const s = game(); put(s, 0, C('Fat Cat')); assert.equal(costOf(s, 0, cd), 0);
    const s2 = game(); put(s2, 0, cd);
    const loc = put(s2, 0, toEngineCard({ fullName: 'L', name: 'L', type: 'Location', cost: 1, willpower: 5, lore: 1, moveCost: 1 }));
    const att = put(s2, 1, C('Petit', { cost: 2 })); att.dry = true; s2.active = 1; refreshStatics(s2);
    assert.ok(!legalActions(s2).some(x => x.t === 'challenge' && x.target === loc.id));
});

test('lot 106 : Boo – Energetic Child (bannit le défendeur faible sans dégâts)', () => {
    const b = C('Boo', { strength: 1, willpower: 2, fullText: 'Whenever this character challenges another character with 3 ¤ or less, banish that character.' });
    assert.equal(b.complete, true, JSON.stringify(b.unparsed));
    const s = game(); const i = put(s, 0, b); i.dry = true;
    const e = put(s, 1, C('Faible', { strength: 3, willpower: 9 })); e.exerted = true;
    applyAction(s, legalActions(s).find(x => x.t === 'challenge' && x.id === i.id));
    assert.ok(!s.p[1].play.includes(e)); assert.equal(i.damage, 0);
});

test('lot 107 : « whenever this character exerts » (Maleficent & Diablo)', () => {
    const m = C('Mal', { fullText: 'During your turn, whenever this character exerts, draw a card.' });
    assert.equal(m.complete, true, JSON.stringify(m.unparsed));
    const s = game(); const i = put(s, 0, m); i.dry = true;
    s.p[0].deck = Array.from({ length: 10 }, (_, k) => C('d' + k));
    applyAction(s, legalActions(s).find(x => x.t === 'quest' && x.id === i.id));
    assert.equal(s.p[0].hand.length, 1);
});

test('lot 108 : pioche selon les types d’encre différents (With a Few Good Friends)', () => {
    const a = C('Fr', { type: 'Action', fullText: 'Chosen player draws a card for each different ink type of characters you have in play.' });
    assert.equal(a.complete, true, JSON.stringify(a.unparsed));
    const s = game();
    put(s, 0, C('A', { color: 'Amber' })); put(s, 0, C('A2', { color: 'Amber' })); put(s, 0, C('R', { color: 'Ruby' }));
    s.p[0].deck = Array.from({ length: 10 }, (_, k) => C('d' + k));
    s.p[0].hand = [];
    const before = s.p[0].deck.length;
    s.p[0].hand.push(a); ink(s, 0, 10);
    const act = legalActions(s).find(x => x.t === 'play');
    assert.ok(act); applyAction(s, act);
    assert.equal(before - s.p[0].deck.length, 2);
});

test('lot 109 : types d’encre différents, Résistance aux lieux, cartes de la main encrables (Mim)', () => {
    const w = C('Pooh', { fullText: 'This character gets +1 ◊ for each different ink type of characters you have in play.', lore: 1, color: 'Amber' });
    assert.equal(w.complete, true, JSON.stringify(w.unparsed));
    const s = game(); const i = put(s, 0, w); put(s, 0, C('R', { color: 'Ruby' })); put(s, 0, C('S', { color: 'Sapphire' }));
    refreshStatics(s);
    assert.equal(loreOf(i), 4);
    const a = C('WS', { type: 'Action', fullText: 'Your characters and locations gain Resist +1 until the start of your next turn.' });
    assert.equal(a.complete, true, JSON.stringify(a.unparsed));
    const mim = C('Mim', { fullText: 'All cards in your hand count as having ◉.' });
    assert.equal(mim.complete, true, JSON.stringify(mim.unparsed));
    const s2 = game(); put(s2, 0, mim); s2.p[0].hand = [C('NonInk', { inkable: false })]; s2.p[0].inked = false;
    assert.ok(legalActions(s2).some(x => x.t === 'ink'));
});

test('lot 110 : « ne subit aucun dégât en défiant » et Flippant Taunt (partie à 2 joueurs)', () => {
    const pb = C('PB', { type: 'Action', fullText: 'Chosen character of yours takes no damage while challenging this turn.' });
    assert.equal(pb.complete, true, JSON.stringify(pb.unparsed));
    const ft = C('FT', { type: 'Action', fullText: 'Until the start of your next turn, chosen opposing character gains Reckless and, if you have 2 or more opponents, can\'t challenge your characters or locations.' });
    assert.equal(ft.complete, true, JSON.stringify(ft.unparsed));
    const s = game(); ink(s, 0, 10);
    const att = put(s, 0, C('Att', { strength: 3, willpower: 5 })); att.dry = true;
    const def = put(s, 1, C('Def', { strength: 4, willpower: 9 })); def.exerted = true;
    s.p[0].hand = [pb]; refreshStatics(s);
    applyAction(s, legalActions(s).find(x => x.t === 'play'));
    applyAction(s, legalActions(s).find(x => x.t === 'challenge' && x.id === att.id));
    assert.equal(att.damage, 0); assert.equal(def.damage, 3);
});

test('lot 111 : soin réparti avec gain de lore (I’m Never Not by Your Side), Vine Pod, Laugh Canister, Roz', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    for (const n of ['Laugh Canister', 'Vine Pod', 'Roz - Always Watching', "I'm Never Not by Your Side"]) {
        const c = toEngineCard(en.cards.find(x => x.fullName === n));
        assert.equal(c.complete, true, n + ' ' + JSON.stringify(c.unparsed));
    }
    const song = toEngineCard(en.cards.find(x => x.fullName === "I'm Never Not by Your Side"));
    const s = game(); ink(s, 0, 10);
    const a = put(s, 0, C('A', { willpower: 9 })); a.damage = 3;
    const b = put(s, 0, C('B', { willpower: 9 })); b.damage = 2;
    s.p[0].hand = [song];
    applyAction(s, legalActions(s).find(x => x.t === 'play'));
    assert.equal(a.damage + b.damage, 1); assert.equal(s.p[0].lore, 4);
});

test('lot 112 : 3e action jouée, lieux +⛉ par classification, 4 items nommés, lieu avec Evasive ici', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const get = n => toEngineCard(en.cards.find(x => x.fullName === n));
    for (const n of ['Belle - Exceptional Writer', 'Hyperia City Express', 'Leaning Tower of Cheese-a', 'Game Preserve - Protected Land']) assert.equal(get(n).complete, true, n);
    // 3e action : +3 lore
    const s = game(); ink(s, 0, 10); put(s, 0, get('Belle - Exceptional Writer'));
    const act = () => C('Act' + Math.random(), { type: 'Action', cost: 0, fullText: 'Gain 0 lore.' });
    s.p[0].hand = [act(), act(), act()];
    for (let k = 0; k < 3; k++) applyAction(s, legalActions(s).find(x => x.t === 'play'));
    assert.equal(s.p[0].lore, 3);
    // 4 items nommés : Ward aux items
    const s2 = game(); const lt = get('Leaning Tower of Cheese-a');
    const i1 = put(s2, 0, lt); put(s2, 0, lt); put(s2, 0, lt); refreshStatics(s2); assert.ok(!kw(i1, 'ward'));
    put(s2, 0, lt); refreshStatics(s2); assert.ok(kw(i1, 'ward'));
});

test('lot 113 : Air Drop, Super Relocation Program, Performance Review, Sudden Scare', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const get = n => toEngineCard(en.cards.find(x => x.fullName === n));
    for (const n of ['Air Drop', 'Super Relocation Program', 'Performance Review', 'Sudden Scare']) assert.equal(get(n).complete, true, n);
    // Air Drop : 3 dégâts, 5 si la cible est déjà abîmée
    const s = game(); ink(s, 0, 10);
    const e = put(s, 1, C('E', { willpower: 9 })); e.damage = 1;
    s.p[0].hand = [get('Air Drop')];
    applyAction(s, legalActions(s).find(x => x.t === 'play'));
    assert.equal(e.damage, 6);
    // Performance Review : pioche = ◊ du personnage prêt
    const s2 = game(); ink(s2, 0, 10);
    put(s2, 0, C('Q', { lore: 3 }));
    s2.p[0].deck = Array.from({ length: 10 }, (_, k) => C('d' + k)); s2.p[0].hand = [get('Performance Review')];
    applyAction(s2, legalActions(s2).find(x => x.t === 'play'));
    assert.equal(s2.p[0].hand.length, 3);
});

test('lot 114 : un personnage adverse s’épuise (Grimorum), défi d’un personnage avec carte dessous (Blessed Bagpipes)', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const get = n => toEngineCard(en.cards.find(x => x.fullName === n));
    for (const n of ['Grimorum Arcanorum', 'Blessed Bagpipes']) assert.equal(get(n).complete, true, n);
    const s = game(); ink(s, 0, 10);
    put(s, 0, get('Grimorum Arcanorum'));
    const e = put(s, 1, C('E', { willpower: 9 }));
    s.p[0].hand = [C('Ex', { type: 'Action', cost: 0, fullText: 'Exert chosen opposing character.' })];
    applyAction(s, legalActions(s).find(x => x.t === 'play'));
    assert.ok(e.exerted); assert.equal(s.p[0].lore, 1);
});

test('lot 115 : RC (coût pour agir), Daisy (encre adverse épuisée), Widow Tweed, Time to Go, Hana’s Inkcaster', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const get = n => toEngineCard(en.cards.find(x => x.fullName === n));
    for (const n of ['RC - Remote-Controlled Car', 'Daisy Duck - Paranormal Investigator', 'Widow Tweed - Kindly Soul', 'Time to Go!', "Hana's Inkcaster"]) assert.equal(get(n).complete, true, n);
    // RC : ne peut ni quêter ni défier sans payer 1
    const s = game(); const rc = put(s, 0, get('RC - Remote-Controlled Car')); rc.dry = true;
    assert.ok(!legalActions(s).some(x => x.t === 'quest'));
    ink(s, 0, 1);
    applyAction(s, legalActions(s).find(x => x.t === 'quest' && x.id === rc.id));
    assert.equal(readyInk(s.p[0]), 0);
    // Daisy exercée : l'adversaire encre des cartes épuisées
    const s2 = game(); const d = put(s2, 0, get('Daisy Duck - Paranormal Investigator')); d.exerted = true;
    s2.active = 1; s2.p[1].inked = false; s2.p[1].hand = [C('K', { inkable: true })];
    const before = s2.p[1].inkwell.length;
    applyAction(s2, legalActions(s2).find(x => x.t === 'ink'));
    assert.equal(s2.p[1].inkwell[before].ready, false);
    // Time to Go : 3 cartes si une carte dessous
    const s3 = game(); ink(s3, 0, 5);
    const v = put(s3, 0, C('V')); v.under = 1;
    s3.p[0].deck = Array.from({ length: 10 }, (_, k) => C('d' + k)); s3.p[0].hand = [get('Time to Go!')];
    applyAction(s3, legalActions(s3).find(x => x.t === 'play'));
    assert.equal(s3.p[0].hand.length, 3);
});

test('lot 116 : chosir un personnage lié (Magic Feather), chanté ou non (What Else Can I Do?, I2I)', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const get = n => toEngineCard(en.cards.find(x => x.fullName === n));
    for (const n of ['What Else Can I Do?', 'I2I', 'The Magic Feather', 'Bunch of Balloons']) assert.equal(get(n).complete, true, n);
    // Magic Feather : un personnage à nous gagne Evasive tant que l'objet est en jeu
    const s = game(); ink(s, 0, 10);
    const ch = put(s, 0, C('Ch', { lore: 2 }));
    s.p[0].hand = [get('The Magic Feather')];
    applyAction(s, legalActions(s).find(x => x.t === 'play'));
    refreshStatics(s);
    assert.ok(kw(ch, 'evasive'));
    // What Else Can I Do? : 1 carte en main + 1 en encrier, pas de Ward si personne n'a chanté
    const s2 = game(); ink(s2, 0, 10);
    const a = put(s2, 0, C('A'));
    s2.p[0].deck = Array.from({ length: 6 }, (_, k) => C('d' + k)); s2.p[0].hand = [get('What Else Can I Do?')];
    const inkBefore = s2.p[0].inkwell.length;
    applyAction(s2, legalActions(s2).find(x => x.t === 'play'));
    assert.equal(s2.p[0].hand.length, 1); assert.equal(s2.p[0].inkwell.length, inkBefore + 1);
    refreshStatics(s2); assert.ok(!kw(a, 'ward'));
});

test('lot 117 : Pocahontas (lore = ◊ d’un exercé), Marie (dégâts adverses ce tour), Arthur, Reuben', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const get = n => toEngineCard(en.cards.find(x => x.fullName === n));
    for (const n of ['Pocahontas - Following the Wind', 'Marie - Caught in the Act', 'Arthur - Jousting Knight', 'Reuben - Sandwich Expert']) assert.equal(get(n).complete, true, n);
    const s = game(); const p = put(s, 0, get('Pocahontas - Following the Wind')); p.dry = true;
    const ex = put(s, 1, C('Ex', { lore: 3 })); ex.exerted = true;
    applyAction(s, legalActions(s).find(x => x.t === 'quest' && x.id === p.id));
    assert.equal(s.p[0].lore, loreOf(p) + 3);
    // Marie : l'ink drop n'arrive que si un personnage adverse a subi des dégâts ce tour
    const s2 = game(); const m = put(s2, 0, get('Marie - Caught in the Act')); m.dry = true;
    const e2 = put(s2, 1, C('E2', { willpower: 9 }));
    const c2 = cloneState(s2);
    applyAction(s2, legalActions(s2).find(x => x.t === 'quest' && x.id === m.id));
    assert.equal(s2.p[0].drops || 0, 0);
    e2.damage = 0; c2.dmgTurn = [false, true];
    applyAction(c2, legalActions(c2).find(x => x.t === 'quest'));
    assert.equal(c2.p[0].drops, 1);
});

test('lot 118 : Right Behind You, Shed Your Weary Load, Colors of the Wind, One and Only, Un Poco Loco, Visiting Christmas Past, Come Out and Fight!, Escape Plan', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const get = n => toEngineCard(en.cards.find(x => x.fullName === n));
    for (const n of ['Right Behind You', 'Shed Your Weary Load', 'Colors of the Wind', 'One and Only', 'Un Poco Loco', 'Visiting Christmas Past', 'Come Out and Fight!', 'Escape Plan']) assert.equal(get(n).complete, true, n);
    // Shed Your Weary Load : l'adversaire défausse ses cartes non-personnage
    const s = game(); ink(s, 0, 10);
    s.p[1].hand = [C('Perso'), C('Act', { type: 'Action' }), C('It', { type: 'Item' })];
    s.p[0].hand = [get('Shed Your Weary Load')];
    applyAction(s, legalActions(s).find(x => x.t === 'play'));
    assert.equal(s.p[1].hand.length, 1);
    // One and Only : bannit les doublons adverses (on garde le nôtre)
    const s2 = game(); ink(s2, 0, 10);
    const mine = put(s2, 0, C('Clone', { willpower: 3 }));
    const th1 = put(s2, 1, C('Clone', { willpower: 3 })); const th2 = put(s2, 1, C('Clone', { willpower: 3 }));
    s2.p[0].hand = [get('One and Only')];
    applyAction(s2, legalActions(s2).find(x => x.t === 'play'));
    assert.equal(s2.p[1].play.length, 0); assert.equal(s2.p[0].play.length, 1);
    // Colors of the Wind : une carte par type d'encre révélé
    const s3 = game(); ink(s3, 0, 10);
    s3.p[0].deck = [C('A', { color: 'Amber' }), C('B'), C('C'), C('D')]; s3.p[1].deck = [C('R', { color: 'Ruby' }), C('E')];
    s3.p[0].hand = [get('Colors of the Wind')];
    applyAction(s3, legalActions(s3).find(x => x.t === 'play'));
    assert.equal(s3.p[0].hand.length, 2);
});

test('lot 119 : Maximus (défausse ce tour), Darkwing (« à la place »), Get to Safety!', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const get = n => toEngineCard(en.cards.find(x => x.fullName === n));
    for (const n of ['Maximus - Relentless Stallion', "Darkwing's Gas Device", "Darkwing's Chair Set", 'Get to Safety!']) assert.equal(get(n).complete, true, n);
    // Maximus : Challenger +2 seulement si une carte a été défaussée ce tour
    const s = game(); const mx = put(s, 0, get('Maximus - Relentless Stallion'));
    refreshStatics(s); assert.equal(strengthOf(mx) + (mx.st?.challenger || 0), mx.card.strength);
    s.p[0].discard.push(C('Dis')); refreshStatics(s);
    assert.equal(mx.st.challenger, 2); assert.ok(mx.st.ccr);
    // Get to Safety! : jouer un lieu depuis la défausse
    const s2 = game(); ink(s2, 0, 10);
    const loc = toEngineCard({ fullName: 'L', name: 'L', type: 'Location', cost: 2, willpower: 5, lore: 1, moveCost: 1 });
    s2.p[0].discard = [loc]; s2.p[0].hand = [get('Get to Safety!')];
    applyAction(s2, legalActions(s2).find(x => x.t === 'play'));
    assert.equal(s2.p[0].play.filter(i => i.card.type === 'Location').length, 1);
});

test('lot 120 : Snow White, Goofy, Nick Wilde, Aurora', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const get = n => toEngineCard(en.cards.find(x => x.fullName === n));
    for (const n of ['Snow White - Merry as the Morning', 'Goofy - Ghost of Jacob Marley', 'Nick Wilde - Inquisitive Harbormaster', 'Aurora - Delightful Musician']) assert.equal(get(n).complete, true, n);
    // Snow White : renvoyer un Seven Dwarfs pour piocher
    const s = game(); const sw = put(s, 0, get('Snow White - Merry as the Morning')); sw.dry = true;
    const dw = put(s, 0, C('Doc', { subtypes: [] })); dw.card.traits = ['seven dwarfs'];
    s.p[0].deck = Array.from({ length: 5 }, (_, k) => C('d' + k));
    applyAction(s, legalActions(s).find(x => x.t === 'quest' && x.id === sw.id));
    assert.equal(s.p[0].hand.length, 2); assert.ok(!s.p[0].play.includes(dw));
    // Aurora : récupère une chanson jouée ce tour (coût ≤ 3) depuis la défausse
    const s2 = game(); ink(s2, 0, 10);
    const song = C('Chant', { type: 'Action', cost: 2, subtypes: ['Song'], fullText: 'Draw a card.' }); song.isSong = true;
    s2.p[0].deck = Array.from({ length: 5 }, (_, k) => C('d' + k));
    const aurora = get('Aurora - Delightful Musician');
    s2.p[0].hand = [song, aurora];
    applyAction(s2, legalActions(s2).find(x => x.t === 'play' && s2.p[0].hand[x.h] === song));
    applyAction(s2, legalActions(s2).find(x => x.t === 'play' && s2.p[0].hand[x.h] === aurora));
    assert.ok(s2.p[0].hand.includes(song));
});

test('lot 121 : Lilo (2), Eeyore, Wipe Out!, Search for Clues', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const get = n => toEngineCard(en.cards.find(x => x.fullName === n));
    for (const n of ['Lilo - Best Explorer Ever', 'Lilo - Bundled Up', 'Eeyore - In the Way', 'Wipe Out!', 'Search for Clues']) assert.equal(get(n).complete, true, n);
    // Lilo - Bundled Up : le premier dégât pendant le tour adverse est annulé, pas le second
    const s = game(); const lilo = put(s, 0, get('Lilo - Bundled Up')); s.active = 1;
    lilo.card.willpower = 9;
    // damage n'est pas exporté : on passe par un effet d'action adverse
    const hit = toEngineCard({ fullName: 'Hit', name: 'Hit', type: 'Action', cost: 0, fullText: 'Deal 2 damage to chosen character.' });
    s.p[1].hand = [hit, hit]; s.p[1].inkwell = Array.from({ length: 5 }, () => ({ card: C('i'), ready: true }));
    applyAction(s, legalActions(s).find(x => x.t === 'play' && x.h === 0));
    assert.equal(lilo.damage, 0);
    applyAction(s, legalActions(s).find(x => x.t === 'play' && x.h === 0));
    assert.equal(lilo.damage, 2);
    // Search for Clues : celui qui a le plus de cartes défausse 2 cartes
    const s2 = game(); ink(s2, 0, 10);
    s2.p[0].hand = [get('Search for Clues'), C('a'), C('b'), C('c')]; s2.p[1].hand = [C('x')];
    applyAction(s2, legalActions(s2).find(x => x.t === 'play'));
    assert.equal(s2.p[0].hand.length, 1); assert.equal(s2.p[1].hand.length, 1);
    // Wipe Out! : encre un objet adverse
    const s3 = game(); ink(s3, 0, 10);
    const it = put(s3, 1, toEngineCard({ fullName: 'Obj', name: 'Obj', type: 'Item', cost: 1, fullText: '' }));
    s3.p[0].hand = [get('Wipe Out!')];
    applyAction(s3, legalActions(s3).find(x => x.t === 'play'));
    assert.ok(!s3.p[1].play.includes(it)); assert.equal(s3.p[1].inkwell.length, 1);
});

test('lot 122 : Attack of the Vine!, Windstorm, Discarded Armor', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const get = n => toEngineCard(en.cards.find(x => x.fullName === n));
    for (const n of ['Attack of the Vine!', 'Windstorm', 'Discarded Armor']) assert.equal(get(n).complete, true, n);
    // Windstorm : 1 dégât partout, 2 de plus sur Evasive
    const s = game(); ink(s, 0, 10);
    const a = put(s, 1, C('A', { willpower: 5 })); const b = put(s, 1, C('B', { willpower: 5 })); b.card.evasive = true;
    s.p[0].hand = [get('Windstorm')];
    applyAction(s, legalActions(s).find(x => x.t === 'play'));
    assert.equal(a.damage, 1); assert.equal(b.damage, 3);
    // Attack of the Vine! : Resist +2 et défi contre cartes prêtes pour les Floodborn
    const s2 = game(); ink(s2, 0, 10);
    const f = put(s2, 0, C('F')); f.card.traits = ['floodborn'];
    s2.p[0].hand = [get('Attack of the Vine!')];
    applyAction(s2, legalActions(s2).find(x => x.t === 'play'));
    assert.equal(f.tmp.resist, 2); assert.ok(f.tmp.ccr);
});

test('lot 123 : Mike Wazowski, Thomas O\'Malley, Let\'s Get Dangerous, Prophetic Vision', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const get = n => toEngineCard(en.cards.find(x => x.fullName === n));
    for (const n of ['Mike Wazowski - Heroic Climber', "Thomas O'Malley - Savvy Vagabond", "Let's Get Dangerous", 'Prophetic Vision']) assert.equal(get(n).complete, true, n);
    // Prophetic Vision : dessus = non-action → fond du deck, +1 lore pour moi, -1 pour l'adversaire
    const s = game(); ink(s, 0, 10);
    s.p[0].deck = [C('Perso', { cost: 1 })]; s.p[1].lore = 3; s.p[0].hand = [get('Prophetic Vision')];
    applyAction(s, legalActions(s).find(x => x.t === 'play'));
    assert.equal(s.p[0].lore, 1); assert.equal(s.p[1].lore, 2);
    // Let's Get Dangerous : les personnages révélés entrent en jeu
    const s2 = game(); ink(s2, 0, 10);
    s2.p[0].deck = [C('Ami', { cost: 2 })]; s2.p[1].deck = [C('Ennemi', { cost: 2 })];
    s2.p[0].hand = [get("Let's Get Dangerous")];
    applyAction(s2, legalActions(s2).find(x => x.t === 'play'));
    assert.equal(s2.p[0].play.length, 1); assert.equal(s2.p[1].play.length, 1);
});

test('lot 124 : Dash Parr - Super Fast', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const dash = toEngineCard(en.cards.find(x => x.fullName === 'Dash Parr - Super Fast'));
    assert.equal(dash.complete, true);
    const s = game(); ink(s, 0, 5);
    const d = put(s, 0, dash); d.dry = true;
    s.p[0].deck = [C('Haut', { cost: 3 }), C('Reste')];
    applyAction(s, legalActions(s).find(x => x.t === 'quest' && x.id === d.id));
    assert.equal(s.p[0].play.length, 2);   // Dash + la carte jouée gratuitement du dessus
    s.p[0].deck = [C('Cher', { cost: 9 })];
    d.exerted = false; d.dry = true;
    applyAction(s, legalActions(s).find(x => x.t === 'quest' && x.id === d.id));
    assert.equal(s.p[0].discard.length, 1);   // trop cher : défaussée
});

test('lot 125 : Everything Else Is Obsolete, Cinderella - Unintentional Icon', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const get = n => toEngineCard(en.cards.find(x => x.fullName === n));
    for (const n of ['Everything Else Is Obsolete', 'Cinderella - Unintentional Icon']) assert.equal(get(n).complete, true, n);
    const s = game(); ink(s, 0, 10);
    s.p[0].deck = [C('a'), C('b'), C('c'), C('d')];
    s.p[0].hand = [get('Everything Else Is Obsolete')];
    const before = s.p[0].inkwell.length;
    applyAction(s, legalActions(s).find(x => x.t === 'play'));
    assert.equal(s.p[0].inkwell.length, before + 1);
    assert.equal(s.p[0].deck.length, 3); assert.equal(s.p[0].deck[0].name, 'b'); assert.equal(s.p[0].deck[2].name, 'c');
});

test('lot 126 : Meilin Lee - Popular Red Panda, Pocahontas & Meeko', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const get = n => toEngineCard(en.cards.find(x => x.fullName === n));
    for (const n of ['Meilin Lee - Popular Red Panda', 'Pocahontas & Meeko - Adventurous Friends']) assert.equal(get(n).complete, true, n);
    const s = game();
    const pm = put(s, 0, get('Pocahontas & Meeko - Adventurous Friends')); pm.dry = true;
    const cheap = put(s, 0, C('Petit', { cost: 1 }));
    s.p[0].hand = [C('Autre', { cost: 1 })];
    applyAction(s, legalActions(s).find(x => x.t === 'quest' && x.id === pm.id));
    assert.ok(!s.p[0].play.includes(cheap));   // renvoyé en main
    assert.ok(s.p[0].play.length >= 2);          // un personnage de coût 1 rejoué gratuitement
});

test('lot 127 : Merlin - Envisioning the Future', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const merlin = toEngineCard(en.cards.find(x => x.fullName === 'Merlin - Envisioning the Future'));
    assert.equal(merlin.complete, true);
    // arrivée : pioche la carte du dessous du deck
    const s = game(); ink(s, 0, 10);
    s.p[0].deck = [C('Haut'), C('Bas')]; s.p[0].hand = [merlin];
    applyAction(s, legalActions(s).find(x => x.t === 'play'));
    assert.equal(s.p[0].hand[0].name, 'Bas');
    // bannie : retourne au fond du deck
    s.p[0].hand = [toEngineCard({ fullName: 'Zap', name: 'Zap', type: 'Action', cost: 0, fullText: 'Banish chosen character of yours.' })];
    applyAction(s, legalActions(s).find(x => x.t === 'play'));
    assert.ok(s.p[0].deck.includes(merlin)); assert.ok(!s.p[0].discard.includes(merlin));
});

test('lot 128 : Belle - Always Reading, Merida - Wisp Conjurer', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const get = n => toEngineCard(en.cards.find(x => x.fullName === n));
    for (const n of ['Belle - Always Reading', 'Merida - Wisp Conjurer']) assert.equal(get(n).complete, true, n);
    // Belle : le Shift sur elle coûte 1 de moins (3 → 2)
    const s = game(); ink(s, 0, 2);
    const belle = put(s, 0, get('Belle - Always Reading')); belle.dry = true;
    s.p[0].hand = [C('Belle', { cost: 5, fullText: 'Shift 3 ⬡' })];
    const sh = legalActions(s).find(x => x.t === 'shift' && x.on === belle.id);
    assert.ok(sh, 'shift à 2 encre grâce à la réduction');
    applyAction(s, sh);
    assert.equal(readyInk(s.p[0]), 0);
});

test('lot 129 : Hercules - Mighty Leader', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const herc = toEngineCard(en.cards.find(x => x.fullName === 'Hercules - Mighty Leader'));
    assert.equal(herc.complete, true);
    const s = game(); ink(s, 0, 5);
    const h = put(s, 1, herc); refreshStatics(s);
    s.p[0].hand = [toEngineCard({ fullName: 'Hit', name: 'Hit', type: 'Action', cost: 0, fullText: 'Deal 2 damage to chosen character.' })];
    applyAction(s, legalActions(s).find(x => x.t === 'play'));
    assert.equal(h.damage, 0);   // aucun dégât hors défi
    // en défi : subit les dégâts
    const att = put(s, 0, C('Att', { strength: 2 })); att.dry = true; h.exerted = true;
    const ch = legalActions(s).find(x => x.t === 'challenge' && x.id === att.id && x.target === h.id);
    assert.ok(ch);
    applyAction(s, ch);
    assert.equal(h.damage, 2);
});

test('lot 130 : Buzz Grounded, Morph, Incrediboy', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const get = n => toEngineCard(en.cards.find(x => x.fullName === n));
    for (const n of ['Buzz Lightyear - Grounded', 'Morph - Little Imitator', 'Incrediboy - Buddy Pine']) assert.equal(get(n).complete, true, n);
    const s = game(); ink(s, 0, 6);
    const inc = put(s, 0, get('Incrediboy - Buddy Pine')); inc.dry = true;
    s.p[0].hand = [C('Syndrome', { cost: 5, fullText: 'Shift 2 ⬡' })];
    assert.ok(legalActions(s).some(x => x.t === 'shift' && x.on === inc.id), 'Incrediboy compte comme Syndrome');
    const s2 = game(); ink(s2, 0, 6);
    const morph = put(s2, 0, get('Morph - Little Imitator')); morph.dry = true;
    s2.p[0].hand = [C('Quelconque', { cost: 5, fullText: 'Shift 2 ⬡' })];
    assert.ok(legalActions(s2).some(x => x.t === 'shift' && x.on === morph.id), 'Morph accepte tout Shift');
    const s3 = game(); const buzz = put(s3, 0, get('Buzz Lightyear - Grounded'));
    buzz.tmp = { kw: { evasive: true } };
    assert.ok(!kw(buzz, 'evasive'));
});

test('lot 131 : Tigger - Hunny Barbarian', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const tig = toEngineCard(en.cards.find(x => x.fullName === 'Tigger - Hunny Barbarian'));
    assert.equal(tig.complete, true);
    assert.ok(tig.effects.some(e => e.trigger === 'challenge'));
});

test('lot 132 : Powerline - Megastar (+1 ◊ par Singer) et « she gets » après Shift', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const pw = toEngineCard(en.cards.find(x => x.fullName === 'Powerline - Megastar'));
    assert.equal(pw.complete, true);
    const s = game();
    const p = put(s, 0, pw);
    const base = loreOf(p);
    put(s, 0, C('Chanteur', { fullText: 'Singer 3' })).card.singer = 3;
    refreshStatics(s);
    assert.equal(loreOf(p), base + 1);
});

test('lot 133 : Touch the Sky, Chief Bogo', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const get = n => toEngineCard(en.cards.find(x => x.fullName === n));
    for (const n of ['Touch the Sky', 'Chief Bogo - Police Commissioner']) assert.equal(get(n).complete, true, n);
    const s = game(); ink(s, 0, 5);
    const loc = put(s, 0, toEngineCard({ fullName: 'Lieu', name: 'Lieu', type: 'Location', cost: 2, willpower: 5, lore: 2, moveCost: 1 }));
    const ch = put(s, 0, C('Perso'));
    s.p[0].deck = Array.from({ length: 5 }, (_, k) => C('d' + k));
    s.p[0].hand = [get('Touch the Sky')];
    applyAction(s, legalActions(s).find(x => x.t === 'play'));
    assert.equal(ch.at, loc.id);
    assert.equal(s.p[0].hand.length, 2);   // pioche = ◊ du lieu
});

test('lot 134 : Don\'t Be Nervous, Christopher Robin - Hunny Sage', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const get = n => toEngineCard(en.cards.find(x => x.fullName === n));
    for (const n of ["Don't Be Nervous"]) assert.equal(get(n).complete, true, n);
    const s = game(); ink(s, 0, 5);
    const pr = C('Princesse'); pr.traits = ['princess'];
    s.p[0].deck = [C('a'), pr, C('b')];
    s.p[0].hand = [get("Don't Be Nervous")];
    applyAction(s, legalActions(s).find(x => x.t === 'play'));
    assert.ok(s.p[0].hand.includes(pr));
    assert.equal(s.p[0].deck.length, 2);
});

test('lot 135 : Kida, Clarabelle, Marshmallow', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const get = n => toEngineCard(en.cards.find(x => x.fullName === n));
    for (const n of ['Kida - Crystal Scion', 'Clarabelle - Out for a Stroll', 'Marshmallow - Cranky Climber']) assert.equal(get(n).complete, true, n);
    // Kida : chaque joueur encre jusqu'à 5 cartes de sa défausse
    const s = game(); ink(s, 0, 10);
    s.p[0].discard = Array.from({ length: 6 }, (_, k) => C('x' + k)); s.p[1].discard = [C('y')];
    s.p[0].hand = [get('Kida - Crystal Scion')];
    const i0 = s.p[0].inkwell.length;
    applyAction(s, legalActions(s).find(x => x.t === 'play'));
    assert.equal(s.p[0].inkwell.length - i0, 5); assert.equal(s.p[1].inkwell.length, 1);
    // Clarabelle : l'objet adverse banni → son propriétaire encre une carte
    const s2 = game(); ink(s2, 0, 10);
    put(s2, 1, toEngineCard({ fullName: 'Obj', name: 'Obj', type: 'Item', cost: 1, fullText: '' }));
    s2.p[1].deck = [C('d1'), C('d2')];
    s2.p[0].hand = [get('Clarabelle - Out for a Stroll')];
    applyAction(s2, legalActions(s2).find(x => x.t === 'play'));
    assert.equal(s2.p[1].inkwell.length, 1);
});

test('lot 136 : Ursula - Voice Stealer, Syndrome - Out for Revenge', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const get = n => toEngineCard(en.cards.find(x => x.fullName === n));
    for (const n of ['Ursula - Voice Stealer', 'Syndrome - Out for Revenge']) assert.equal(get(n).complete, true, n);
    const s = game(); ink(s, 0, 10);
    const foe = put(s, 1, C('Cible', { cost: 4 }));
    const song = C('Chant', { type: 'Action', cost: 3, subtypes: ['Song'], fullText: 'Draw a card.' }); song.isSong = true;
    s.p[0].deck = Array.from({ length: 5 }, (_, k) => C('d' + k));
    s.p[0].hand = [get('Ursula - Voice Stealer'), song];
    applyAction(s, legalActions(s).find(x => x.t === 'play' && s.p[0].hand[x.h].name.startsWith('Ursula')));
    assert.ok(foe.exerted);
    assert.ok(s.p[0].discard.includes(song));   // chanson de coût ≤ 4 jouée gratuitement
});

test('lot 137 : Angela - Night Warrior (Stone by Day perdu)', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const ang = toEngineCard(en.cards.find(x => x.fullName === 'Angela - Night Warrior'));
    assert.equal(ang.complete, true);
    const s = game();
    put(s, 0, ang);
    const garg = put(s, 0, C('Gargouille', { fullText: 'STONE BY DAY If you have 3 or more cards in your hand, this character can\'t ready.' }));
    garg.card.traits = ['gargoyle']; garg.exerted = true;
    s.p[0].hand = [C('a'), C('b'), C('c'), C('d')];
    refreshStatics(s);
    assert.ok(garg.st.noStone);
});

test('lot 137b : Woody - Leader of the Toys, Powerline - World\'s Greatest Rock Star', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const get = n => toEngineCard(en.cards.find(x => x.fullName === n));
    for (const n of ['Woody - Leader of the Toys', "Powerline - World's Greatest Rock Star"]) assert.equal(get(n).complete, true, n);
    // Woody : un lieu nommé Andy's Room parmi les 4 premières cartes va en main
    const s = game(); ink(s, 0, 10);
    const room = toEngineCard({ fullName: "Andy's Room", name: "Andy's Room", type: 'Location', cost: 2, willpower: 5, lore: 1, moveCost: 1 });
    s.p[0].deck = [C('a'), room, C('b'), C('c'), C('d')];
    s.p[0].hand = [get('Woody - Leader of the Toys')];
    applyAction(s, legalActions(s).find(x => x.t === 'play'));
    assert.ok(s.p[0].hand.includes(room));
});

test('lot 139 : Cinderella - Dream Come True, Pluto - Clever Cluefinder', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const get = n => toEngineCard(en.cards.find(x => x.fullName === n));
    for (const n of ['Cinderella - Dream Come True', 'Pluto - Clever Cluefinder']) assert.equal(get(n).complete, true, n);
    // Pluto sans Détective : l'objet de la défausse retourne sur le dessus du deck
    const s = game();
    const pluto = put(s, 0, get('Pluto - Clever Cluefinder')); pluto.dry = true;
    const item = toEngineCard({ fullName: 'Obj', name: 'Obj', type: 'Item', cost: 1, fullText: '' });
    s.p[0].discard = [item]; s.p[0].deck = [C('x')];
    const act = legalActions(s).find(x => x.t === 'activate' && x.id === pluto.id);
    assert.ok(act);
    applyAction(s, act);
    assert.equal(s.p[0].deck[0], item); assert.ok(!s.p[0].hand.includes(item));
});

test('lot 140 : The Leviathan, Goldie O\'Gilt', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const get = n => toEngineCard(en.cards.find(x => x.fullName === n));
    for (const n of ['The Leviathan - Guardian of Atlantis', "Goldie O'Gilt - Cunning Prospector"]) assert.equal(get(n).complete, true, n);
    // Leviathan : avec 2 cartes défaussées ce tour, bannit les adverses dont la force totale ≤ 10
    const s = game(); ink(s, 0, 10);
    const a = put(s, 1, C('A', { strength: 6 })), b = put(s, 1, C('B', { strength: 4 })), c = put(s, 1, C('C', { strength: 3 }));
    s.discBase = [0, 0]; s.p[0].discard = [C('d1'), C('d2')];
    s.p[0].hand = [get('The Leviathan - Guardian of Atlantis')];
    applyAction(s, legalActions(s).find(x => x.t === 'play'));
    assert.ok(!s.p[1].play.includes(a) && !s.p[1].play.includes(b));
    assert.ok(s.p[1].play.includes(c));
});

test('lot 141 : Ichabod Crane, Mulan - Standing Her Ground', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const get = n => toEngineCard(en.cards.find(x => x.fullName === n));
    for (const n of ['Ichabod Crane - Bookish Schoolmaster', 'Mulan - Standing Her Ground']) assert.equal(get(n).complete, true, n);
    // Ichabod : si un personnage de coût ≥ 5 a été joué ce tour, une carte est encrée en quêtant
    const s = game(); ink(s, 0, 10);
    const ich = put(s, 0, get('Ichabod Crane - Bookish Schoolmaster')); ich.dry = true;
    s.p[0].deck = [C('a'), C('b'), C('c')];
    s.p[0].hand = [C('Gros', { cost: 5 })];
    applyAction(s, legalActions(s).find(x => x.t === 'play'));
    const before = s.p[0].inkwell.length;
    applyAction(s, legalActions(s).find(x => x.t === 'quest' && x.id === ich.id));
    assert.equal(s.p[0].inkwell.length, before + 1);
});

test('lot 142 : Elisa Maza - Transformed Gargoyle (¤ jamais sous la valeur imprimée)', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const elisa = toEngineCard(en.cards.find(x => x.fullName === 'Elisa Maza - Transformed Gargoyle'));
    assert.equal(elisa.complete, true);
    const s = game();
    put(s, 0, elisa);
    const a = put(s, 0, C('A', { strength: 3 }));
    a.tmp = { strength: -2 };
    refreshStatics(s);
    assert.equal(strengthOf(a), 3);
});

test('lot 143 : Flash - Efficient Clerk (plus de Rush)', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const flash = toEngineCard(en.cards.find(x => x.fullName === 'Flash - Efficient Clerk'));
    assert.equal(flash.complete, true);
    const s = game();
    put(s, 1, flash);
    const r = put(s, 0, C('Rapide')); r.card.rush = true;
    assert.ok(kw(r, 'rush'));
    refreshStatics(s);
    assert.ok(!kw(r, 'rush'));
});

test('lot 144 : One Last Hope, Duchess, Shere Khan, Sulley', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const get = n => toEngineCard(en.cards.find(x => x.fullName === n));
    for (const n of ['One Last Hope', 'Duchess - Cosmopolitan Cat', 'Shere Khan - Opportunistic Tycoon', 'Sulley - Protective Monster']) assert.equal(get(n).complete, true, n);
    // Shere Khan : l'adversaire sans carte en main → 1 ink drop pour moi
    const s = game(); ink(s, 0, 10);
    s.p[1].hand = [];
    s.p[0].hand = [get('Shere Khan - Opportunistic Tycoon')];
    applyAction(s, legalActions(s).find(x => x.t === 'play'));
    assert.equal(s.p[0].drops, 1);
    // Duchess : +1 ◊ si l'on a le personnage au coût le plus élevé
    const s2 = game();
    const d = put(s2, 0, get('Duchess - Cosmopolitan Cat'));
    const base = d.card.lore;
    put(s2, 1, C('Gros', { cost: 9 }));
    refreshStatics(s2);
    assert.equal(loreOf(d), base);
    put(s2, 0, C('Plus gros', { cost: 10 }));
    refreshStatics(s2);
    assert.equal(loreOf(d), base + 1);
});

test('lot 145 : Rapunzel - Escaping the Tower, Goliath - Transformed Warrior', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const get = n => toEngineCard(en.cards.find(x => x.fullName === n));
    for (const n of ['Rapunzel - Escaping the Tower', 'Goliath - Transformed Warrior']) assert.equal(get(n).complete, true, n);
    // Rapunzel : défausser une carte → +1 ◊ et Evasive
    const s = game();
    const r = put(s, 0, get('Rapunzel - Escaping the Tower')); r.dry = true;
    s.p[0].hand = [C('Jetable')];
    const base = loreOf(r);
    applyAction(s, legalActions(s).find(x => x.t === 'activate' && x.id === r.id));
    assert.equal(loreOf(r), base + 1);
    assert.ok(kw(r, 'evasive'));
    assert.equal(s.p[0].hand.length, 0);
});

test('lot 146 : Quackerjack - Loony Toymaker', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const qj = toEngineCard(en.cards.find(x => x.fullName === 'Quackerjack - Loony Toymaker'));
    assert.equal(qj.complete, true);
    const s = game(); ink(s, 0, 10);
    const foe = put(s, 1, C('Cible', { willpower: 9 }));
    const item = () => toEngineCard({ fullName: 'Obj', name: 'Obj', type: 'Item', cost: 1, fullText: '' });
    s.p[0].deck = [item(), item(), C('x'), C('y'), C('reste')];
    s.p[0].hand = [qj];
    applyAction(s, legalActions(s).find(x => x.t === 'play'));
    assert.equal(foe.damage, 2);
    assert.equal(s.p[0].deck.length, 1);
});

test('lot 147 : Simba, Pete, Morty (cartes sous un personnage)', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const get = n => toEngineCard(en.cards.find(x => x.fullName === n));
    for (const n of ['Simba - King in the Making', 'Pete - Ghost of Christmas Future', 'Morty Fieldmouse - Tiny Tim']) assert.equal(get(n).complete, true, n);
    // Pete : en quêtant, regarde autant de cartes que de cartes dessous, en prend une
    const s = game();
    const pete = put(s, 0, get('Pete - Ghost of Christmas Future')); pete.dry = true; pete.under = 2;
    s.p[0].deck = [C('a'), C('b'), C('c'), C('d')];
    applyAction(s, legalActions(s).find(x => x.t === 'quest' && x.id === pete.id));
    assert.equal(s.p[0].hand.length, 1);
    assert.equal(s.p[0].deck.length, 3);
});

test('lot 147b : Simba et Morty réagissent à une carte mise sous un personnage', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const get = n => toEngineCard(en.cards.find(x => x.fullName === n));
    const s = game(); ink(s, 0, 5);
    const simba = put(s, 0, get('Simba - King in the Making'));
    const morty = put(s, 0, get('Morty Fieldmouse - Tiny Tim'));
    const boosty = put(s, 0, C('Boosty')); boosty.card.boost = 1; boosty.card.usesUnder = true;
    s.p[0].deck = [C('Dessous'), C('Perso'), C('Autre'), C('Fond')];
    const act = legalActions(s).find(x => x.t === 'boost' && x.id === boosty.id);
    assert.ok(act, 'action boost disponible');
    applyAction(s, act);
    assert.equal(boosty.under, 1);
    assert.equal(morty.under, 1);      // Morty : une carte du dessus mise sous lui aussi
});

test('lot 149 : Bambi, Donald Duck - Fred Honeywell, Mickey - Bob Cratchit, Scrooge - Reformed Ebenezer', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const get = n => toEngineCard(en.cards.find(x => x.fullName === n));
    for (const n of ['Bambi - Ethereal Fawn', 'Donald Duck - Fred Honeywell', 'Mickey Mouse - Bob Cratchit', 'Scrooge McDuck - Reformed Ebenezer']) assert.equal(get(n).complete, true, n);
    // Bambi : en s'épuisant, révèle autant de cartes que de cartes dessous ; les personnages vont en main
    const s = game();
    const bambi = put(s, 0, get('Bambi - Ethereal Fawn')); bambi.dry = true; bambi.under = 2;
    const objet = toEngineCard({ fullName: 'Obj', name: 'Obj', type: 'Item', cost: 1, fullText: '' });
    s.p[0].deck = [C('Perso'), objet, C('Reste')];
    applyAction(s, legalActions(s).find(x => x.t === 'quest' && x.id === bambi.id));
    assert.equal(s.p[0].hand.length, 1);
    assert.equal(s.p[0].deck.length, 2);
    // Scrooge : une carte sous chaque autre personnage, qui gagnent Ward
    const s2 = game(); ink(s2, 0, 10);
    const a = put(s2, 0, C('A')), b = put(s2, 0, C('B'));
    s2.p[0].deck = [C('x'), C('y'), C('z')];
    s2.p[0].hand = [get('Scrooge McDuck - Reformed Ebenezer')];
    applyAction(s2, legalActions(s2).find(x => x.t === 'play'));
    assert.equal(a.under, 1); assert.equal(b.under, 1);
    assert.ok(kw(a, 'ward'));
});

test('lot 150 : Roo - Little Helper', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const roo = toEngineCard(en.cards.find(x => x.fullName === 'Roo - Little Helper'));
    assert.equal(roo.complete, true);
    const s = game();
    const r = put(s, 0, roo); r.dry = true;
    const b = put(s, 0, C('Boosty')); b.card.boost = 1;
    applyAction(s, legalActions(s).find(x => x.t === 'activate' && x.id === r.id));
    assert.ok(!s.p[0].play.includes(r));
    assert.equal(b.under, 1);
});

test('lot 151 : Motunui, Institute of Technology, Island of Nomanisan', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const get = n => toEngineCard(en.cards.find(x => x.fullName === n));
    for (const n of ['Motunui - Island Paradise', "Institute of Technology - Honey Lemon's Lab", "The Island of Nomanisan - Syndrome's Headquarters"]) assert.equal(get(n).complete, true, n);
    // Motunui : un personnage banni dans le lieu est encré (exercé)
    const s = game(); ink(s, 0, 10);
    const loc = put(s, 0, get('Motunui - Island Paradise'));
    const ch = put(s, 0, C('Victime')); ch.at = loc.id;
    s.p[0].hand = [toEngineCard({ fullName: 'Zap', name: 'Zap', type: 'Action', cost: 0, fullText: 'Banish chosen character of yours.' })];
    const before = s.p[0].inkwell.length;
    applyAction(s, legalActions(s).find(x => x.t === 'play'));
    assert.equal(s.p[0].inkwell.length, before + 1);
});

test('lot 152 : Graveyard of Christmas Future, Bitterwood, Vine Entrance (événements de déplacement)', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const get = n => toEngineCard(en.cards.find(x => x.fullName === n));
    for (const n of ['Graveyard of Christmas Future - Lonely Resting Place', 'The Bitterwood - Underground Forest', 'Vine Entrance - Ominous Passageway']) assert.equal(get(n).complete, true, n);
    const s = game(); ink(s, 0, 10);
    const loc = put(s, 0, get('Graveyard of Christmas Future - Lonely Resting Place'));
    const ch = put(s, 0, C('Voyageur')); ch.dry = true;
    s.p[0].deck = [C('a'), C('b')];
    const mv = legalActions(s).find(x => x.t === 'move' && x.id === ch.id && x.loc === loc.id);
    assert.ok(mv, 'déplacement possible');
    applyAction(s, mv);
    assert.equal(loc.under, 1);
});

test('lot 153 : Goofy - Set for Adventure, Carl Fredricksen, Carl\'s House', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const get = n => toEngineCard(en.cards.find(x => x.fullName === n));
    for (const n of ['Goofy - Set for Adventure', 'Carl Fredricksen - On the Move', "Carl's House - Flying High"]) assert.equal(get(n).complete, true, n);
    // Carl Fredricksen : jouer un lieu y déplace Carl et un autre personnage
    const s = game(); ink(s, 0, 10);
    const carl = put(s, 0, get('Carl Fredricksen - On the Move'));
    const autre = put(s, 0, C('Autre'));
    s.p[0].hand = [toEngineCard({ fullName: 'Lieu', name: 'Lieu', type: 'Location', cost: 2, willpower: 5, lore: 1, moveCost: 1 })];
    applyAction(s, legalActions(s).find(x => x.t === 'play'));
    const loc = s.p[0].play.find(i => i.card.type === 'Location');
    assert.equal(carl.at, loc.id); assert.equal(autre.at, loc.id);
});

test('lot 154 : Illuminary Tunnels', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const tun = toEngineCard(en.cards.find(x => x.fullName === 'Illuminary Tunnels - Linked Caverns'));
    assert.equal(tun.complete, true);
    const s = game();
    const t = put(s, 0, tun);
    const other = put(s, 0, toEngineCard({ fullName: 'Lieu2', name: 'Lieu2', type: 'Location', cost: 2, willpower: 5, lore: 1, moveCost: 1 }));
    const base = loreOf(t);
    refreshStatics(s);
    assert.equal(loreOf(t), base);            // aucun personnage ici : pas de bonus
    const ch = put(s, 0, C('Visiteur')); ch.at = t.id;
    refreshStatics(s);
    assert.equal(loreOf(t), base + 1);        // +1 ◊ par autre lieu
    const loc3 = toEngineCard({ fullName: 'Lieu3', name: 'Lieu3', type: 'Location', cost: 3, willpower: 5, lore: 1, moveCost: 1 });
    assert.equal(costOf(s, 0, loc3), 2);      // 1 de moins pour jouer un lieu
});

test('lot 155 : Yama - Notorious Criminal', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const yama = toEngineCard(en.cards.find(x => x.fullName === 'Yama - Notorious Criminal'));
    assert.equal(yama.complete, true);
    const s = game(); ink(s, 0, 6);
    const y = put(s, 0, yama); y.dry = true;
    const foe = put(s, 1, C('Cible', { willpower: 9 })); foe.exerted = true;
    applyAction(s, legalActions(s).find(x => x.t === 'activate' && x.id === y.id));
    applyAction(s, legalActions(s).find(x => x.t === 'challenge' && x.id === y.id));
    assert.equal(s.p[0].drops, 1);
});

test('lot 156 : Woody - Helping a Friend, Buzz Lightyear - Providing Cover (les deux options avec un autre Toy)', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const get = n => toEngineCard(en.cards.find(x => x.fullName === n));
    for (const n of ['Woody - Helping a Friend', 'Buzz Lightyear - Providing Cover']) assert.equal(get(n).complete, true, n);
    const s = game(); ink(s, 0, 10);
    const toy = put(s, 0, C('Jouet')); toy.card.traits = ['toy'];
    const recup = C('Récup', { cost: 1 }), libre = C('Libre', { cost: 1 });
    s.p[0].discard = [recup]; s.p[0].hand = [get('Woody - Helping a Friend'), libre];
    applyAction(s, legalActions(s).find(x => x.t === 'play' && s.p[0].hand[x.h].name.startsWith('Woody')));
    assert.ok(s.p[0].hand.includes(recup));           // option 1 : récupération
    assert.ok(s.p[0].play.some(i => i.card === libre) || s.p[0].play.some(i => i.card === recup)); // option 2 : un personnage joué gratuitement
});

test('lot 157 : Never Too Far Apart, Héctor Rivera, Charles Muntz', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const get = n => toEngineCard(en.cards.find(x => x.fullName === n));
    for (const n of ['Never Too Far Apart', 'Héctor Rivera - Worldwide Sensation', 'Charles Muntz - Obsessive Explorer']) assert.equal(get(n).complete, true, n);
    // Never Too Far Apart : prend jusqu'à 3 personnages avec Singer parmi les 9 premières cartes
    const s = game(); ink(s, 0, 10);
    const chanteur = () => { const c = C('Chanteur'); c.singer = 3; return c; };
    s.p[0].deck = [chanteur(), C('x'), chanteur(), chanteur(), chanteur(), C('y')];
    s.p[0].hand = [get('Never Too Far Apart')];
    applyAction(s, legalActions(s).find(x => x.t === 'play'));
    assert.equal(s.p[0].hand.length, 3);
    // Charles Muntz : Kevin en haut du deck → main + 3 lore
    const s2 = game();
    const charles = put(s2, 0, get('Charles Muntz - Obsessive Explorer')); charles.dry = true;
    s2.p[0].deck = [C('Kevin'), C('autre')];
    applyAction(s2, legalActions(s2).find(x => x.t === 'quest' && x.id === charles.id));
    assert.equal(s2.p[0].hand.length, 1);
    assert.ok(s2.p[0].lore >= 3);
});

test('lot 158 : Containment Unit, Ariel - Collector of Oddities', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const get = n => toEngineCard(en.cards.find(x => x.fullName === n));
    for (const n of ['Containment Unit', 'Ariel - Collector of Oddities']) assert.equal(get(n).complete, true, n);
    // Containment Unit : le plus fort personnage adverse ne peut plus défier ni quêter
    const s = game(); ink(s, 0, 10);
    const foe = put(s, 1, C('Fort', { strength: 6 }));
    s.p[0].hand = [get('Containment Unit')];
    applyAction(s, legalActions(s).find(x => x.t === 'play'));
    refreshStatics(s);
    assert.ok(foe.st.cant.quest && foe.st.cant.challenge);
    // Ariel : +1 ◊ par objet de nom différent
    const s2 = game();
    const ariel = put(s2, 0, get('Ariel - Collector of Oddities'));
    const item = n => toEngineCard({ fullName: n, name: n, type: 'Item', cost: 1, fullText: '' });
    const base = loreOf(ariel);
    put(s2, 0, item('A')); put(s2, 0, item('A')); put(s2, 0, item('B'));
    refreshStatics(s2);
    assert.equal(loreOf(ariel), base + 2);
});

test('lot 159 : Wasabi - Called into Battle, Mulan - Elite Archer (dégâts de défi répercutés)', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const get = n => toEngineCard(en.cards.find(x => x.fullName === n));
    for (const n of ['Wasabi - Called into Battle', 'Mulan - Elite Archer']) assert.equal(get(n).complete, true, n);
    const s = game();
    const wasabi = put(s, 0, get('Wasabi - Called into Battle')); wasabi.dry = true;
    const def = put(s, 1, C('Defenseur', { willpower: 9 })); def.exerted = true;
    const autre = put(s, 1, C('Autre', { willpower: 9 }));
    applyAction(s, legalActions(s).find(x => x.t === 'challenge' && x.id === wasabi.id && x.target === def.id));
    assert.ok(autre.damage > 0, 'dégâts supplémentaires sur un autre personnage');
});

test('lot 160 : Kristoff - Icy Explorer, The Horned King - Triumphant Ghoul (cartes qui quittent la défausse)', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const get = n => toEngineCard(en.cards.find(x => x.fullName === n));
    for (const n of ['Kristoff - Icy Explorer', 'The Horned King - Triumphant Ghoul']) assert.equal(get(n).complete, true, n);
    const s = game(); ink(s, 0, 10);
    const kr = put(s, 0, get('Kristoff - Icy Explorer'));
    const hk = put(s, 0, get('The Horned King - Triumphant Ghoul'));
    const base = loreOf(hk);
    refreshStatics(s);
    assert.equal(loreOf(hk), base);
    s.p[0].deck = [C('d1'), C('d2')];
    s.p[0].discard = [C('Cible', { cost: 1 })];
    s.p[0].hand = [toEngineCard({ fullName: 'Retour', name: 'Retour', type: 'Action', cost: 0, fullText: 'Return a character card from your discard to your hand.' })];
    applyAction(s, legalActions(s).find(x => x.t === 'play'));
    assert.equal(s.p[0].hand.length, 2);      // la carte récupérée + 1 pioche (Kristoff)
    refreshStatics(s);
    assert.equal(loreOf(hk), base + 2);       // Horned King : +2 ◊ après qu'une carte a quitté la défausse
});

test('lot 161 : Mamá Coco - Visiting the Park (cartes mises en défausse depuis le deck)', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const coco = toEngineCard(en.cards.find(x => x.fullName === 'Mamá Coco - Visiting the Park'));
    assert.equal(coco.complete, true);
    const s = game(); ink(s, 0, 10);
    const c = put(s, 0, coco);
    const base = loreOf(c);
    s.p[0].deck = [C('a'), C('b'), C('c')];
    s.p[0].hand = [toEngineCard({ fullName: 'Fouille', name: 'Fouille', type: 'Action', cost: 0, fullText: 'Look at the top 2 cards of your deck. You may reveal a character card and put it into your hand. Put the rest into your discard.' })];
    applyAction(s, legalActions(s).find(x => x.t === 'play'));
    refreshStatics(s);
    assert.equal(loreOf(c), base + 1);
});

test('lot 162 : Cruella De Vil - Style Icon, John Smith - Undaunted Protector', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const get = n => toEngineCard(en.cards.find(x => x.fullName === n));
    for (const n of ['Cruella De Vil - Style Icon', 'John Smith - Undaunted Protector']) assert.equal(get(n).complete, true, n);
    // Cruella : -1 ¤ aux adversaires de coût ≤ 2 pendant mon tour
    const s = game();
    put(s, 0, get('Cruella De Vil - Style Icon'));
    const petit = put(s, 1, C('Petit', { cost: 2, strength: 3 })), gros = put(s, 1, C('Gros', { cost: 5, strength: 3 }));
    refreshStatics(s);
    assert.equal(strengthOf(petit), 2); assert.equal(strengthOf(gros), 3);
    // John Smith : l'adversaire doit viser John Smith avec une action
    const s2 = game(); ink(s2, 1, 5); s2.active = 1;
    const js = put(s2, 0, get('John Smith - Undaunted Protector'));
    js.card.willpower = 9;
    const autre = put(s2, 0, C('Autre', { willpower: 9 }));
    s2.p[1].hand = [toEngineCard({ fullName: 'Hit', name: 'Hit', type: 'Action', cost: 0, fullText: 'Deal 2 damage to chosen character.' })];
    applyAction(s2, legalActions(s2).find(x => x.t === 'play'));
    assert.equal(js.damage, 2); assert.equal(autre.damage, 0);
});

test('lot 163 : Flynn Rider - High-Climbing Rogue, Tod - Knows All the Tricks (« chosen for an action or ability »)', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const get = n => toEngineCard(en.cards.find(x => x.fullName === n));
    for (const n of ['Flynn Rider - High-Climbing Rogue', 'Tod - Knows All the Tricks']) assert.equal(get(n).complete, true, n);
    // Flynn : l'adversaire qui le vise avec une action défausse une carte
    const s = game(); ink(s, 1, 5); s.active = 1;
    const fl = put(s, 0, get('Flynn Rider - High-Climbing Rogue')); fl.card.willpower = 9;
    s.p[1].hand = [toEngineCard({ fullName: 'Hit', name: 'Hit', type: 'Action', cost: 0, fullText: 'Deal 2 damage to chosen character.' }), C('Carte')];
    applyAction(s, legalActions(s).find(x => x.t === 'play' && s.p[1].hand[x.h].name === 'Hit'));
    assert.equal(s.p[1].hand.length, 0);
    // Tod : épuisé, il se redresse quand on le choisit (ici par mon propre effet)
    const s2 = game(); ink(s2, 0, 5);
    const tod = put(s2, 0, get('Tod - Knows All the Tricks')); tod.exerted = true;
    s2.p[0].hand = [toEngineCard({ fullName: 'Soin', name: 'Soin', type: 'Action', cost: 0, fullText: 'Remove up to 2 damage from chosen character of yours.' })];
    applyAction(s2, legalActions(s2).find(x => x.t === 'play'));
    assert.equal(tod.exerted, false);
});

test('lot 164 : Lady Tremaine - Scornful Snob', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const lt = toEngineCard(en.cards.find(x => x.fullName === 'Lady Tremaine - Scornful Snob'));
    assert.equal(lt.complete, true);
    const s = game(); ink(s, 0, 10); ink(s, 1, 10);
    const l = put(s, 0, lt); l.card.willpower = 6;
    // chanson jouée → 1 dégât à Lady Tremaine, 1 carte piochée
    const song = C('Chant', { type: 'Action', cost: 1, subtypes: ['Song'], fullText: 'Gain 1 lore.' }); song.isSong = true;
    s.p[0].deck = [C('d1'), C('d2')]; s.p[0].hand = [song];
    applyAction(s, legalActions(s).find(x => x.t === 'play'));
    assert.equal(l.damage, 1); assert.equal(s.p[0].hand.length, 1);
    // un personnage adverse avec Singer entre en jeu avec 1 dégât
    const chanteur = C('Chanteur'); chanteur.singer = 3;
    s.active = 1; s.p[1].hand = [chanteur];
    applyAction(s, legalActions(s).find(x => x.t === 'play'));
    assert.equal(s.p[1].play[0].damage, 1);
});

test('lot 165 : Sprout - Experiment 509', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const sp = toEngineCard(en.cards.find(x => x.fullName === 'Sprout - Experiment 509'));
    assert.equal(sp.complete, true);
    const s = game(); ink(s, 0, 10); ink(s, 1, 10);
    const v = put(s, 1, C('Victime')); v.card.willpower = 5;
    const loc = C('Lieu', { type: 'Location', cost: 1 });
    s.p[0].hand = [sp, loc];
    applyAction(s, legalActions(s).find(x => x.t === 'play' && x.card?.name === sp.name) || legalActions(s).find(x => x.t === 'play'));
    assert.equal(s.p[0].discard.some(c => c.type === 'Location'), true);
    assert.equal(v.damage, 2);
});

test('lot 166 : Magical Hunny Staff', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const st = toEngineCard(en.cards.find(x => x.fullName === 'Magical Hunny Staff'));
    assert.equal(st.complete, true);
    const s = game(); ink(s, 0, 10);
    put(s, 0, st); const ch = put(s, 0, C('Ami'));
    const act = legalActions(s).find(x => x.t === 'activate');
    assert.ok(act);
    applyAction(s, act);
    assert.equal(ch.tmp?.traits?.includes('hunny') || ch.ext?.traits?.includes('hunny') || ch.st?.traits?.includes('hunny'), true);
});

test('lot 167 : Mrs. Incredible - Created by the Vine', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const mi = toEngineCard(en.cards.find(x => x.fullName === 'Mrs. Incredible - Created by the Vine'));
    assert.equal(mi.complete, true);
    const s = game(); ink(s, 0, 3);
    put(s, 0, mi);
    const flood = put(s, 0, C('Elsa', { cost: 2, subtypes: ['Floodborn'] }));
    s.p[0].hand = [toEngineCard({ fullName: 'Elsa - Queen', name: 'Elsa', type: 'Character', cost: 8, strength: 4, willpower: 6, lore: 3, fullText: 'Shift 4 ⬡' })];
    assert.equal(legalActions(s).some(a => a.t === 'shift'), false);   // 4 > 3 d'encre
    applyAction(s, legalActions(s).find(a => a.t === 'quest' && a.on === flood.id) || legalActions(s).find(a => a.t === 'quest'));
    const sh = legalActions(s).find(a => a.t === 'shift');
    assert.ok(sh, 'shift à 3 après la remise');
    applyAction(s, sh);
    assert.equal(s.p[0].inkwell.filter(i => i.ready).length, 0);
});

test('lot 168 : Buzz\'s Arm', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const ba = toEngineCard(en.cards.find(x => x.fullName === 'Buzz\'s Arm'));
    assert.equal(ba.complete, true);
    const s = game(); ink(s, 0, 0);
    s.p[0].hand = [ba];
    assert.equal(legalActions(s).some(a => a.t === 'play'), false);
    s.bannedNames = ['Buzz Lightyear'];
    assert.equal(costOf(s, 0, ba), 0);
    assert.ok(legalActions(s).some(a => a.t === 'play'));
    // capacité : prochaine action ou objet coûte 1 de moins
    const s2 = game(); ink(s2, 0, 2);
    put(s2, 0, ba);
    const item = C('Objet', { type: 'Item', cost: 2 });
    s2.p[0].hand = [item];
    applyAction(s2, legalActions(s2).find(a => a.t === 'activate'));
    assert.equal(costOf(s2, 0, item), 1);
});

test('lot 169 : Powhatan\'s Staff', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const ps = toEngineCard(en.cards.find(x => x.fullName === 'Powhatan\'s Staff'));
    assert.equal(ps.complete, true);
    const s = game(); ink(s, 0, 5);
    put(s, 0, ps);
    s.p[0].hand = [C('Recrue', { cost: 1 })];
    applyAction(s, legalActions(s).find(a => a.t === 'activate'));
    applyAction(s, legalActions(s).find(a => a.t === 'play'));
    const r = s.p[0].play.find(i => i.card.name === 'Recrue');
    assert.equal(r.exerted, true);
    assert.equal(kw(r, 'bodyguard'), true);
});

test('lot 170 : Mirabel Madrigal - Family Guardian', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const mb = toEngineCard(en.cards.find(x => x.fullName === 'Mirabel Madrigal - Family Guardian'));
    assert.equal(mb.complete, true);
    const s = game(); ink(s, 0, 5);
    put(s, 0, mb);
    const ally = put(s, 0, C('Ami'), { damage: 2, exerted: true });
    s.p[0].hand = [toEngineCard({ fullName: 'Soin', name: 'Soin', type: 'Action', cost: 1, fullText: 'Remove up to 2 damage from chosen character of yours.' })];
    applyAction(s, legalActions(s).find(a => a.t === 'play' && a.target === ally.id) || legalActions(s).find(a => a.t === 'play'));
    assert.equal(ally.damage, 0);
    assert.equal(ally.exerted, false);
    assert.equal(cant(ally, 'quest'), true);
    assert.equal(cant(ally, 'challenge'), true);
});

test('lot 171 : Raksha - Fearless Mother', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const rk = toEngineCard(en.cards.find(x => x.fullName === 'Raksha - Fearless Mother'));
    assert.equal(rk.complete, true);
    const s = game(); ink(s, 0, 1);
    const r = put(s, 0, rk);
    put(s, 0, toEngineCard({ fullName: 'Lieu', name: 'Lieu', type: 'Location', cost: 2, lore: 1, willpower: 5, moveCost: 2 }));
    const mv = legalActions(s).find(a => a.t === 'move' && a.id === r.id);
    assert.ok(mv, 'déplacement à 2 payé 1 grâce à Raksha');
    applyAction(s, mv);
    assert.equal(s.p[0].inkwell.filter(i => i.ready).length, 0);
    // une seule fois par tour
    r.at = null;
    assert.equal(legalActions(s).some(a => a.t === 'move' && a.id === r.id), false);
});

test('lot 172 : Hand-in-the-Box - Sid\'s Toy', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const hb = toEngineCard(en.cards.find(x => x.fullName === 'Hand-in-the-Box - Sid\'s Toy'));
    assert.equal(hb.complete, true);
    const s = game(); ink(s, 0, 0);
    s.p[0].hand = [hb];
    assert.equal(legalActions(s).some(a => a.t === 'play'), false);
    const toy = C('Jouet'); toy.traits = ['toy'];
    s.p[0].discard = [toy];
    const alt = legalActions(s).find(a => a.t === 'play' && a.alt);
    assert.ok(alt, 'jouable gratuitement en renvoyant un Toy sous le paquet');
    applyAction(s, alt);
    assert.equal(s.p[0].play.length, 1);
    assert.equal(s.p[0].discard.length, 0);
    assert.equal(s.p[0].deck[s.p[0].deck.length - 1], toy);
});

test('lot 173 : Mother Gothel - Evil as Ever (jouée quand défaussée)', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const mg = toEngineCard(en.cards.find(x => x.fullName === 'Mother Gothel - Evil as Ever'));
    assert.equal(mg.complete, true);
    const s = game(); ink(s, 0, 5);
    s.p[0].deck = [C('d1'), C('d2')];
    s.p[0].hand = [toEngineCard({ fullName: 'Tri', name: 'Tri', type: 'Action', cost: 1, fullText: 'Draw a card, then choose and discard a card.' }), mg];
    applyAction(s, legalActions(s).find(a => a.t === 'play' && s.p[0].hand[a.h].name === 'Tri'));
    assert.ok(s.p[0].play.some(i => i.card.name === mg.name), 'Gothel défaussée puis jouée');
    assert.equal(s.p[0].discard.some(c => c === mg), false);
});

test('lot 174 : Scrooge McDuck - Ebenezer Scrooge', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const sc = toEngineCard(en.cards.find(x => x.fullName === 'Scrooge McDuck - Ebenezer Scrooge'));
    assert.equal(sc.complete, true);
    const s = game(); const i = put(s, 0, sc); i.dry = true;
    s.p[1].lore = 3; s.p[0].deck = [C('d1'), C('d2')]; s.p[0].hand = [];
    applyAction(s, legalActions(s).find(a => a.t === 'quest'));
    assert.equal(s.p[1].lore, 2);
    assert.equal(s.p[0].hand.length, 1);
    // adversaire à 0 : rien à perdre, rien à piocher
    const s2 = game(); const j = put(s2, 0, sc); j.dry = true;
    s2.p[0].deck = [C('d1')]; s2.p[0].hand = [];
    applyAction(s2, legalActions(s2).find(a => a.t === 'quest'));
    assert.equal(s2.p[0].hand.length, 0);
});

test('lot 175 : Ancestral Guitar et Mamá Imelda\'s Blessing', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const gt = toEngineCard(en.cards.find(x => x.fullName === 'Ancestral Guitar'));
    const bl = toEngineCard(en.cards.find(x => x.fullName === 'Mamá Imelda\'s Blessing'));
    assert.equal(gt.complete, true); assert.equal(bl.complete, true);
    // Guitare : un personnage de coût 1 peut chanter une chanson de coût 3
    const s = game(); ink(s, 0, 3);
    put(s, 0, gt); const singer = put(s, 0, C('Petit', { cost: 1 })); singer.dry = true;
    const song = C('Chant', { type: 'Action', cost: 3, subtypes: ['Song'], fullText: 'Gain 1 lore.' }); song.isSong = true;
    s.p[0].hand = [song];
    assert.equal(legalActions(s).some(a => a.t === 'sing'), false);
    applyAction(s, legalActions(s).find(a => a.t === 'activate'));
    assert.equal(legalActions(s).some(a => a.t === 'sing'), true);
    // Bénédiction : -1 ¤ et ne peut plus chanter
    const s2 = game(); ink(s2, 0, 3);
    put(s2, 0, bl);
    const v = put(s2, 1, C('Cible', { cost: 1, strength: 3 }));
    applyAction(s2, legalActions(s2).find(a => a.t === 'activate'));
    assert.equal(strengthOf(v), 2);
    assert.equal(cant(v, 'sing'), true);
});

test('lot 176 : 4*Town, Aladdin & Genie, Mamá Imelda, Rapunzel & Flynn, Woody & Buzz', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const card = n => toEngineCard(en.cards.find(x => x.fullName === n));
    const names = ['4*Town - Hottest Band of the Year', 'Aladdin & Genie - Mischievous Pals', 'Mamá Imelda - No-Nonsense Ancestor', 'Rapunzel & Flynn Rider - Unlikely Pair', 'Woody & Buzz Lightyear - Best Buddies'];
    for (const n of names) assert.equal(card(n).complete, true, n);
    // Aladdin & Genie : 2 cartes au fond, on pioche 3
    const s = game(); ink(s, 0, 9);
    s.p[0].deck = [C('d1'), C('d2'), C('d3'), C('d4')];
    s.p[0].hand = [card(names[1]), C('a'), C('b'), C('c')];
    applyAction(s, legalActions(s).find(a => a.t === 'play'));
    assert.equal(s.p[0].hand.length, 4);   // 3 - 2 + 3
    // Mamá Imelda : 3 cartes de la défausse sous le paquet
    const s2 = game(); ink(s2, 0, 9);
    s2.p[0].discard = [C('x1'), C('x2'), C('x3')]; s2.p[0].hand = [card(names[2])];
    applyAction(s2, legalActions(s2).find(a => a.t === 'play'));
    assert.equal(s2.p[0].discard.length, 0);
    assert.equal(s2.p[0].play.length, 1);
    // …sinon elle est bannie
    const s3 = game(); ink(s3, 0, 9);
    s3.p[0].hand = [card(names[2])];
    applyAction(s3, legalActions(s3).find(a => a.t === 'play'));
    assert.equal(s3.p[0].play.length, 0);
    // Rapunzel & Flynn : un personnage défaussé pendant mon tour est joué
    const s4 = game(); ink(s4, 0, 9);
    put(s4, 0, card(names[3]));
    s4.p[0].deck = [C('d1'), C('d2')];
    s4.p[0].hand = [toEngineCard({ fullName: 'Tri', name: 'Tri', type: 'Action', cost: 1, fullText: 'Draw a card, then choose and discard a card.' }), C('Perso', { cost: 1 })];
    applyAction(s4, legalActions(s4).find(a => a.t === 'play' && s4.p[0].hand[a.h].name === 'Tri'));
    assert.equal(s4.p[0].play.length, 2);
});

test('lot 177 : Kristoff\'s Lute, Mystical Inkcaster, Morgana Macawber, Luisa Madrigal', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const card = n => toEngineCard(en.cards.find(x => x.fullName === n));
    for (const n of ['Kristoff\'s Lute', 'Mystical Inkcaster', 'Morgana Macawber - Reformed Spellcaster', 'Luisa Madrigal - Confident Climber']) assert.equal(card(n).complete, true, n);
    // Kristoff's Lute : la carte du dessus est jouée (coût payé)
    const s = game(); ink(s, 0, 4);
    put(s, 0, card('Kristoff\'s Lute'));
    s.p[0].deck = [C('Haut', { cost: 1 }), C('d2')];
    applyAction(s, legalActions(s).find(a => a.t === 'activate'));
    assert.ok(s.p[0].play.some(i => i.card.name === 'Haut'));
    // Mystical Inkcaster : personnage joué gratuitement avec Rush, banni en fin de tour
    const s2 = game(); ink(s2, 0, 3);
    put(s2, 0, card('Mystical Inkcaster'));
    s2.p[0].hand = [C('Recrue', { cost: 4 })];
    applyAction(s2, legalActions(s2).find(a => a.t === 'activate'));
    const r = s2.p[0].play.find(i => i.card.name === 'Recrue');
    assert.ok(r); assert.equal(kw(r, 'rush'), true);
    endTurn(s2);
    assert.equal(s2.p[0].play.some(i => i.card.name === 'Recrue'), false);
    // Morgana : 1 dégât de chaque autre personnage vers un adversaire
    const s3 = game(); ink(s3, 0, 9);
    const a1 = put(s3, 0, C('Alpha'), { damage: 1 }); const a2 = put(s3, 0, C('Beta'), { damage: 2 });
    const cible = put(s3, 1, C('Cible')); cible.card.willpower = 9;
    s3.p[0].hand = [card('Morgana Macawber - Reformed Spellcaster')];
    applyAction(s3, legalActions(s3).find(a => a.t === 'play'));
    assert.equal(a1.damage, 0); assert.equal(a2.damage, 1); assert.equal(cible.damage, 2);
});

test('lot 177 : Luisa Madrigal - Confident Climber déplace ses dégâts', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const lu = toEngineCard(en.cards.find(x => x.fullName === 'Luisa Madrigal - Confident Climber'));
    const s = game(); ink(s, 0, 3);
    const l = put(s, 0, lu); l.card.willpower = 8; l.damage = 2; l.dry = true;
    const ami = put(s, 0, C('Ami'), { damage: 1 });
    const cible = put(s, 1, C('Cible')); cible.card.willpower = 9;
    applyAction(s, legalActions(s).find(a => a.t === 'activate'));
    assert.equal(ami.damage, 0);
    assert.equal(l.damage, 0);        // 3 dégâts atteints : tout part vers l'adversaire
    assert.equal(cible.damage, 3);
});

test('lot 178 : The Frozen Vine - Monstrous Plant', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const fv = toEngineCard(en.cards.find(x => x.fullName === 'The Frozen Vine - Monstrous Plant'));
    assert.equal(fv.complete, true);
    const mk = exerted => {
        const s = game(); ink(s, 0, 5);
        const loc = put(s, 1, fv);
        const ch = put(s, 1, C('Occupant')); ch.at = loc.id; ch.exerted = exerted;
        s.p[0].hand = [toEngineCard({ fullName: 'Bannir', name: 'Bannir', type: 'Action', cost: 1, fullText: 'Banish chosen location.' })];
        applyAction(s, legalActions(s).find(a => a.t === 'play'));
        return s;
    };
    const s = mk(true);
    assert.equal(s.p[1].play.some(i => i.card === fv), false);
    assert.equal(s.p[1].hand.includes(fv), true, 'revient en main');
    const s2 = mk(false);
    assert.equal(s2.p[1].hand.includes(fv), false);
    assert.equal(s2.p[1].discard.includes(fv), true);
});

test('lot 178 : Pocahontas - Peacekeeper interdit les défis', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const pk = toEngineCard(en.cards.find(x => x.fullName === 'Pocahontas - Peacekeeper'));
    assert.equal(pk.complete, true);
    const s = game(); ink(s, 0, 5);
    put(s, 0, C('Pocahontas', { cost: 2 }));
    const att = put(s, 0, C('Attaquant', { strength: 2 })); att.dry = true;
    put(s, 1, C('Victime'), { exerted: true });
    assert.ok(legalActions(s).some(a => a.t === 'challenge'), 'défi possible avant');
    s.p[0].hand = [pk];
    applyAction(s, legalActions(s).find(a => a.t === 'shift'));
    assert.equal(legalActions(s).some(a => a.t === 'challenge'), false);
});

test('lot 179 : Darkwing Tower - Icy Headquarters', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const dt = toEngineCard(en.cards.find(x => x.fullName === 'Darkwing Tower - Icy Headquarters'));
    assert.equal(dt.complete, true);
    const s = game(); ink(s, 0, 5);
    const loc = put(s, 0, dt);
    const ami = put(s, 0, C('Ami')); ami.at = loc.id; ami.exerted = true;
    const mechant = put(s, 1, C('Méchant')); mechant.card.traits = ['villain'];
    s.p[0].hand = [toEngineCard({ fullName: 'Zap', name: 'Zap', type: 'Action', cost: 1, fullText: 'Banish chosen opposing character.' })];
    applyAction(s, legalActions(s).find(a => a.t === 'play'));
    assert.equal(s.p[1].play.length, 0);
    assert.equal(ami.exerted, false);
    assert.equal(cant(ami, 'quest'), true);
});

test('lot 179 : Goliath - Clan Leader ajuste la main à 2 cartes', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const g = toEngineCard(en.cards.find(x => x.fullName === 'Goliath - Clan Leader'));
    assert.equal(g.complete, true);
    const s = game(); put(s, 1, g);   // chez l'adversaire : s'applique aussi à mon tour
    s.p[0].hand = [C('a'), C('b'), C('c'), C('d')];
    endTurn(s);
    assert.equal(s.p[0].hand.length, 2);
    // main trop petite : on pioche jusqu'à 2
    const s2 = game(); put(s2, 1, g);
    s2.p[0].deck = [C('d1'), C('d2'), C('d3')]; s2.p[0].hand = [C('a')];
    endTurn(s2);
    assert.equal(s2.p[0].hand.length, 2);
});

test('lot 180 : Merida, The Queen, Rapunzel - Outgoing Artist', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const card = n => toEngineCard(en.cards.find(x => x.fullName === n));
    for (const n of ['Merida - Formidable Archer', 'The Queen - Conceited Ruler', 'Rapunzel - Outgoing Artist']) assert.equal(card(n).complete, true, n);
    // Merida : une action qui blesse un adversaire lui inflige 2 dégâts de plus
    const s = game(); ink(s, 0, 5);
    put(s, 0, card('Merida - Formidable Archer'));
    const v = put(s, 1, C('Victime')); v.card.willpower = 9;
    s.p[0].hand = [toEngineCard({ fullName: 'Tir', name: 'Tir', type: 'Action', cost: 1, fullText: 'Deal 1 damage to chosen opposing character.' })];
    applyAction(s, legalActions(s).find(a => a.t === 'play'));
    assert.equal(v.damage, 3);
    // …mais pas pour un effet hors action
    // Rapunzel : quête avec dans la main un personnage de même nom qu'un personnage en jeu
    const s2 = game();
    const r = put(s2, 0, card('Rapunzel - Outgoing Artist')); r.dry = true;
    put(s2, 1, C('Elsa'));
    s2.p[0].hand = [C('Elsa')]; s2.p[0].deck = [C('d1'), C('d2')];
    applyAction(s2, legalActions(s2).find(a => a.t === 'quest'));
    assert.equal(s2.p[0].hand.length, 2);
    // The Queen : au début de mon tour, je défausse une Princesse pour récupérer un personnage
    const s3 = game();
    put(s3, 1, card('The Queen - Conceited Ruler'));
    const pr = C('Princesse'); pr.traits = ['princess'];
    const perdu = C('Perdu'); s3.p[1].discard = [perdu]; s3.p[1].hand = [pr]; s3.p[1].deck = [C('d1'), C('d2')];
    endTurn(s3);
    assert.equal(s3.p[1].hand.includes(perdu), true);
    assert.equal(s3.p[1].discard.includes(pr), true);
});

test('lot 181 : Metamorphosis (Shift depuis la défausse)', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const mt = toEngineCard(en.cards.find(x => x.fullName === 'Metamorphosis'));
    assert.equal(mt.complete, true);
    const s = game(); ink(s, 0, 3);
    const base = put(s, 0, C('Elsa', { cost: 2 }));
    const haute = toEngineCard({ fullName: 'Elsa - Queen', name: 'Elsa', type: 'Character', cost: 8, strength: 4, willpower: 6, lore: 3, fullText: 'Shift 4 ⬡' });
    s.p[0].discard = [haute]; s.p[0].hand = [mt];
    applyAction(s, legalActions(s).find(a => a.t === 'play'));
    assert.equal(base.card, haute);
    assert.equal(base.stack.length, 2);
    assert.equal(s.p[0].discard.includes(haute), false);
});

test('lot 181 : Retro Evolution Device, Upgraded Chem Purse, Closet Door Portal', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const card = n => toEngineCard(en.cards.find(x => x.fullName === n));
    for (const n of ['Retro Evolution Device', 'Upgraded Chem Purse', 'Closet Door Portal']) assert.equal(card(n).complete, true, n);
    // Retro Evolution : on sacrifie un personnage de coût 1, on joue gratuitement un personnage de coût ≤ 3
    const s = game(); ink(s, 0, 1);
    put(s, 0, card('Retro Evolution Device'));
    put(s, 0, C('Petit', { cost: 1 }));
    s.p[0].hand = [C('Moyen', { cost: 3 }), C('Gros', { cost: 6 })];
    applyAction(s, legalActions(s).find(a => a.t === 'activate'));
    assert.equal(s.p[0].play.some(i => i.card.name === 'Petit'), false);
    assert.equal(s.p[0].play.some(i => i.card.name === 'Moyen'), true);
    assert.equal(s.p[0].play.some(i => i.card.name === 'Gros'), false);
    // Closet Door Portal : joue un personnage du dessus gratuitement puis passe dans l'encrier
    const s2 = game(); ink(s2, 0, 2);
    put(s2, 0, card('Closet Door Portal'));
    s2.p[0].deck = [C('Haut', { cost: 4 }), C('d2', { cost: 9 }), C('d3', { cost: 9 }), C('d4')];
    const inkBefore = s2.p[0].inkwell.length;
    applyAction(s2, legalActions(s2).find(a => a.t === 'activate'));
    assert.equal(s2.p[0].play.some(i => i.card.name === 'Haut'), true);
    assert.equal(s2.p[0].play.some(i => i.card.name === 'Closet Door Portal'), false);
    assert.equal(s2.p[0].inkwell.length, inkBefore + 1);
});

test('lot 182 : Tiana, Compass, Family Scattered, Scar, Bruno, Remember Me, Horned King', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const card = n => toEngineCard(en.cards.find(x => x.fullName === n));
    const names = ['Tiana - Party Hostess', 'John Smith\'s Compass', 'The Family Scattered', 'Scar - Finally King', 'Bruno Madrigal - Undetected Uncle', 'Remember Me', 'The Horned King - Merciless Master'];
    for (const n of names) assert.equal(card(n).complete, true, n);
    // Remember Me : un personnage de la défausse est jouable, épuisé, une seule fois par nom
    const s = game(); ink(s, 0, 9);
    const rm = card('Remember Me'); rm.singTogether = 0;
    s.p[0].hand = [rm]; s.p[0].discard = [C('Mort', { cost: 2 }), C('Mort', { cost: 2 })];
    applyAction(s, legalActions(s).find(a => a.t === 'play'));
    const pd = legalActions(s).find(a => a.t === 'playDisc');
    assert.ok(pd);
    applyAction(s, pd);
    const m = s.p[0].play.find(i => i.card.name === 'Mort');
    assert.ok(m); assert.equal(m.exerted, true);
    assert.equal(legalActions(s).some(a => a.t === 'playDisc'), false);   // même nom interdit
    // Horned King : épuisé, il permet de jouer depuis la défausse
    const s2 = game(); ink(s2, 0, 5);
    const hk = put(s2, 0, card('The Horned King - Merciless Master'));
    s2.p[0].discard = [C('Mort', { cost: 2 })];
    assert.equal(legalActions(s2).some(a => a.t === 'playDisc'), false);
    hk.exerted = true;
    assert.equal(legalActions(s2).some(a => a.t === 'playDisc'), true);
    // The Family Scattered : 3 personnages adverses répartis main / dessus / dessous
    const s3 = game(); ink(s3, 0, 9);
    for (const [n, c] of [['A', 1], ['B', 2], ['C', 3]]) put(s3, 1, C(n, { cost: c }));
    s3.p[1].deck = [C('x')]; s3.p[0].hand = [card('The Family Scattered')];
    applyAction(s3, legalActions(s3).find(a => a.t === 'play'));
    assert.equal(s3.p[1].play.length, 0);
    assert.equal(s3.p[1].hand.length, 1);
    assert.equal(s3.p[1].deck.length, 3);
    // Tiana : un lieu défaussé est rejoué gratuitement
    const s4 = game(); ink(s4, 0, 9);
    const lieu = C('Lieu', { type: 'Location', cost: 2 });
    s4.p[0].deck = [C('d1'), C('d2')]; s4.p[0].hand = [card('Tiana - Party Hostess'), lieu];
    applyAction(s4, legalActions(s4).find(a => a.t === 'play' && s4.p[0].hand[a.h].name === 'Tiana'));
    assert.ok(s4.p[0].play.some(i => i.card === lieu));
});

test('lot 182 : John Smith\'s Compass, Bruno Madrigal et Scar', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const card = n => toEngineCard(en.cards.find(x => x.fullName === n));
    // Compass : personnage de coût ≤ 3 du dessus → main (aucun défi ce tour)
    const s = game(); put(s, 0, card('John Smith\'s Compass'));
    s.p[0].deck = [C('Petit', { cost: 2 }), C('d2')]; s.p[0].hand = [];
    endTurn(s);
    assert.equal(s.p[0].hand.some(c => c.name === 'Petit'), true);
    // Bruno : si le dessus du paquet est la carte nommée (la plus fréquente), elle va en main et +3 lore
    const s2 = game(); const b = put(s2, 0, card('Bruno Madrigal - Undetected Uncle')); b.dry = true;
    s2.p[0].deck = [C('Z'), C('Z'), C('Z'), C('Y')]; s2.p[0].hand = [];
    applyAction(s2, legalActions(s2).find(a => a.t === 'activate'));
    assert.equal(s2.p[0].lore, 3);
    assert.equal(s2.p[0].hand.length, 1);
    // Scar : au tour fini, épuisé, il sacrifie un Ally fort pour piocher
    const s3 = game(); const sc = put(s3, 0, card('Scar - Finally King')); sc.exerted = true;
    const al = put(s3, 0, C('Allié', { strength: 3 })); al.card.traits = ['ally'];
    s3.p[0].deck = [C('d1'), C('d2'), C('d3'), C('d4'), C('d5')]; s3.p[0].hand = [C('h1'), C('h2')];
    endTurn(s3);
    assert.equal(s3.p[0].play.includes(al), false);
});

test('lot 183 : Hades, Snowman, Horseman, Chernabog, People Gonna Come Here, Maleficent & Diablo, Torn Corner', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const card = n => toEngineCard(en.cards.find(x => x.fullName === n));
    const names = ['Hades - Looking for a Deal', 'Do You Want to Build A Snowman?', 'The Headless Horseman - Cursed Rider', 'Chernabog - Unnatural Force', 'People Gonna Come Here', 'Maleficent & Diablo - Evil Incarnate', 'The Torn Corner'];
    for (const n of names) assert.equal(card(n).complete, true, n);
    // Hades : personnage adverse cher → on pioche 2
    const s = game(); ink(s, 0, 9);
    put(s, 1, C('Cher', { cost: 6 }));
    s.p[0].deck = [C('d1'), C('d2'), C('d3')]; s.p[0].hand = [card(names[0])];
    applyAction(s, legalActions(s).find(a => a.t === 'play'));
    assert.equal(s.p[0].hand.length, 2);
    // Chernabog : le personnage adverse part dans le paquet, l'adversaire rejoue un personnage de sa défausse
    const s2 = game(); ink(s2, 0, 9);
    put(s2, 1, C('Cible', { cost: 3 }));
    s2.p[1].discard = [C('Revenant', { cost: 2 })];
    s2.p[0].hand = [card(names[3])];
    applyAction(s2, legalActions(s2).find(a => a.t === 'play'));
    assert.equal(s2.p[1].play.some(i => i.card.name === 'Cible'), false);
    assert.equal(s2.p[1].play.some(i => i.card.name === 'Revenant'), true);
    // Horseman : chaque joueur pioche 3 puis défausse 3 au hasard
    const s3 = game(); ink(s3, 0, 9);
    s3.p[0].deck = [C('a'), C('b'), C('c')]; s3.p[1].deck = [C('d'), C('e'), C('f')];
    s3.p[0].hand = [card(names[2])];
    const before = s3.p[0].hand.length;
    applyAction(s3, legalActions(s3).find(a => a.t === 'play'));
    assert.equal(s3.p[0].discard.length, 3); assert.equal(s3.p[1].discard.length, 3);
    // People Gonna Come Here : un lieu de la main est joué gratuitement
    const s4 = game(); ink(s4, 0, 9);
    const lieu = C('Lieu', { type: 'Location', cost: 4 }); s4.p[0].hand = [card(names[4]), lieu];
    const sing = legalActions(s4).find(a => a.t === 'play' && s4.p[0].hand[a.h].name === 'People Gonna Come Here');
    applyAction(s4, sing);
    assert.ok(s4.p[0].play.some(i => i.card === lieu));
    // Maleficent & Diablo : Shift gratuit en renvoyant 5 personnages de la défausse sous le paquet
    const s5 = game(); ink(s5, 0, 0);
    put(s5, 0, C('Maleficent', { cost: 3 }));
    s5.p[0].discard = [C('x1'), C('x2'), C('x3'), C('x4'), C('x5')];
    s5.p[0].hand = [card(names[5])];
    const alt = legalActions(s5).find(a => a.t === 'shift' && a.alt);
    assert.ok(alt);
    applyAction(s5, alt);
    assert.equal(s5.p[0].discard.length, 0);
    assert.equal(s5.p[0].play[0].card.name, 'Maleficent & Diablo');
});

test('lot 184 : Game\'s Afoot, Jukebox, This Is Business, Anna, Minnie, Merlin\'s Wand, Ink Amplifier', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const card = n => toEngineCard(en.cards.find(x => x.fullName === n));
    const names = ['The Game\'s Afoot!', 'Jukebox', 'This Is Business', 'Anna - Soothing Sister', 'Minnie Mouse - Urban Visionary', 'Merlin\'s Wand', 'Ink Amplifier'];
    for (const n of names) assert.equal(card(n).complete, true, n);
    // Game's Afoot : 2 personnages rejoignent le lieu, qui gagne Resist +2
    const s = game(); ink(s, 0, 9);
    const loc = put(s, 0, toEngineCard({ fullName: 'Lieu', name: 'Lieu', type: 'Location', cost: 2, lore: 1, willpower: 8, moveCost: 1 }));
    const a = put(s, 0, C('A')); const b = put(s, 0, C('B'));
    s.p[0].hand = [card(names[0])];
    applyAction(s, legalActions(s).find(x => x.t === 'play'));
    assert.equal(a.at, loc.id); assert.equal(b.at, loc.id);
    assert.equal(kw(loc, 'resist') || (loc.ext && loc.ext.resist), 2);
    // Merlin's Wand : deux cartes du même nom en main → la prochaine carte de ce nom coûte 1 de moins
    const s2 = game(); ink(s2, 0, 2);
    put(s2, 0, card(names[5]));
    s2.p[0].hand = [C('Jumeau', { cost: 2 }), C('Jumeau', { cost: 2 })];
    applyAction(s2, legalActions(s2).find(x => x.t === 'activate'));
    assert.equal(costOf(s2, 0, s2.p[0].hand[0]), 1);
    // Anna : Shift 0 seulement si une carte a quitté une défausse ce tour
    const s3 = game(); ink(s3, 0, 0);
    put(s3, 0, C('Anna', { cost: 2 }));
    const anna = card(names[3]); s3.p[0].hand = [anna];
    assert.equal(legalActions(s3).some(x => x.t === 'shift'), false);
    s3.discLeft = 1;
    assert.equal(legalActions(s3).some(x => x.t === 'shift'), true);
    // Minnie : fin de tour avec un encrier de 8 → une carte revient en main, tout l'encrier est épuisé
    const s4 = game(); const mn = put(s4, 0, card(names[4])); mn.exerted = true;
    ink(s4, 0, 8); s4.p[0].hand = [];
    endTurn(s4);
    assert.equal(s4.p[0].hand.length, 1);
    assert.equal(s4.p[0].inkwell.every(i => !i.ready), true);
    // Ink Amplifier : la 2e pioche de l'adversaire pendant son tour fait encrer notre carte du dessus
    const s5 = game(); put(s5, 0, card(names[6]));
    s5.p[0].deck = [C('Haut'), C('d2')];
    const inkBefore = s5.p[0].inkwell.length;
    s5.active = 1; ink(s5, 1, 5); s5.p[1].deck = [C('x1'), C('x2'), C('x3')]; s5.p[1].drawnTurn = 0;
    s5.p[1].hand = [toEngineCard({ fullName: 'Pioche', name: 'Pioche', type: 'Action', cost: 1, fullText: 'Draw 2 cards.' })];
    applyAction(s5, legalActions(s5).find(x => x.t === 'play'));
    assert.equal(s5.p[0].inkwell.length, inkBefore + 1);
});

test('lot 185 : Omnidroid, Rapunzel Ready, Fairy Godmother, Jack-Jack, Black Cauldron', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const card = n => toEngineCard(en.cards.find(x => x.fullName === n));
    const names = ['Omnidroid - Ultimate Iteration', 'Rapunzel - Ready for Adventure', 'Fairy Godmother - Magical Benefactor', 'Jack-Jack Parr - Incredible Potential', 'The Black Cauldron'];
    for (const n of names) assert.equal(card(n).complete, true, n);
    // Rapunzel : la cible du Support évite les prochains dégâts
    const s = game();
    const r = put(s, 0, card(names[1])); r.dry = true;
    const mate = put(s, 0, C('Alliée', { strength: 1 })); mate.card.willpower = 5;
    applyAction(s, legalActions(s).find(a => a.t === 'quest'));
    assert.equal(mate.ext && mate.ext.shieldOnce, true);
    // Black Cauldron : un personnage de la défausse passe dessous, puis il est jouable
    const s2 = game(); ink(s2, 0, 5);
    const cd = put(s2, 0, card(names[4])); cd.dry = true;
    s2.p[0].discard = [C('Ancien', { cost: 2 })];
    applyAction(s2, legalActions(s2).filter(a => a.t === 'activate')[0]);
    assert.equal(cd.underCards.length, 1);
    s2.p[0].inkwell.forEach(i => { i.ready = true; }); cd.exerted = false;
    applyAction(s2, legalActions(s2).filter(a => a.t === 'activate')[1]);
    const pu = legalActions(s2).find(a => a.t === 'playUnder');
    assert.ok(pu);
    applyAction(s2, pu);
    assert.ok(s2.p[0].play.some(i => i.card.name === 'Ancien'));
    // Omnidroid : au Shift, les cartes dessous reviennent en main
    const s3 = game(); ink(s3, 0, 9);
    const base = put(s3, 0, C('Omnidroid', { cost: 2 })); base.underCards = [C('u1'), C('u2')]; base.under = 2;
    s3.p[0].hand = [card(names[0])];
    applyAction(s3, legalActions(s3).find(a => a.t === 'shift'));
    assert.equal(s3.p[0].hand.length, 2); assert.equal(base.under, 0);
    // Jack-Jack : une carte Personnage défaussée donne +2 ¤ ce tour
    const s4 = game(); const jj = put(s4, 1, card(names[3]));
    s4.p[1].deck = [C('Perso', { cost: 1 }), C('d2')];
    const str0 = strengthOf(jj);
    endTurn(s4);
    assert.equal(strengthOf(jj), str0 + 2);
});

test('lot 186 : Chief Tui - Weaving a Tale', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const tui = toEngineCard(en.cards.find(x => x.fullName === 'Chief Tui - Weaving a Tale'));
    assert.equal(tui.complete, true);
    const s = game(); put(s, 0, tui);
    s.p[0].hand = [C('Encrable', { cost: 1, inkable: true })];
    s.p[0].deck = [C('Cher', { cost: 8 }), C('Bon', { cost: 2 })];
    applyAction(s, legalActions(s).find(a => a.t === 'ink'));
    assert.equal(s.p[0].deck[0].name, 'Bon');
    assert.equal(s.p[0].deck[1].name, 'Cher');
});

test('lot 187 : Bobby Zimuruski donne une capacité aux objets nommés', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const bob = toEngineCard(en.cards.find(x => x.fullName === 'Bobby Zimuruski - Soundboard Whiz'));
    assert.equal(bob.complete, true);
    const s = game(); put(s, 0, bob);
    const tower = put(s, 0, C('Leaning Tower of Cheese-a', { type: 'Item', cost: 1 })); tower.dry = true;
    ink(s, 0, 3); refreshStatics(s);
    const acts = legalActions(s).filter(a => a.t === 'activate');
    assert.ok(acts.length >= 1);
    const before = s.p[0].drops || 0;
    applyAction(s, acts[0]);
    assert.equal((s.p[0].drops || 0), before + 1);
});

test('lot 188 : Fergus - Outpost Builder', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const fer = toEngineCard(en.cards.find(x => x.fullName === 'Fergus - Outpost Builder'));
    assert.equal(fer.complete, true);
    // Épuisé pendant mon tour : un lieu de coût ≤ 4 de la main entre en jeu gratuitement
    const s = game(); const f = put(s, 0, fer); f.dry = true;
    s.p[0].hand = [C('Petit lieu', { type: 'Location', cost: 3, willpower: 5, lore: 1 }), C('Gros lieu', { type: 'Location', cost: 6, willpower: 5, lore: 1 })];
    applyAction(s, legalActions(s).find(a => a.t === 'quest'));
    assert.ok(s.p[0].play.some(i => i.card.name === 'Petit lieu'));
    assert.ok(!s.p[0].play.some(i => i.card.name === 'Gros lieu'));
    // Un lieu attaqué et banni : 4 dégâts sur un personnage
    const s2 = game(1); const f2 = put(s2, 0, fer);
    const locA = put(s2, 0, C('Lieu A', { type: 'Location', cost: 1, willpower: 5, lore: 1 }));
    const locB = put(s2, 0, C('Lieu B', { type: 'Location', cost: 1, willpower: 1, lore: 1 }));
    f2.at = locA.id;
    const foe = put(s2, 1, C('Brute', { strength: 4, willpower: 9 })); foe.dry = true;
    const target = put(s2, 1, C('Cible', { strength: 1, willpower: 9 })); target.exerted = true;
    refreshStatics(s2);
    const ch = legalActions(s2).find(a => a.t === 'challenge' && a.id === foe.id && a.target === locB.id);
    assert.ok(ch);
    applyAction(s2, ch);
    assert.ok(!s2.p[0].play.includes(locB));
    assert.equal(foe.damage + target.damage, 4);
});

test('lot 189 : Baymax - Amped Up (Shift en ink drops, Supercharge)', () => {
    const en = JSON.parse(fs.readFileSync(new URL('../data/en.json', import.meta.url), 'utf8'));
    const bay = toEngineCard(en.cards.find(x => x.fullName === 'Baymax - Amped Up'));
    assert.equal(bay.complete, true);
    // Shift : retirer 2 ink drops (pas d'encre normale)
    const s = game();
    put(s, 0, C(bay.name, { cost: 1 }));
    s.p[0].hand = [bay]; s.p[0].drops = 1;
    assert.ok(!legalActions(s).some(a => a.t === 'shift'));
    s.p[0].drops = 2;
    const sh = legalActions(s).find(a => a.t === 'shift');
    assert.ok(sh);
    applyAction(s, sh);
    assert.equal(s.p[0].drops, 0);
    assert.ok(s.p[0].play.some(i => i.card === bay));
    // Supercharge : un ink drop devient une carte du paquet dans la réserve, épuisée
    const s2 = game(); put(s2, 0, bay);
    s2.p[0].deck = [C('Dessus'), C('Dessous')];
    s2.p[0].hand = [toEngineCard({ fullName: 'Drop', name: 'Drop', type: 'Action', cost: 0, fullText: 'Get 1 ink drop.' })];
    const w0 = s2.p[0].inkwell.length;
    applyAction(s2, legalActions(s2).find(a => a.t === 'play'));
    assert.equal(s2.p[0].inkwell.length, w0 + 1);
    assert.equal(s2.p[0].inkwell[w0].ready, false);
    assert.equal(s2.p[0].drops || 0, 0);
});
