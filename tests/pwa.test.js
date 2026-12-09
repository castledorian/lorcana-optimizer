import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');

function listJs(dir) {
    return fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap(e =>
        e.isDirectory() ? listJs(`${dir}/${e.name}`) : e.name.endsWith('.js') ? [`${dir}/${e.name}`] : []);
}

const sw = read('sw.js');
const shell = [...sw.matchAll(/^\s+'([^']+)',?$/gm)].map(m => m[1]);

test('la version du service worker suit le ?v= de index.html', () => {
    const swVersion = sw.match(/const VERSION = '([^']+)'/)[1];
    const html = read('index.html');
    const versions = [...html.matchAll(/\?v=([\w.-]+)/g)].map(m => m[1]);
    assert.ok(versions.length >= 2);
    versions.forEach(v => assert.equal(v, swVersion, 'Incrémentez VERSION dans sw.js et ?v= dans index.html ensemble'));
});

test('tous les fichiers JS sont mis en cache hors ligne', () => {
    const missing = listJs('js').filter(f => !shell.includes(f));
    assert.deepEqual(missing, []);
});

test('chaque fichier du cache existe', () => {
    shell.filter(f => f !== './').forEach(f => assert.ok(fs.existsSync(path.join(root, f)), `${f} manquant`));
});

test('le manifeste est valide', () => {
    const m = JSON.parse(read('manifest.webmanifest'));
    assert.equal(m.display, 'standalone');
    assert.ok(m.icons.some(i => i.sizes === '512x512'));
    m.icons.forEach(i => assert.ok(fs.existsSync(path.join(root, i.src))));
});
