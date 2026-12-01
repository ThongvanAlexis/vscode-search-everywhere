/** Locates the ripgrep binary bundled with VS Code (`vscode.env.appRoot`). Node only, so it can be unit tested. */
import * as fs from 'node:fs';
import * as path from 'node:path';

function listDir(dir: string): fs.Dirent[] {
  try {
    return fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
}

/** `rg` binaries under `dir`, at most `depth` folders down. */
function findExecutable(dir: string, exe: string, depth: number): string[] {
  const found: string[] = [];
  for (const entry of listDir(dir)) {
    const full = path.join(dir, entry.name);
    if (entry.isFile() && entry.name === exe) found.push(full);
    else if (entry.isDirectory() && depth > 0) found.push(...findExecutable(full, exe, depth - 1));
  }
  return found;
}

/**
 * Finds the `rg` that ships inside VS Code. Its place has changed between versions (1.116:
 * `@vscode/ripgrep/bin/rg.exe`; 1.148: `@vscode/ripgrep-universal/bin/win32-x64/rg.exe` in
 * `node_modules.asar.unpacked`), so known places are tried first, then the `bin` folder of any
 * `@vscode` package whose name contains "ripgrep".
 * `undefined` when there is none.
 */
export function findRipgrep(appRoot: string, platform: string = process.platform, arch: string = process.arch): string | undefined {
  const exe = platform === 'win32' ? 'rg.exe' : 'rg';
  const platformDir = `${platform}-${arch}`;
  const roots = ['node_modules', 'node_modules.asar.unpacked'].map((d) => path.join(appRoot, d));
  const known = roots.flatMap((r) => [
    path.join(r, '@vscode', 'ripgrep', 'bin', exe),
    path.join(r, '@vscode', 'ripgrep-universal', 'bin', platformDir, exe),
    path.join(r, 'vscode-ripgrep', 'bin', exe),
  ]);
  const direct = known.find((p) => fs.existsSync(p));
  if (direct) return direct;

  const found = roots.flatMap((r) =>
    listDir(path.join(r, '@vscode'))
      .filter((entry) => entry.isDirectory() && entry.name.includes('ripgrep'))
      .flatMap((entry) => findExecutable(path.join(r, '@vscode', entry.name, 'bin'), exe, 2)),
  );
  return found.find((p) => p.includes(platformDir)) ?? found[0];
}
