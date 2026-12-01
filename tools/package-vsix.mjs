/**
 * Builds search-everywhere.vsix like `vsce package --no-dependencies`, but reproducibly: every
 * entry of the archive is dated at the last commit (SOURCE_DATE_EPOCH, read by vsce) and the
 * entries are sorted by path, so the same commit always gives the same package, byte for byte.
 */
import { execFileSync } from 'node:child_process';
import { createVSIX } from '@vscode/vsce';

if (!process.env.SOURCE_DATE_EPOCH) {
  const epoch = execFileSync('git', ['log', '-1', '--format=%ct'], { encoding: 'utf8' }).trim();
  if (!/^\d+$/.test(epoch)) {
    throw new Error(`cannot read the last commit's date: ${JSON.stringify(epoch)}`);
  }
  process.env.SOURCE_DATE_EPOCH = epoch;
}

await createVSIX({ dependencies: false, packagePath: 'search-everywhere.vsix' });
