// Copies the engine's WebAssembly assets into the exported site.
//
// The engine has to be served from the same origin as the application: the
// service worker can only cache what the page itself could fetch, and
// nothing may be fetched from a third-party host.
//
// The bundles are large - tens of megabytes - so they are copied into the
// export rather than bundled into a JavaScript chunk. A chunk would be
// parsed and executed before the engine was ever needed.
//
// The JavaScript the engine imports is bundled separately, by
// scripts/bundle-engine.mjs.
//
// Run: node scripts/copy-engine-assets.mjs
import { cp, mkdir, rm, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = join(ROOT, 'node_modules', '@duckdb', 'duckdb-wasm', 'dist');
const TARGET = join(ROOT, 'out', 'duckdb');

/**
 * The files worth shipping.
 *
 * The "coi" bundle needs cross-origin isolation headers, which a plain
 * static host does not set, so it is left out. The "mvp" bundle is the one
 * that works everywhere, and the "eh" bundle is the faster one for hosts
 * that do set the headers.
 */
const WANTED = [
  'duckdb-mvp.wasm',
  'duckdb-eh.wasm',
  'duckdb-browser-mvp.worker.js',
  'duckdb-browser-eh.worker.js',
];

async function main() {
  await rm(TARGET, { recursive: true, force: true });
  await mkdir(TARGET, { recursive: true });

  let copied = 0;
  let bytes = 0;
  for (const name of WANTED) {
    const from = join(SOURCE, name);
    try {
      await stat(from);
    } catch {
      console.warn(`Skipping ${name}: not present in the installed package.`);
      continue;
    }
    await cp(from, join(TARGET, name));
    const info = await stat(join(TARGET, name));
    bytes += info.size;
    copied += 1;
  }

  console.log(
    `Engine assets: ${copied} file(s), ${(bytes / 1024 / 1024).toFixed(1)} MiB in out/duckdb.`,
  );
}

await main();
