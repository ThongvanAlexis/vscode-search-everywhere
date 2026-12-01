import com.intellij.openapi.util.TextRange;
import com.intellij.psi.codeStyle.MinusculeMatcher;
import com.intellij.psi.codeStyle.NameUtil;
import com.intellij.util.containers.FList;

import java.io.IOException;
import java.io.PrintWriter;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Random;
import java.util.Set;

/**
 * Records what PyCharm's own matcher answers for many (pattern, name, options) cases, so that the
 * TypeScript port can be checked against it. See README.md in this folder for how to run it.
 *
 * Output: one JSON object per line:
 * {"p":pattern,"n":name,"cs":"NONE","sep":"","start":true,"f":[[0,4]] or null,"d":degree}
 */
public final class MatcherOracle {
  private static final String[] NAMES = {
      "capture_dialogs.py", "capture.md", "caption", "my_capture.py", "CaptureDialogsPane.java",
      "test_capture_dialogs.py", "__init__.py", "README.md", "readme.txt", "setup.py", "conftest.py",
      "HTTPServer.py", "http_server.py", "XMLHttpRequest", "getXMLHttpRequest", "parse_json_v2.py",
      "v2_parser.py", "foo-bar-baz.ts", "foo.bar.baz", "FooBarBaz", "fooBarBaz", "FOO_BAR_BAZ",
      "SearchEverywhereUI.java", "MinusculeMatcherImpl.java", "minuscule_matcher.ts", "a", "ab", "abc",
      "index.html", "index.d.ts", "Index.tsx", "UIManager", "IOError", "ioutil.go", "main.rs",
      "Makefile", "Dockerfile", ".gitignore", ".env.local", "package-lock.json", "tsconfig.json",
      "vitest.config.ts", "test_utils_1.py", "test_utils_12.py", "test_utils_2.py", "file 1.txt",
      "my file name.txt", "Ünïcode_fichier.py", "café_crème.py", "файл_данных.py", "über_Klasse.py",
      "lnFoo", "doSomethingWithLn", "x2y3z4", "Point3D", "point3d_utils.py", "MAX_VALUE",
      "get_user_by_id", "getUserById", "GetUserByID", "user_id", "userId", "UserIDs",
      "build", "build.gradle.kts", "CMakeLists.txt", "requirements-dev.txt", "pyproject.toml",
      "TextSearchContributor.kt", "text_search.py", "ts", "tst", "test", "Test", "TEST",
  };

  private static final String[] GLOBAL_PATTERNS = {
      "capt", "*capt", "CD", "cap dia", "c_d", "test", "init", "py", "Ser", "HTTPS", "hs", "1", "12",
      "tu1", "tu12", "*12", "foo", "FB", "fbb", "f.b", "foo.ts", ".py", "*.py", "md", "x", "X", "*x",
      "get user", "gubi", "GUBI", "getU", "uid", "UId", "ui", "UI", "mmi", "MMI", "mi", "Matcher",
      "matcher", "*matcher", "Re", "re", "*re", "rd", "idx", "in", "*in", "In", "conf", "cfg", "ts",
      "*ts", "Ts", "t s", "t*s", "file 1", "file ", "my file", "caf", "cafe", "ünï", "über", "lnf",
      "ln", "dswl", "x2", "x23", "p3d", "P3D", "point3", "max", "MAX_V", "mv", "M_V", "b", "bu", "bld",
      "cmake", "CML", "req", "rdt", "r-d", "pp", "pyp", "tsc", "TSC", "ts.", "*", " ", "**", "a b",
      "ab ", "Ab ", "A ", "foo* ", "*foo* ", "ti", "TI", "ind", "Ind", "ind.d", "iDT", "gitig", ".git",
  };

  private static final String[] CASES = {"NONE", "FIRST_LETTER", "ALL"};

  public static void main(String[] args) throws IOException {
    Path out = Path.of(args.length > 0 ? args[0] : "matcher-oracle.jsonl");
    Random random = new Random(20261201L);
    int count = 0;
    try (PrintWriter writer = new PrintWriter(Files.newBufferedWriter(out, StandardCharsets.UTF_8))) {
      for (String name : NAMES) {
        Set<String> patterns = new LinkedHashSet<>(List.of(GLOBAL_PATTERNS));
        patterns.addAll(derivedPatterns(name, random));
        for (String pattern : patterns) {
          // Every case with the file-search setup (NONE, no separators, both start modes)...
          count += record(writer, pattern, name, "NONE", "", false);
          count += record(writer, pattern, name, "NONE", "", true);
          // ...and a random sample of the other option combinations.
          if (random.nextInt(4) == 0) {
            String cs = CASES[random.nextInt(CASES.length)];
            String sep = random.nextBoolean() ? "" : "/.";
            count += record(writer, pattern, name, cs, sep, random.nextBoolean());
          }
        }
      }
    }
    System.out.println("wrote " + count + " cases to " + out);
  }

  /** Prefixes, hump initials and random subsequences of the name, with and without a leading '*'. */
  private static List<String> derivedPatterns(String name, Random random) {
    List<String> result = new ArrayList<>();
    for (int len = 1; len <= Math.min(5, name.length()); len++) {
      result.add(name.substring(0, len));
    }
    StringBuilder humps = new StringBuilder();
    for (int i = 0; i < name.length(); i++) {
      char c = name.charAt(i);
      boolean start = i == 0 || Character.isUpperCase(c) || !Character.isLetterOrDigit(name.charAt(i - 1));
      if (start && Character.isLetterOrDigit(c)) humps.append(c);
    }
    if (humps.length() > 0) {
      result.add(humps.toString());
      result.add(humps.toString().toLowerCase());
      result.add(humps.toString().toUpperCase());
    }
    for (int k = 0; k < 6; k++) {
      StringBuilder sub = new StringBuilder();
      for (int i = 0; i < name.length(); i++) {
        if (random.nextInt(3) == 0) sub.append(name.charAt(i));
      }
      if (sub.length() > 0) {
        result.add(sub.toString());
        result.add("*" + sub);
      }
    }
    int cut = random.nextInt(name.length());
    result.add("*" + name.substring(cut));
    result.add(name);
    result.add(name.toUpperCase());
    return result;
  }

  private static int record(PrintWriter writer, String pattern, String name, String cs, String sep, boolean preferStart) {
    NameUtil.MatcherBuilder builder = NameUtil.buildMatcher(pattern)
        .withCaseSensitivity(NameUtil.MatchingCaseSensitivity.valueOf(cs))
        .withSeparators(sep);
    if (preferStart) builder = builder.preferringStartMatches();
    MinusculeMatcher matcher = builder.build();
    FList<TextRange> fragments = matcher.matchingFragments(name);
    int degree = matcher.matchingDegree(name, false, fragments);

    StringBuilder json = new StringBuilder();
    json.append("{\"p\":").append(quote(pattern))
        .append(",\"n\":").append(quote(name))
        .append(",\"cs\":\"").append(cs).append('"')
        .append(",\"sep\":").append(quote(sep))
        .append(",\"start\":").append(preferStart)
        .append(",\"f\":");
    if (fragments == null) {
      json.append("null");
    } else {
      json.append('[');
      boolean first = true;
      for (TextRange range : fragments) {
        if (!first) json.append(',');
        json.append('[').append(range.getStartOffset()).append(',').append(range.getEndOffset()).append(']');
        first = false;
      }
      json.append(']');
    }
    json.append(",\"d\":").append(degree).append('}');
    writer.println(json);
    return 1;
  }

  private static String quote(String s) {
    StringBuilder sb = new StringBuilder("\"");
    for (int i = 0; i < s.length(); i++) {
      char c = s.charAt(i);
      if (c == '"' || c == '\\') {
        sb.append('\\').append(c);
      } else if (c < 0x20 || c > 0x7e) {
        sb.append(String.format("\\u%04x", (int) c));
      } else {
        sb.append(c);
      }
    }
    return sb.append('"').toString();
  }
}
