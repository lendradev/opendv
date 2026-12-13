// Writes the build's version into the service worker.
//
// A cache that is never invalidated serves a stale engine for as long as the
// browser keeps it, and a stale engine is worse than no engine: it fails in
// ways that look like the application's own bugs. The version therefore
// changes with every build, so a new deployment is a new cache and the old
// one is dropped.
//
// The version covers the engine bundle and the application itself. The
// engine is the file that changes in ways the browser cannot see, and the
// application chunks are named after their own contents, so a build that
// changes nothing of them does not need a new cache - but a build that
// changes either of them does, and the old cache has to go, or the files
// of the previous build stay in the cache for as long as the browser keeps
// them.
//
// The file that is stamped is the one in the export, because that is the one
// that is served. The copy in the source tree keeps a placeholder version.
//
// Run: node scripts/stamp-cache-version.mjs
import { readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const WORKER = join(ROOT, 'out', 'sw.js');
const ENGINE = join(ROOT, 'out', 'vendor', 'engine.mjs');
const STATIC = join(ROOT, 'out', '_next', 'static');
const SHELL = [
  join(ROOT, 'out', 'index.html'),
  join(ROOT, 'out', 'manifest.webmanifest'),
];

async function main() {
  const hash = createHash('sha256');

  // The engine bundle first: it is the largest thing that changes in ways
  // the browser cannot see.
  try {
    hash.update(await readFile(ENGINE));
  } catch {
    // Without an engine bundle the version says nothing about the build,
    // and a version that says nothing is a version that cannot be trusted
    // to change. The build fails on this instead, because an export
    // without an engine cannot read a file at all.
    process.stderr.write('The engine bundle is not there, so the cache cannot be versioned.\n');
    process.exit(1);
  }

  // The application chunks. The contents are hashed rather than the names:
  // the names are the hash of the contents in this build system, but that
  // is a property of the build system and not of this project, and a cache
  // that is keyed on a name that does not change serves the old code.
  for (const file of await listFiles(STATIC)) {
    hash.update(file);
    hash.update(await readFile(file));
  }

  // The shell itself.
  for (const file of SHELL) {
    try {
      hash.update(await readFile(file));
    } catch {
      // A shell file that is not there is not part of the version.
    }
  }

  const digest = hash.digest('hex').slice(0, 12);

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

/** Every file under a directory, by its full path. */
async function listFiles(directory) {
  const names = [];
  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch {
    return names;
  }
  for (const entry of entries) {
    const full = join(directory, entry.name);
    if (entry.isDirectory()) {
      names.push(...(await listFiles(full)));
      continue;
    }
    const stats = await stat(full);
    if (stats.isFile()) names.push(full);
  }
  return names.sort();
}

await main();
