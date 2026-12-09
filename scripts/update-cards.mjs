#!/usr/bin/env node
// Met à jour data/{en,fr,de,it}.json depuis LorcanaJSON (https://lorcanajson.org).
// Utilisé par .github/workflows/update-cards.yml (les runners GitHub ont accès à Internet).
// Usage : node scripts/update-cards.mjs [--force] [--slim-only]
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import { isPlayableCard } from '../js/core/playability.js';

const LANGS = ['en', 'fr', 'de', 'it'];
const BASE = 'https://lorcanajson.org/files/current';
const root = path.resolve(import.meta.dirname, '..');
const force = process.argv.includes('--force');

async function download(lang) {
    const json = `${BASE}/${lang}/allCards.json`;
    let res = await fetch(json);
    if (res.ok) return res.json();
    // Repli : archive zip
    const zipUrl = `${json}.zip`;
    res = await fetch(zipUrl);
    if (!res.ok) throw new Error(`${lang} : HTTP ${res.status} (${json} et ${zipUrl})`);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), `lorcana-${lang}-`));
    const zip = path.join(dir, 'cards.zip');
    fs.writeFileSync(zip, Buffer.from(await res.arrayBuffer()));
    execFileSync('unzip', ['-o', '-q', zip, '-d', dir]);
    const file = fs.readdirSync(dir).find(f => f.endsWith('.json'));
    return JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
}

// Champs inutilisés par le site : retirés pour diviser la taille des fichiers par ~2
// (chargement et changement de langue plus rapides, surtout sur mobile).
const DROP_FIELDS = ['abilities', 'foilTypes', 'fullTextSections', 'artistsNormalized',
    'allowedInTournamentsFromDate', 'code', 'fullIdentifier', 'reprintedAsIds', 'reprintOfId', 'effects'];

export function slim(data) {
    (data.cards || []).forEach(card => {
        DROP_FIELDS.forEach(f => delete card[f]);
        if (card.images) delete card.images.foilMask;
    });
    return data;
}

function summary(data) {
    const sets = Object.keys(data.sets || {});
    const withCards = new Set((data.cards || []).map(c => c.setCode));
    return {
        generatedOn: data.metadata?.generatedOn,
        cards: data.cards?.length || 0,
        unplayable: (data.cards || []).filter(c => !isPlayableCard(c)).length,
        latestSetWithCards: sets.filter(s => /^\d+$/.test(s) && withCards.has(s)).sort((a, b) => b - a)[0]
    };
}

const slimOnly = process.argv.includes('--slim-only');
let changed = 0;
for (const lang of LANGS) {
    if (slimOnly) {
        const file = path.join(root, 'data', `${lang}.json`);
        fs.writeFileSync(file, JSON.stringify(slim(JSON.parse(fs.readFileSync(file, 'utf8')))));
        console.log(`${lang} : allégé.`);
        continue;
    }
    const file = path.join(root, 'data', `${lang}.json`);
    const current = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
    let fresh;
    try {
        fresh = await download(lang);
    } catch (err) {
        console.error(`⚠️  ${err.message}`);
        continue;
    }
    if (!Array.isArray(fresh.cards) || fresh.cards.length < (current?.cards?.length || 0) * 0.9) {
        console.error(`⚠️  ${lang} : données suspectes (${fresh.cards?.length} cartes), fichier conservé.`);
        continue;
    }
    const before = current ? summary(current) : null;
    const after = summary(fresh);
    if (!force && before && before.generatedOn === after.generatedOn) {
        console.log(`${lang} : déjà à jour (${after.generatedOn}).`);
        continue;
    }
    fs.writeFileSync(file, JSON.stringify(slim(fresh)));
    changed++;
    console.log(`${lang} : ${before?.cards ?? 0} → ${after.cards} cartes, dernière extension ${after.latestSetWithCards}, ${after.unplayable} injouables (${after.generatedOn}).`);
}
console.log(changed ? `${changed} fichier(s) mis à jour.` : 'Aucun changement.');
