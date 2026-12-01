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
| `src/history/` | historique des fichiers récents (`recentHistory.ts`), statistiques d'usage des commandes (`usageStats.ts`) | non |
| `src/core/` | types partagés (`types.ts`, `contributor.ts`), icônes et textes affichés (`presentation.ts`), contournements du QuickPick (`quickPickText.ts`) | non |
| `src/vscode/` | ce qui parle à VS Code : réglages, index des fichiers (`workspaceIndex.ts`), suivi des onglets (`editorTracker.ts`), contributeurs (`contributors/`), fenêtre (`searchEverywhereUI.ts`), ouverture des résultats (`navigate.ts`) | oui |
| `src/extension.ts` | point d'entrée : crée les services et enregistre les commandes | oui |

## Tests

- `test/unit/` (vitest, `npm run check`) : tout ce qui ne dépend pas de `vscode`. Le matcher est
  vérifié contre PyCharm lui-même sur 20 965 cas (`tools/pycharm-oracle/`).
- `test/integration/` (`npm run test:integration`) : lance le VS Code installé avec un profil jetable
  sur `fixture-workspace/`. Il vérifie que VS Code ne retrie pas nos résultats, avec des cas témoins
  qui montrent qu'il les retrie sans le contournement, puis pilote la fenêtre de bout en bout. Les
  classes et symboles ne sont pas couverts : les autres extensions, dont Pylance, sont désactivées
  pendant ce test.

## Portée : projet actif ou EVERYTHING

Ce n'est pas dans PyCharm : un workspace VS Code peut contenir plusieurs projets (dossiers racines).

- `src/core/scope.ts` : `SearchScope` vaut soit `{ kind: 'project', name, rootKey }`, soit EVERYTHING.
  `isInScope` compare des URI sous forme de chaînes.
- Le projet actif est le dossier racine de l'onglet actif. À défaut, c'est le dernier connu (mémorisé
  dans le `workspaceState`), puis le seul dossier s'il n'y en a qu'un. Sans projet, la recherche porte
  sur EVERYTHING. Voir `EditorTracker.activeProject`.
- Exception : avec le focus dans l'explorateur, `Shift Shift` lance `searchEverywhere.openFromExplorer`
  (clauses `when` disjointes avec `searchEverywhere.open`). Le projet vient alors de la sélection de
  l'explorateur (`src/vscode/explorerSelection.ts`, via le presse-papiers, voir docs/02).
- Chaque requête transporte la portée (`SearchRequest.scope`) :
  - fichiers : un index par dossier racine (`WorkspaceIndex.scoped`) ;
  - récents : filtrés par `isInScope` ;
  - classes et symboles : filtrés par `getWorkspaceFolder` ;
  - texte : ripgrep ne reçoit que le dossier du projet ;
  - commandes : elles ne dépendent d'aucun projet.
- EVERYTHING est décoché à chaque ouverture, comme « Include non-project items » dans PyCharm (réglage
  `searchEverywhere.defaultScope`). `Shift Shift` dans la fenêtre le coche ou le décoche.

## Recherche en direct

À chaque frappe, une nouvelle « génération » de recherche démarre et l'ancienne est abandonnée. Les
sources rapides (récents, fichiers, commandes) partent tout de suite. Les classes et symboles partent
après 120 ms et le texte après 200 ms, pour ne pas solliciter Pylance ni ripgrep à chaque lettre. La
liste est réaffichée au plus toutes les 30 ms. Si l'utilisateur a déplacé la sélection, elle reste
sur le même résultat quand de nouveaux lots arrivent.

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
| Onglets *Files*, *Classes* et *Actions* triés par un modèle CatBoost | *Files* : les récents d'abord, puis l'ordre heuristique. *Actions* : score de correspondance, puis nombre et récence d'utilisation enregistrés par le plugin | Le modèle est portable, mais il attend ~40 variables propres à PyCharm (docs/01 §7), et *All* ne s'en sert pas. Il s'appuie surtout sur la récence et l'usage, que l'on reprend |
| Classes et symboles trouvés dans l'index de PyCharm | Fournis par le serveur de langage (Pylance) via `vscode.executeWorkspaceSymbolProvider`, puis re-notés par notre matcher | Pas d'index de symboles accessible autrement |
| Toutes les actions de l'IDE | Les commandes déclarées par les extensions (titres lisibles), plus une ligne « chercher dans la palette de commandes » | Les titres des commandes internes de VS Code ne sont pas exposés |
| Texte surligné dans les résultats | Pas de surlignage | Les surlignages personnalisés sont une API proposée ; le contournement du tri (U+2060) empêche aussi le surlignage natif |
| Un `*` tapé reste un `*` | Le plugin le remplace dans le champ par `∗` (U+2217), qu'il traite comme un joker | Sinon VS Code transforme `*` en `.*` dans sa regex et retrie la liste |

## Paramètres (`searchEverywhere.*`)

Voir `package.json`, section `contributes.configuration`, pour la liste à jour.
