# Données méta

`meta/*.json` contient aujourd'hui des **exemples fictifs** (champ `"sample": true`).
Le site les ignore tant qu'ils sont marqués ainsi, pour ne jamais afficher de fausses statistiques.

## Pourquoi pas encore de source automatique ?

Vérifié en décembre 2026 :

- **duels.ink** : la page `/stats` est rendue côté navigateur à partir de `/api/`, interdit par leur
  `robots.txt`, qui bloque aussi les robots d'IA. Aucune API publique ni export documentés.
- **inkdecks.com** : pas d'API ni d'export ; leurs conditions interdisent la reproduction sans autorisation écrite.

Collecter ces pages automatiquement ne serait pas respectueux de leurs règles.

## Pour brancher de vraies données

Remplacer les trois fichiers en respectant ce format et en retirant `"sample": true` :

- `archetypes.json` : `{ "updated": "AAAA-MM-JJ", "source": "…", "archetypes": [{ "name": "Amber/Steel", "colors": ["Amber","Steel"], "globalWinrate": 52.1, "gamesPlayed": 1200 }] }`
- `matchups.json` : `{ …, "matchups": [{ "archetypeA": "Amber/Steel", "archetypeB": "Ruby/Sapphire", "winrateA": 54.0, "winrateB": 46.0, "gamesPlayed": 300 }] }`
- `card_winrates.json` : `{ …, "cardWinrates": [{ "fullName": "…", "winrate": 55.1, "gamesPlayed": 1400 }] }`

Sources possibles : accord avec les mainteneurs d'un site de statistiques, ou export de vos propres parties.
