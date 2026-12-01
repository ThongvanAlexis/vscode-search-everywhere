# Search Everywhere pour VS Code

La recherche « Shift Shift » de PyCharm dans VS Code : une seule fenêtre pour chercher des fichiers,
des classes, des symboles, des commandes et du texte. Les résultats sont classés comme dans PyCharm,
avec les fichiers récents en haut.

## Installer

Prérequis : VS Code 1.109 ou plus récent, Node.js (déjà installé ici) et la commande `code` dans le
PATH (VS Code l'installe par défaut sous Windows).

```powershell
cd global-search-plugin
npm install            # une seule fois : récupère les outils de compilation
npm run install-local  # vérifie, compile, crée search-everywhere.vsix et l'installe dans VS Code
```

Ensuite, dans VS Code : `Ctrl+Shift+P` puis **Developer: Reload Window**, ou fermer et rouvrir VS Code.

Sans ligne de commande : vue **Extensions** (`Ctrl+Shift+X`), menu `…` en haut, **Install from
VSIX…**, puis choisir `search-everywhere.vsix` (créé par `npm run package`).

- **Mettre à jour** après une modification du code : relancer `npm run install-local`.
- **Désinstaller** : `code --uninstall-extension ThongvanAlexis.search-everywhere`, ou bouton *Uninstall* dans
  la vue Extensions.

## Utiliser

| Touche | Effet |
| --- | --- |
| `Shift` `Shift` | ouvre la recherche (onglet *All*) |
| `Shift` `Shift`, fenêtre ouverte | coche ou décoche **EVERYTHING** : le projet actif seulement, ou tous les projets du workspace |
| `Tab` / `Shift+Tab` | onglet suivant / précédent : All, Classes, Files, Symbols, Actions, Text |
| `Entrée` | ouvre le résultat |
| `Shift+Entrée` | ouvre le résultat dans un éditeur à côté |
| `Alt+C` / `Alt+W` / `Alt+X` | onglet Text : respecter la casse / mots entiers / regex |
| `Échap` | ferme |

- **Projet actif** : dans un workspace à plusieurs dossiers (par exemple `frontend` et `backend`), la
  recherche ne porte que sur le dossier qui contient le fichier de l'éditeur actif. La ligne du haut
  l'indique : « Searching in project frontend ». Le bouton globe à droite de la saisie (ou
  `Shift Shift`) passe à « Searching in EVERYTHING ». À chaque ouverture, on revient au projet actif.
- **Depuis l'explorateur** : `Shift Shift` quand l'explorateur a le focus cherche dans le projet du
  fichier ou du dossier sélectionné (par exemple le dossier racine `backend`). Le clic droit **Search
  Everywhere in This Project** fait la même chose.
  - VS Code ne donne pas la sélection de l'explorateur aux extensions. Le plugin lance donc **Copy
    Path**, lit le chemin, puis remet le texte qui était dans le presse-papiers.
  - Deux effets de bord : si le presse-papiers contenait une image ou des fichiers, ils sont remplacés
    par ce texte ; et l'historique du presse-papiers de Windows (`Win+V`) peut garder le chemin.
  - Réglage `searchEverywhere.followExplorerSelection` pour désactiver. Depuis l'éditeur, le
    presse-papiers n'est jamais touché.
- On peut cliquer sur les icônes en haut à droite pour changer d'onglet ; l'onglet actif est coché.
- `capDi` trouve `capture_dialogs.py` et `CDP` trouve `CaptureDialogsPane` : comme dans PyCharm, les
  lettres tapées se placent sur les débuts de mots.
- `tools/capt` limite la recherche aux dossiers qui contiennent `tools`.
- `fichier.py:42` ouvre le fichier à la ligne 42.
- `*` est un joker. Dans la zone de saisie, il s'affiche `∗` : c'est voulu (voir
  `docs/02-vscode-api.md`).
- *Classes* et *Symbols* viennent du serveur de langage. Pour Python, il faut l'extension Python de
  Microsoft (Pylance).
- *Actions* liste les commandes des extensions. La dernière ligne ouvre la palette de commandes de
  VS Code avec le même texte, pour les commandes internes de VS Code.

### Raccourcis façon PyCharm (facultatif)

Le plugin ne prend que `Shift Shift`, pour ne rien casser. Pour retrouver les raccourcis de PyCharm,
ouvrir `Ctrl+Shift+P` puis **Preferences: Open Keyboard Shortcuts (JSON)** et ajouter :

```json
[
  { "key": "ctrl+shift+n", "command": "searchEverywhere.openFiles" },
  { "key": "ctrl+n", "command": "searchEverywhere.openClasses" },
  { "key": "ctrl+alt+shift+n", "command": "searchEverywhere.openSymbols" },
  { "key": "ctrl+shift+a", "command": "searchEverywhere.openActions" }
]
```

Attention : dans VS Code, `Ctrl+N` crée un fichier et `Ctrl+Shift+N` ouvre une fenêtre. Ces lignes
remplacent ces raccourcis.

### Réglages

`Ctrl+,` puis chercher « Search Everywhere ».

| Réglage | Défaut | Rôle |
| --- | --- | --- |
| `searchEverywhere.exclude` | `.venv`, `venv`, `__pycache__`, `node_modules`, caches, `.idea` | dossiers ignorés, en plus de `files.exclude` et `search.exclude` |
| `searchEverywhere.defaultScope` | `project` | à l'ouverture : le projet actif (`project`) ou tout le workspace (`everything`) |
| `searchEverywhere.followExplorerSelection` | `true` | `Shift Shift` dans l'explorateur suit la sélection (passe par le presse-papiers, voir plus haut) |
| `searchEverywhere.recentFilesAtTop` | `true` | fichiers récents toujours en tête, comme PyCharm |
| `searchEverywhere.maxRecentFiles` | `50` | taille de l'historique par workspace |
| `searchEverywhere.textSearchInAllTab` | `true` | résultats texte en bas de l'onglet All |
| `searchEverywhere.textSearchMinQueryLength` | `3` | longueur minimale avant de chercher du texte dans All |

## Développer

```powershell
npm run check             # vérification des types + tests unitaires (vitest)
npm run test:integration  # lance une instance séparée de VS Code et teste la fenêtre de recherche
npm run watch             # recompile à chaque modification
```

`F5` dans VS Code ouvre une seconde fenêtre avec le plugin chargé depuis les sources.

## Documentation

- `docs/01-pycharm-search-everywhere.md` : comment PyCharm classe les résultats, avec les fichiers
  source de `intellij-community` à relire
- `docs/02-vscode-api.md` : ce que VS Code permet et les contournements
- `docs/03-architecture.md` : organisation du code et écarts assumés avec PyCharm
- `tools/pycharm-oracle/` : programme qui compare notre matcher à celui de PyCharm
- `NOTICE.md` : une partie du code est portée de l'IntelliJ Platform (Apache 2.0)
