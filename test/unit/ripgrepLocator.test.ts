import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { findRipgrep } from '../../src/vscode/ripgrepLocator';

const made: string[] = [];

/** A fake VS Code `resources/app` folder holding the given files. */
function appRoot(files: string[]): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'se-rg-'));
  made.push(root);
  for (const file of files) {
    const full = path.join(root, ...file.split('/'));
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, '');
  }
  return root;
}

afterEach(() => {
  for (const dir of made.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe('findRipgrep', () => {
  it('finds the VS Code 1.116 layout', () => {
    const root = appRoot(['node_modules/@vscode/ripgrep/bin/rg.exe']);
    expect(findRipgrep(root, 'win32', 'x64')).toBe(path.join(root, 'node_modules', '@vscode', 'ripgrep', 'bin', 'rg.exe'));
  });

  it('finds the VS Code 1.148 layout, picking this platform', () => {
    const root = appRoot([
      'node_modules.asar.unpacked/@vscode/ripgrep-universal/bin/linux-x64/rg',
      'node_modules.asar.unpacked/@vscode/ripgrep-universal/bin/win32-x64/rg.exe',
    ]);
    expect(findRipgrep(root, 'win32', 'x64')).toBe(
      path.join(root, 'node_modules.asar.unpacked', '@vscode', 'ripgrep-universal', 'bin', 'win32-x64', 'rg.exe'),
    );
  });

  it('falls back to any @vscode ripgrep package when the layout changes again', () => {
    const root = appRoot(['node_modules.asar.unpacked/@vscode/ripgrep-next/bin/x/win32-x64/rg.exe']);
    expect(findRipgrep(root, 'win32', 'x64')).toContain(path.join('ripgrep-next', 'bin'));
  });

  it('does not pick up Copilot’s private copy, and says when there is none', () => {
    const root = appRoot(['node_modules.asar.unpacked/@microsoft/copilot-sdk-win32-x64/ripgrep/bin/win32-x64/rg.exe']);
    expect(findRipgrep(root, 'win32', 'x64')).toBeUndefined();
  });
});
