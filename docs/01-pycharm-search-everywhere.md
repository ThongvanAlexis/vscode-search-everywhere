# Comment fonctionne « Search Everywhere » (Shift Shift) dans PyCharm

Recherche faite le 2026-12-01 sur PyCharm Community 2024.3.1.1, build `PC-243.22562.220`.

## Sources

- PyCharm Community est open source (Apache 2.0). Le code de cette version est dans le dépôt
  [`JetBrains/intellij-community`](https://github.com/JetBrains/intellij-community/tree/pycharm/243.22562.220),
  tag `pycharm/243.22562.220`. Les chemins de fichiers de ce document sont relatifs à ce tag.
- Modules concernés : `platform/util/text-matching` et `platform/util/base` (correspondance des noms),
  `platform/lang-impl` (Search Everywhere, recherche de fichiers, proximité) et
  `plugins/search-everywhere-ml` (le classement par machine learning).

Les noms de classes ci-dessous sont dans le paquet `com.intellij.ide.actions.searcheverywhere` sauf
mention contraire.

## Réponses courtes

| Question | Réponse |
| --- | --- |
| D'où viennent les résultats ? | De « contributeurs », un par type de résultat. Chaque onglet en affiche un seul, l'onglet *All* les mélange tous. |
| Pourquoi les fichiers récents sont en haut ? | Dans *All*, le contributeur « fichiers récents » est **toujours** classé avant les autres (réglage `search.everywhere.recent.at.top`, actif par défaut). |
| Comment est calculé le score de correspondance ? | Par `MinusculeMatcherImpl` : correspondance par « bosses » CamelCase et par mots, avec un score entier (§4). |
| Y a-t-il du machine learning ? | Oui, un modèle CatBoost trie les onglets *Files*, *Classes* et *Actions*. **L'onglet *All* n'utilise pas de ML par défaut** (§7). |
| Comment départager deux fichiers de même nom ? | Par proximité : ouvert dans un éditeur, même dossier que le fichier courant, même racine, etc. (§6). |

## 1. Les onglets et leurs contributeurs

| Onglet | Classe | `getSortWeight()` |
| --- | --- | --- |
| Classes | `ClassSearchEverywhereContributor` | 100 |
| Files | `FileSearchEverywhereContributor` | 200 |
| Symbols | `SymbolSearchEverywhereContributor` | 300 |
| Actions | `ActionSearchEverywhereContributor` | 400 |
| Text | `com.intellij.find.impl.TextSearchContributor` | 1500 |
| *(All seulement)* fichiers récents | `RecentFilesSEContributor` | 70 |
| *(All seulement)* « top hits » | `TopHitSEContributor` | 50 |

*All* interroge tous les contributeurs en parallèle (`MixedResultsSearcher`) et fusionne leurs
résultats dans une seule liste. Il y a aussi un contributeur calculatrice et un contributeur
de configurations d'exécution.

Chaque résultat porte une **priorité** : le poids (`FoundItemDescriptor.getWeight()`) que le
contributeur lui donne, en pratique le score de correspondance du §4.

## 2. Ordre de la liste dans l'onglet *All*

`MixedListFactory.createModel()` trie avec ce comparateur, en ordre décroissant :

1. **Contributeurs prioritaires**, dans cet ordre : calculatrice, autocomplétion, commandes,
   `TopHitSEContributor`, puis `RecentFilesSEContributor` si `search.everywhere.recent.at.top` est
   actif (valeur par défaut : `true`). Tout autre contributeur a la priorité 0.
2. Ensuite la **priorité de l'élément** (le score de correspondance), la plus haute en premier.
3. À égalité, le contributeur au plus petit `getSortWeight()` passe devant.

**Doublons** (`MixedResultsSearcher.ResultsAccumulator.addElement`) : si le même fichier est trouvé par
deux contributeurs, on garde celui qui gagne au comparateur. Avec `recent.at.top`, un résultat du
contributeur « récents » n'est **jamais** remplacé (`fixReplaceAction`). Un fichier récent reste donc
dans la section des récents, en haut de la liste.

## 3. Le contributeur des fichiers récents

`RecentFilesSEContributor.fetchWeightedElements()` :

- part de l'historique des éditeurs (`EditorHistoryManager.getFileList()`), le plus récent d'abord ;
- **retire le ou les fichiers affichés** dans l'éditeur (`FileEditorManager.getSelectedFiles()`) ;
- si le motif n'est pas vide, garde les fichiers dont le **nom** (pas le chemin) correspond à
  `"*" + motif`, avec la préférence pour les correspondances en début de nom (§4.3) ;
- trie par score de correspondance décroissant. Le tri est stable : à score égal, l'ordre de récence
  est conservé.

Il existe un réglage avancé `ide.max.recent.files` (50 par défaut). Je suppose qu'il limite cet
historique, mais je n'ai pas lu le code qui l'applique.

## 4. Le score de correspondance : `MinusculeMatcherImpl`

Classe `com.intellij.psi.codeStyle.MinusculeMatcherImpl`. C'est le cœur de la recherche par nom, et il
est porté tel quel dans le plugin.

### 4.1 Ce qui correspond

- Le motif est découpé en fragments. Chaque fragment doit correspondre **au début d'un mot** du nom.
  Un mot commence à une majuscule après une minuscule, à un chiffre ou après un caractère non
  alphanumérique (`NameUtilCore.isWordStart`). Exemple : `capDi` trouve `capture_dialogs.py`, et `CDP`
  trouve `CaptureDialogsPane`.
- Les caractères `' '` et `'*'` sont des jokers. `*` en tête de motif autorise la correspondance au
  milieu d'un mot. Les motifs de fichiers sont toujours préfixés par `*`.
- Les séparateurs de mots du motif sont espace, `_`, `-`, `:`, `+` et `.`.
- Filtre rapide : toutes les lettres significatives du motif doivent apparaître dans l'ordre dans le
  nom, sinon on rejette tout de suite.
- Insensible à la casse pour les fichiers (`MatchingCaseSensitivity.NONE`).

### 4.2 Le score (`matchingDegree`)

```
score = (début de mot ? 1000 : 0)
      + somme des bonus de casse par caractère
      - nombre de fragments
      - 10 × bosses sautées
      + (aucun séparateur dur avant le premier fragment ? 2 : 0)
      + (commence au caractère 0 ? 1 : 0)
      + (va jusqu'au dernier caractère ? 1 : 0)
```

Bonus de casse par caractère : +50 si le motif a une majuscule à cet endroit et que la casse
correspond, +150 pour le premier caractère quand la casse au début compte, +1 au début d'une bosse
dont la casse correspond, −1 si elle ne correspond pas, et −10 pour une minuscule du motif qui saute à
une nouvelle bosse après un trou.

### 4.3 La préférence pour le début (`PreferStartMatchMatcherWrapper`)

**+10000** si la correspondance commence au caractère 0 du nom. C'est ce qui place `capture.py` avant
`my_capture.py` pour le motif `capt`.

## 5. Recherche de fichiers : `com.intellij.ide.actions.GotoFileItemProvider`

1. Si le motif contient `/` ou `\` et désigne un fichier existant (chemin absolu, ou relatif à la
   racine du projet), ce fichier sort en premier avec le poids 5000.
2. Le motif est coupé au dernier `/` : à gauche le **motif de dossier**, à droite le **motif de nom**.
   `\` est converti en `/`, et un `./` en tête est retiré.
3. Les noms de fichiers sont regroupés selon la longueur du **suffixe** du motif de nom qu'ils
   satisfont. On essaie d'abord le motif entier, puis on retire des lettres au début si rien ne
   correspond (« slashless matching » : `foobar` trouve `foo/bar.py`).
4. Dans un groupe, les noms sont triés :
   1. ceux qui **commencent exactement** par le motif (casse comprise) d'abord ;
   2. puis par score de correspondance décroissant ;
   3. à score égal, par nom sans extension (ordre alphabétique sans casse).
5. Pour plusieurs fichiers de **même nom**, l'ordre suit le comparateur de proximité (§6), puis la
   profondeur (le moins de `/` d'abord), puis le chemin complet.
6. S'il y a un motif de dossier, le chemin du dossier parent doit correspondre à
   `"*" + dossier`, où chaque `/` devient `*/*`. Le poids devient alors :
   `score(dossier) − (caractères restants après le dernier fragment) + (chemin se termine par le motif ? 5000 : 0)`.
   Le résultat est ensuite retrié par ce poids.
7. Les dossiers sont renvoyés en fin de liste, avec le poids 0.

Le poids passe tel quel jusqu'à la liste (`AbstractGotoSEContributor.processElement`). La liste trie
ensuite **tous** les résultats par poids décroissant. Le tri est stable : à poids égal, l'ordre
ci-dessus est conservé.

**Point non élucidé** : sur la capture d'écran du motif `capt`, les `capture_dialogs.py` sont avant
les `capture.md`. D'après le code, les deux ont le poids 11003, et `capture.md` devrait passer
devant (tri par nom sans extension : `capture` < `capture_dialogs`). L'écart vient peut-être de
l'ordre d'arrivée des lots dans la liste ou du dossier `.gsd`. Je ne l'ai pas tranché, et le plugin
suit le code.

## 6. La proximité (départage des résultats de même nom)

Comparateur `com.intellij.psi.util.proximity.PsiProximityComparator`. Les « weighers » s'appliquent
dans cet ordre (déclaré dans `META-INF/PyCharmCorePlugin.xml`) :

1. `OpenedInEditorWeigher` : le fichier est ouvert dans un onglet ;
2. `SameDirectoryWeigher` : même dossier que le fichier courant ;
3. `SameSourceRootWeigher` : même racine de sources ;
4. `SameModuleWeigher` : même module ;
5. `InResolveScopeWeigher` ;
6. `DirectoryTypeWeigher` : sources (3) > tests (2) > ressources (1) > autre (0) ;
7. `SdkOrLibraryWeigher` : fichier du SDK ou d'une bibliothèque.

## 7. Le machine learning

- Réglages avancés, avec leur valeur par défaut, dans
  `plugins/search-everywhere-ml/resources/META-INF/plugin.xml` :
  - `searcheverywhere.ml.sort.action` = true
  - `searcheverywhere.ml.sort.files` = true
  - `searcheverywhere.ml.sort.classes` = true
  - `searcheverywhere.ml.sort.all` = **false**
  - l'onglet *Symbols* n'est jamais trié par ML (`SearchEverywhereMlSettings.isSortingByMlEnabled`).
- `SearchEverywhereMlRankingService.shouldOrderByMlInTab` : l'onglet *All* avec un motif vide n'est
  jamais trié par ML.
- Ta configuration (`%APPDATA%\JetBrains\PyCharmCE2024.3\options\`) ne contient pas de
  `advancedSettings.xml`, donc ce sont ces valeurs par défaut qui s'appliquent. **La capture d'écran de
  l'onglet *All* montre donc le classement sans ML**, celui des §2 à §6.
- Les modèles (`files_model/model.bin`, `classes_model/model.bin`, etc.) sont des modèles CatBoost
  rangés dans `intellij.searchEverywhereMl.ranking.core.jar`. Ils ne sont **pas** au format natif
  CatBoost (pas d'en-tête `CBM1`). C'est un format binaire de JetBrains, lu par
  `com.intellij.internal.ml.catboost.NaiveCatBoostModel` (dans `app-client.jar`), un évaluateur Java
  écrit à la main. Le modèle des actions est compilé en classes Java
  (`com.intellij.searchEverywhere.model.actions.Tree0..20`).
- Licence : `license/LICENSE.txt` de l'installation est l'Apache 2.0, et `third-party-libraries.json`
  ne cite aucun composant tiers pour ces modèles. D'après les fichiers livrés, ils font donc partie de
  PyCharm Community sous Apache 2.0. Je n'ai pas vérifié dans le dépôt `intellij-community` qu'ils y
  figurent avec la même licence.
- Variables utilisées par le modèle des fichiers (`files_features/features_order.txt`) :
  `recentFilesIndex` (rang dans l'historique), `isOpened`, `statRecency`, `statUseCount` (fréquence et
  récence de sélection de ce fichier **dans Search Everywhere**), `timeSinceLastModification`,
  `wasModifiedInLastDay` et `wasModifiedInLastMonth`, `isSameFileTypeAsOpenedFile`,
  `fileTypeUsageRatio` et autres variables d'usage par type de fichier, `isTopLevel`,
  `packageDistance`, `priority` (le score du §4), des variables de correspondance par préfixe
  (`prefixGreedyScore`, `prefixMatchedWordsRelative`, …) et la longueur de la requête.
- Variables du modèle des actions : nombre et récence d'utilisation de l'action, globale et via Search
  Everywhere, plus la correspondance par préfixe.

Réutiliser le modèle est faisable techniquement : il suffirait de porter `NaiveCatBoostModel` et le
lecteur du format, puis de les vérifier avec un programme de référence, comme pour le matcher.
L'obstacle est ailleurs : le modèle attend une quarantaine de variables calculées par PyCharm, dont des
statistiques d'usage accumulées dans le temps et l'état VCS des fichiers. Avec des valeurs calculées
autrement, ou absentes au départ, sa sortie ne veut plus rien dire. Et l'onglet *All* ne s'en sert pas
par défaut. Le plugin reprend donc **les mêmes signaux** dans un score écrit à la main (voir
`03-architecture.md`).

## 8. Les autres onglets

- **Actions** (`com.intellij.ide.util.gotoByName.GotoActionModel.MatchedValue`) : rang 3 si le texte
  est égal au motif (sans `...` final), 2 s'il commence par le motif, 1 s'il le contient, plus 1 pour
  une action qui n'est pas un groupe. Le ML retrie ensuite par usage.
- **Text** : `FindInProjectUtil.findUsages` avec les options casse, mot entier et regex. Tous les
  résultats ont le poids 0 et restent dans l'ordre où ils sont trouvés. Deux résultats sur la même
  ligne sont fusionnés.
- **Classes / Symbols** : même chaîne que les fichiers (`DefaultChooseByNameItemProvider`) : score du
  §4 sur le nom court, puis le nom qualifié doit correspondre à `"*" + motif`, puis le comparateur de
  proximité. Les classes reçoivent +5 de priorité.

## 9. Fichiers à relire

Ces chemins sont relatifs à la racine du dépôt `JetBrains/intellij-community`, tag
`pycharm/243.22562.220`.

| Sujet | Fichier |
| --- | --- |
| algorithme de correspondance | `platform/util/text-matching/src/com/intellij/psi/codeStyle/MinusculeMatcherImpl.java` |
| début de mot, découpage | `platform/util/base/src/com/intellij/util/text/NameUtilCore.java` |
| bonus +10000 | `platform/util/text-matching/src/com/intellij/psi/codeStyle/PreferStartMatchMatcherWrapper.java` |
| recherche de fichiers | `platform/lang-impl/src/com/intellij/ide/actions/GotoFileItemProvider.java` |
| tri générique par nom | `platform/lang-impl/src/com/intellij/ide/util/gotoByName/DefaultChooseByNameItemProvider.java` |
| fichiers récents | `platform/lang-impl/src/com/intellij/ide/actions/searcheverywhere/RecentFilesSEContributor.java` |
| ordre de l'onglet All | `platform/lang-impl/src/com/intellij/ide/actions/searcheverywhere/MixedListFactory.java` |
| fusion et doublons | `platform/lang-impl/src/com/intellij/ide/actions/searcheverywhere/MixedResultsSearcher.java` |
| proximité | `platform/lang-impl/src/com/intellij/psi/util/proximity/*.java` |
| décision ML par onglet | `plugins/search-everywhere-ml/ranking/core/src/com/intellij/searchEverywhereMl/ranking/core/SearchEverywhereMlRankingService.kt` |
| réglages ML | `plugins/search-everywhere-ml/src/com/intellij/searchEverywhereMl/settings/SearchEverywhereMlSettings.kt` |
