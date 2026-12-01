/**
 * Starts a separate VS Code (temporary profile, other extensions disabled) on the fixture workspace
 * and runs suite.ts inside it. Uses the VS Code installed on this machine when it can find it,
 * otherwise @vscode/test-electron downloads one into .vscode-test/.
 *
 *   npm run test:integration
 *   VSCODE_EXECUTABLE=<path to Code.exe> npm run test:integration
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { runTests } from '@vscode/test-electron';

function installedVSCode(): string | undefined {
  if (process.env['VSCODE_EXECUTABLE']) return process.env['VSCODE_EXECUTABLE'];
  const candidates =
    process.platform === 'win32'
      ? [path.join(process.env['LOCALAPPDATA'] ?? '', 'Programs', 'Microsoft VS Code', 'Code.exe')]
      : process.platform === 'darwin'
        ? ['/Applications/Visual Studio Code.app/Contents/MacOS/Electron']
        : ['/usr/share/code/code'];
  return candidates.find((p) => fs.existsSync(p));
}

async function main(): Promise<void> {
  const root = path.resolve(__dirname, '..');
  const profile = path.join(root, '.vscode-test');
  const executable = installedVSCode();
  const code = await runTests({
    ...(executable ? { vscodeExecutablePath: executable } : {}),
    extensionDevelopmentPath: root,
    extensionTestsPath: path.join(root, 'dist-test', 'suite.js'),
    launchArgs: [
      path.join(root, 'test', 'integration', 'fixture-workspace.code-workspace'),
      '--disable-extensions',
      `--user-data-dir=${path.join(profile, 'user-data')}`,
      `--extensions-dir=${path.join(profile, 'extensions')}`,
      '--skip-welcome',
      '--skip-release-notes',
      '--disable-workspace-trust',
      '--new-window',
    ],
  });
  process.exit(code);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
