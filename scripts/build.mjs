// Builds the extension into dist/. Usage: node scripts/build.mjs [--watch]
import * as esbuild from 'esbuild';
import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeIcons } from './icons.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const watch = process.argv.includes('--watch');

rmSync(dist, { recursive: true, force: true });
mkdirSync(join(dist, 'lib'), { recursive: true });

const common = {
  bundle: true,
  target: 'chrome120',
  minify: !watch,
  sourcemap: watch ? 'inline' : false,
  loader: { '.ttf': 'base64' },
  define: { 'process.env.NODE_ENV': '"production"' },
  logLevel: 'info',
  legalComments: 'none',
};

const builds = [
  { entryPoints: [join(root, 'src/content/index.ts')], outfile: join(dist, 'content.js'), format: 'iife' },
  { entryPoints: [join(root, 'src/background.ts')], outfile: join(dist, 'background.js'), format: 'iife' },
  { entryPoints: [join(root, 'src/popup/popup.ts')], outfile: join(dist, 'popup.js'), format: 'iife' },
  { entryPoints: [join(root, 'src/engine.ts')], outfile: join(dist, 'engine.js'), format: 'esm' },
  { entryPoints: [join(root, 'src/rebuild/rebuild.ts')], outfile: join(dist, 'rebuild.js'), format: 'esm' },
];

// Static files
cpSync(join(root, 'src/manifest.json'), join(dist, 'manifest.json'));
cpSync(join(root, 'src/popup/popup.html'), join(dist, 'popup.html'));
cpSync(join(root, 'src/rebuild/rebuild.html'), join(dist, 'rebuild.html'));
cpSync(join(root, 'src/ui.css'), join(dist, 'ui.css'));

// Offline libraries for artifact viewers (copied into exports only when needed)
const libs = {
  'react.production.min.js': 'node_modules/react/umd/react.production.min.js',
  'react-dom.production.min.js': 'node_modules/react-dom/umd/react-dom.production.min.js',
  'tailwind.js': 'node_modules/@tailwindcss/browser/dist/index.global.js',
  'mermaid.min.js': 'node_modules/mermaid/dist/mermaid.min.js',
};
for (const [name, src] of Object.entries(libs)) cpSync(join(root, src), join(dist, 'lib', name));

makeIcons(join(dist, 'icons'));

if (watch) {
  for (const b of builds) (await esbuild.context({ ...common, ...b })).watch();
  console.log('Watching for changes…');
} else {
  await Promise.all(builds.map((b) => esbuild.build({ ...common, ...b })));
}
