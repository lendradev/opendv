// Writes the build's version into the service worker.
//
// A cache that is never invalidated serves a stale engine for as long as the
// browser keeps it, and a stale engine is worse than no engine: it fails in
// ways that look like the application's own bugs. The version therefore
// changes with every build, so a new deployment is a new cache and the old
// one is dropped.
//
// The file that is stamped is the one in the export, because that is the one
// that is served. The copy in the source tree keeps a placeholder version.
//
// Run: node scripts/stamp-cache-version.mjs
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const WORKER = join(ROOT, 'out', 'sw.js');
const ENGINE = join(ROOT, 'out', 'vendor', 'engine.mjs');

async function main() {
  // The version is the hash of the engine bundle: the engine is the file
  // that changes in ways the browser cannot see, and a change elsewhere in
  // the application does not need a new cache.
  let digest;
  try {
    const bundle = await readFile(ENGINE);
    digest = createHash('sha256').update(bundle).digest('hex').slice(0, 12);
  } catch {
    // Without an engine bundle there is nothing to key the cache on, so the
    // version falls back to the build time.
    digest = createHash('sha256')
      .update(String(Date.now()))
      .digest('hex')
      .slice(0, 12);
  }

  const source = await readFile(WORKER, 'utf8');
  const stamped = source.replace(
    /const VERSION = "[^"]*";/,
    `const VERSION = "opendv-${digest}";`,
  );
  if (stamped === source) {
    console.warn('Cache version not stamped: the marker was not found.');
    return;
  }
  await writeFile(WORKER, stamped);
  console.log(`Cache version: opendv-${digest}`);
}

await main();
