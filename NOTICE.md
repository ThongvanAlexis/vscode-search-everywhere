# Notice

Parts of this extension are ports of code from the IntelliJ Platform
(https://github.com/JetBrains/intellij-community), Copyright JetBrains s.r.o. and contributors,
licensed under the Apache License, Version 2.0 (https://www.apache.org/licenses/LICENSE-2.0).

Ported files, each marked at the top:

- `src/matching/minusculeMatcher.ts`: `com.intellij.psi.codeStyle.MinusculeMatcherImpl`,
  `PreferStartMatchMatcherWrapper`, `NameUtil.MatcherBuilder`
- `src/matching/nameUtil.ts`: `com.intellij.util.text.NameUtilCore`
- `src/matching/fileMatcher.ts`: `com.intellij.ide.actions.GotoFileItemProvider`, `DirectoryPathMatcher`

The ports were written from PyCharm Community 2024.3.1.1 (build PC-243.22562.220) and translated to
TypeScript. They are modified: classes were merged, unused options were dropped.
