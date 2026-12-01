// Bundles src/extension.ts into dist/extension.js (one CommonJS file, `vscode` left external).
//   node esbuild.mjs               development build with source map
//   node esbuild.mjs --production  minified build used for the .vsix
//   node esbuild.mjs --watch       rebuild on every change
import * as esbuild from 'esbuild';

const production = process.argv.includes('--production');
const watch = process.argv.includes('--watch');

const options = {
  entryPoints: ['src/extension.ts'],
  bundle: true,
  outfile: 'dist/extension.js',
  platform: 'node',
  format: 'cjs',
  target: 'node20',
  external: ['vscode'],
  sourcemap: !production,
  minify: production,
  logLevel: 'info',
};

if (watch) {
  const context = await esbuild.context(options);
  await context.watch();
} else {
  await esbuild.build(options);
}
