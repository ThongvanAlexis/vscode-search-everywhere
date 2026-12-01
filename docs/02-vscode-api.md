# Ce que l'API de VS Code permet (et ne permet pas)

Constats faits le 2026-12-01 sur VS Code 1.116.0. Les vérifications ont été faites en cherchant dans le code
installé (`%LOCALAPPDATA%\Programs\Microsoft VS Code\<commit>\resources\app\out\`), parce que la
documentation ne dit pas tout.

## Raccourci « Shift Shift »

VS Code accepte les raccourcis faits d'**un seul modificateur pressé deux fois** : `"key": "shift shift"`.
Le code est dans `workbench.desktop.main.js`, fonction `_singleModifierDispatch` : elle est appelée au
relâchement de la touche, et la touche ne doit pas avoir été combinée avec une autre.
Le plugin déclare donc `shift shift` dans `package.json`.

## La liste de résultats : `QuickPick`

Le `QuickPick` est la seule fenêtre flottante disponible pour une extension (comme Ctrl+P). Une
webview ne peut s'ouvrir que comme un onglet ou un panneau, donc ce n'est pas une option.

**Problème** : VS Code refiltre et retrie lui-même les éléments selon le texte tapé.

- `QuickPick.sortByLabel` (désactiver le tri) est une **API proposée** (`quickPickSortByLabel`). Elle
  n'est autorisée que pour des extensions Microsoft (liste blanche dans `extensionHostProcess.js`).
- `matchOnLabel` n'est pas exposé du tout aux extensions.
- Fonction `filter()` de la liste : quand le libellé correspond au texte, VS Code le surligne, puis
  trie les éléments surlignés avec son propre algorithme (`compareAnything`). Notre ordre (récents en
  haut, etc.) serait perdu.
- Les éléments sans surlignage gardent leur ordre, parce que le tri est stable. Un élément qui ne
  correspond pas est masqué, sauf s'il a `alwaysShow: true`.

**Contournement retenu** :

- `matchOnDescription = false` et `matchOnDetail = false` (ces deux options sont stables) ;
- `alwaysShow: true` sur chaque élément ;
- dans le **libellé**, un caractère invisible U+2060 (WORD JOINER) est intercalé entre chaque
  caractère. Le filtre de VS Code (`matchesFuzzy` sans correspondance par sous-chaînes séparées :
  regex, préfixe, CamelCase, sous-chaîne contiguë) ne trouve plus rien. La correspondance CamelCase
  échoue aussi, parce que moins de 60 % des caractères sont des lettres. Rien n'est donc surligné ni
  retrié.
- **Limite connue** : un `*` dans la requête devient `.*` dans la regex de VS Code, et le libellé
  correspond à nouveau. Le plugin gère ce cas (voir `03-architecture.md`).
- Effet de bord : VS Code ne surligne plus les lettres trouvées. Les éléments ne peuvent pas fournir
  leurs propres surlignages : c'est aussi une API proposée.

## En-tête, onglets et boutons à cocher (VS Code 1.109 et plus)

Trois éléments de l'API sont stables depuis 1.109 (vérifié dans `@types/vscode` 1.100 à 1.116). C'est
pourquoi le plugin demande `^1.109.0`.

- `QuickPick.prompt` : une ligne de texte entre la saisie et la liste. Elle porte la rangée d'onglets,
  et le titre (`title`) au-dessus porte « Searching in project … ».
- `QuickInputButton.toggle: { checked }` : un vrai bouton à cocher. VS Code inverse lui-même `checked` au
  clic, avant d'appeler `onDidTriggerButton`.
- `QuickInputButton.location` : `Title` (barre de titre), `Inline` (à droite de la saisie) ou
  `Input` (dans la saisie). EVERYTHING et les options du texte sont `Inline`.

## Projet actif et explorateur

- Un « projet » est un dossier racine du workspace (`workspace.workspaceFolders`). Celui d'un fichier se
  trouve avec `workspace.getWorkspaceFolder(uri)`.
- Les extensions ne peuvent pas lire la sélection de l'explorateur de fichiers : il n'existe pas d'API
  stable pour ça. Les clés de contexte comme `explorerResourceIsFolder` servent dans les clauses `when`,
  mais leur valeur n'est pas lisible.
- Par défaut, le plugin suit l'éditeur actif. Mais sélectionner un **dossier** (par exemple une racine)
  n'ouvre rien, et la recherche restait alors sur l'ancien projet (signalé à l'usage le 2026-12-01).
- Contournement retenu, pour `Shift Shift` seulement quand l'explorateur a le focus (`filesExplorerFocus`) :
  - garder le texte du presse-papiers ;
  - lancer la commande intégrée `copyFilePath` (« Copy Path »). Sans argument, elle copie la sélection
    de la liste qui a le focus, donc celle de l'explorateur, et à défaut le fichier de l'éditeur ;
  - lire le chemin, puis remettre le texte d'avant.

  Le test d'intégration le vérifie avec de vraies touches sur un dossier racine, et vérifie que le
  presse-papiers est restauré. Effets de bord inévitables : un contenu non textuel (image, fichiers) est
  remplacé par du texte, et l'historique du presse-papiers peut garder le chemin. Le réglage
  `followExplorerSelection` désactive ce contournement.
- Le menu contextuel de l'explorateur (`explorer/context`) reçoit l'URI cliquée sans passer par le
  presse-papiers.

## Recherche de texte

- `workspace.findTextInFiles` est une API **proposée** : on ne peut pas l'utiliser.
- VS Code embarque ripgrep : `<appRoot>/node_modules/@vscode/ripgrep/bin/rg.exe` (présent dans 1.116).
  Les anciennes versions le mettaient dans `node_modules.asar.unpacked/...`. Le plugin essaie les deux
  chemins et lance `rg --json`.

## Classes et symboles

- Commande `vscode.executeWorkspaceSymbolProvider` (stable) : elle interroge les serveurs de langage
  (Pylance pour Python) et renvoie des `SymbolInformation` avec leur type (`SymbolKind`).
- Onglet Classes : on garde `Class`, `Interface`, `Struct` et `Enum`. Onglet Symbols : tout.
- Le serveur filtre déjà par la requête, à sa façon. Le plugin **re-note** chaque résultat avec son
  propre algorithme de correspondance, porté de PyCharm, pour garder un classement cohérent.

## Actions (commandes)

- `vscode.commands.getCommands()` renvoie les **identifiants** des commandes, sans titre.
- Les titres lisibles ne sont disponibles que pour les commandes déclarées par des extensions, y
  compris les extensions intégrées comme git, markdown ou python, via
  `extensions.all[i].packageJSON.contributes.commands`. Les titres en `%clé%` se résolvent avec le
  fichier `package.nls.json` de l'extension.
- Les commandes internes du « workbench » (par exemple *Toggle Word Wrap*) n'ont pas de titre
  accessible. Le plugin ajoute donc en bas de l'onglet une ligne « chercher dans la palette de
  commandes », qui ouvre la palette native avec la requête (`workbench.action.quickOpen` avec `>`).

## Historique des fichiers ouverts

Il n'y a pas d'API pour l'historique « fichiers récents » de VS Code. Le plugin tient le sien
(équivalent de `EditorHistoryManager`) en écoutant `window.onDidChangeActiveTextEditor`. Il le
sauvegarde dans `ExtensionContext.workspaceState`, donc séparément pour chaque dossier ouvert.
