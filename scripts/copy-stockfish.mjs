import { copyFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');
const srcDir = resolve(rootDir, 'node_modules/stockfish/bin');
const destDir = resolve(rootDir, 'public/stockfish');

const files = [
  'stockfish-19-lite-single.js',
  'stockfish-19-lite-single.wasm',
];

mkdirSync(destDir, { recursive: true });

for (const file of files) {
  const src = resolve(srcDir, file);
  const dest = resolve(destDir, file);
  if (!existsSync(src)) {
    console.error(`[copy-stockfish] Missing source binary: ${src}`);
    process.exit(1);
  }
  copyFileSync(src, dest);
}

console.log(`[copy-stockfish] Copied Stockfish 19 Lite WASM to ${destDir}`);
