# Programme de référence PyCharm (« oracle »)

`MatcherOracle.java` appelle **le vrai** `NameUtil.buildMatcher(...)` de PyCharm sur environ 21 000
couples (motif, nom, options) et écrit les réponses dans `matcher-oracle.jsonl`, une ligne JSON par cas.
Le test `test/unit/minusculeMatcher.oracle.test.ts` vérifie que le portage TypeScript donne
exactement les mêmes fragments et le même score.

Il ne faut le relancer que pour ajouter des cas ou passer à une autre version de PyCharm.

## Prérequis

- Un JDK, avec `JAVA_HOME` qui pointe dessus.
- Des **copies** des jars de PyCharm Community 2024.3.1.1 (ne jamais travailler dans le dossier
  d'installation), réunies dans un dossier : `util-8.jar`, `util.jar`, `util_rt.jar`,
  `app-client.jar`, `app.jar`, `lib.jar`, `annotations.jar`, `trove.jar`.

## Lancer (PowerShell)

```powershell
$in  = "<dossier des copies des jars>"
$cp  = (("util-8","util","util_rt","app-client","app","lib","annotations","trove") | ForEach-Object { "$in\$_.jar" }) -join ";"
$out = "$env:TEMP\pycharm-oracle"
New-Item -ItemType Directory -Force "$out\classes" | Out-Null
& "$env:JAVA_HOME\bin\javac" -nowarn -cp $cp -d "$out\classes" tools\pycharm-oracle\MatcherOracle.java
& "$env:JAVA_HOME\bin\java" -cp "$out\classes;$cp" MatcherOracle test\unit\fixtures\matcher-oracle.jsonl
```

La graine aléatoire est fixe (`20261201`) : deux exécutions sur la même version de PyCharm donnent le
même fichier.
