# Architecture du plugin

Comment le plugin reproduit Search Everywhere (voir `01-pycharm-search-everywhere.md`) avec ce que
VS Code permet (voir `02-vscode-api.md`).

## Principe

```
Shift Shift ─► SearchEverywhereUI (QuickPick + onglets)
                   │ à chaque frappe (avec un léger délai)
                   ▼
            contributeurs, en parallèle ──► ResultsAccumulator ──► liste triée ──► QuickPick
            (récents, fichiers, classes,        (doublons, tri façon
             symboles, actions, texte)           onglet All de PyCharm)
```

Un **contributeur** correspond à une source de résultats, comme dans PyCharm. Chaque onglet n'en
interroge qu'un seul, sauf *All* qui les interroge tous. Les résultats arrivent par lots et la liste
est réaffichée à chaque lot.

## Organisation du code

| Dossier | Rôle | Dépend de `vscode` ? |
| --- | --- | --- |
| `src/matching/` | algorithme de correspondance porté de PyCharm (`minusculeMatcher.ts`), recherche de fichiers (`fileMatcher.ts`), index en mémoire (`fileIndex.ts`) | non |
| `src/ranking/` | proximité (`proximity.ts`), fusion et tri des résultats (`accumulator.ts`) | non |
| `src/history/` | historique des fichiers récents, statistiques d'usage des commandes | non (logique) |
| `src/core/` | types partagés : résultat, contributeur, onglets | non |
| `src/vscode/` | tout ce qui parle à VS Code : index des fichiers du workspace, suivi des onglets, contributeurs, interface | oui |
| `src/extension.ts` | point d'entrée : crée les services et enregistre les commandes | oui |

Tout ce qui ne dépend pas de `vscode` est testé par vitest (`test/unit/`). Le matcher est vérifié
contre PyCharm lui-même (`tools/pycharm-oracle/`).

## Règles de classement reprises de PyCharm

- **Score de correspondance** : `MinusculeMatcher`, porté à l'identique (20 965 cas vérifiés).
- **Onglet All** (`MixedListFactory`) : les fichiers récents d'abord, puis par poids décroissant, puis
  par `sortWeight` de contributeur croissant (Classes 100, Fichiers 200, Symboles 300,
  Actions 400, Texte 1500 ; récents 70). Le tri est stable.
- **Doublons** (`AbstractEqualityProvider`) : le même élément trouvé deux fois est gardé une seule
  fois, avec le meilleur des deux. Un fichier récent n'est jamais remplacé.
- **Fichiers récents** (`RecentFilesSEContributor`) : historique du plus récent au plus ancien, sans
  le fichier affiché ; filtrés sur le nom par `"*" + motif` ; triés par score, à score égal par
  récence.
- **Fichiers** (`GotoFileItemProvider`) : voir `fileMatcher.ts`.
- **Proximité** : ouvert dans un onglet, puis même dossier que le fichier courant, puis même dossier
  de workspace.

## Écarts assumés

| PyCharm | Plugin | Pourquoi |
| --- | --- | --- |
| Onglets *Files*, *Classes* et *Actions* triés par un modèle CatBoost | *Files* : les récents d'abord, puis l'ordre heuristique. *Actions* : score de correspondance, puis nombre et récence d'utilisation enregistrés par le plugin | Le modèle n'est pas portable, mais il s'appuie surtout sur la récence et l'usage, que l'on reprend |
| Classes et symboles trouvés dans l'index de PyCharm | Fournis par le serveur de langage (Pylance) via `vscode.executeWorkspaceSymbolProvider`, puis re-notés par notre matcher | Pas d'index de symboles accessible autrement |
| Toutes les actions de l'IDE | Les commandes déclarées par les extensions (titres lisibles), plus une ligne « chercher dans la palette de commandes » | Les titres des commandes internes de VS Code ne sont pas exposés |
| Texte surligné dans les résultats | Pas de surlignage | Les surlignages personnalisés sont une API proposée ; le contournement du tri (U+2060) empêche aussi le surlignage natif |
| Un `*` tapé reste un `*` | Le plugin le remplace dans le champ par `∗` (U+2217), qu'il traite comme un joker | Sinon VS Code transforme `*` en `.*` dans sa regex et retrie la liste |

## Paramètres (`searchEverywhere.*`)

Voir `package.json`, section `contributes.configuration`, pour la liste à jour.
