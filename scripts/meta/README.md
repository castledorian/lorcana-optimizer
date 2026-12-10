# Données méta

## Decks méta réels : `meta/decks.json`

Ces decks sont **copiés-collés à la main** depuis la page publique de statistiques
(par exemple https://duels.ink/stats/infinity-bo1), puis importés avec :

```
npm run meta:import -- decks-colles.txt --source duels.ink --url https://duels.ink/stats/infinity-bo1 --format "Infinity BO1" --append
```

Trois formats de texte collé sont acceptés :

1. **Page de stats entière** (le plus simple) : sur la page, Ctrl+A puis Ctrl+C, et coller tel quel.
   Chaque bloc « Archétype Amber/Steel » donne le nombre de listes, de parties, le taux de victoire
   et la liste ; le reste de la page est ignoré.
2. **Decks séparés par une ligne vide**, sans en-tête : nommés d'après leurs encres
   (« Ambre / Acier 1 »…), sans statistiques (`--criteria "WR > 40 %"` pour noter le critère de sélection).
3. **En-tête « === »** écrit à la main :

Format 3 : un en-tête « === » par deck (nom de l'archétype, puis facultativement
le taux de victoire et le nombre de parties, séparés par « | »), suivi de la liste exportée.

```
=== Amber/Steel Steelsong | WR 54.2 % | 1200 parties
4 Nom de carte - Version
...
=== Ruby/Sapphire | 51,0 % | 800 parties
...
```

- Les noms de cartes passent par l'import de deck du site (toutes langues). Une carte inconnue ou
  ambiguë, ou un deck de moins de 60 cartes, **bloque l'écriture** : rien n'est deviné. Une faute
  de frappe corrigée est seulement signalée.
- Les cartes sont stockées en anglais (identifiants du moteur), avec la source, l'URL, le format et
  la date de collecte sur chaque deck. `--append` remplace tous les decks de la même source et du même format, et garde les autres.
- Le texte collé est conservé dans `meta/sources/` (trace de la collecte, ré-importé par les tests).
- `--date AAAA-MM-JJ` fixe la date de collecte (par défaut : aujourd'hui).

## Pourquoi pas de collecte automatique ?

Vérifié en décembre 2026 :

- **duels.ink** : la page `/stats` est rendue à partir de `/api/`, interdit par leur `robots.txt`,
  qui interdit aussi tout le site aux robots d'IA (dont `anthropic-ai` et `ClaudeBot`).
- **inkdecks.com** : pas d'API ni d'export ; leurs conditions interdisent la reproduction sans autorisation écrite.

D'où le copier-coller par une personne, avec la source citée sur le site.

## Statistiques agrégées (`archetypes.json`, `matchups.json`, `card_winrates.json`)

Ils contiennent aujourd'hui des **exemples fictifs** (`"sample": true`), ignorés par le site.
Pour les remplacer, retirer `"sample": true` et respecter ce format :

- `archetypes.json` : `{ "updated": "AAAA-MM-JJ", "source": "…", "archetypes": [{ "name": "Amber/Steel", "colors": ["Amber","Steel"], "globalWinrate": 52.1, "gamesPlayed": 1200 }] }`
- `matchups.json` : `{ …, "matchups": [{ "archetypeA": "Amber/Steel", "archetypeB": "Ruby/Sapphire", "winrateA": 54.0, "winrateB": 46.0, "gamesPlayed": 300 }] }`
- `card_winrates.json` : `{ …, "cardWinrates": [{ "fullName": "…", "winrate": 55.1, "gamesPlayed": 1400 }] }`
