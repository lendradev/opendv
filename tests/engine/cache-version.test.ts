// The version of the cached files.
//
// A cache that is never invalidated serves a stale engine for as long as the
// browser keeps it, and a stale engine is worse than no engine: it fails in
// ways that look like the application's own bugs. The version therefore
// changes with every build.
//
// The test runs the stamping script against a throwaway export, because
// the script is what decides the version and the version is what decides
// whether a reader gets the new application or the old one.
import '../../tests/loader.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);
const SCRIPT = path.resolve('scripts/stamp-cache-version.mjs');

/**
 * A throwaway export to stamp.
 *
 * The script reads the export it is given, so the test builds one that
 * holds an engine bundle, two chunks and a shell, and stamps it.
 */
async function makeExport() {
  const root = await mkdtemp(path.join(tmpdir(), 'opendv-stamp-'));
  await mkdir(path.join(root, 'out', 'vendor'), { recursive: true });
  await mkdir(path.join(root, 'out', '_next', 'static', 'chunks'), { recursive: true });
  await mkdir(path.join(root, 'scripts'), { recursive: true });
  await writeFile(path.join(root, 'out', 'vendor', 'engine.mjs'), 'engine-v1');
  await writeFile(path.join(root, 'out', '_next', 'static', 'chunks', 'a.js'), 'chunk-a');
  await writeFile(path.join(root, 'out', 'index.html'), '<html>shell1</html>');
  await writeFile(path.join(root, 'out', 'sw.js'), 'const VERSION = "opendv-v1";\n');
  await writeFile(
    path.join(root, 'scripts', 'stamp-cache-version.mjs'),
    await readFile(SCRIPT, 'utf8'),
  );
  return root;
}

/** Stamps an export and answers the version it wrote. */
async function stamp(root: string): Promise<string> {
  const { stdout } = await run('node', ['scripts/stamp-cache-version.mjs'], {
    cwd: root,
  });
  const worker = await readFile(path.join(root, 'out', 'sw.js'), 'utf8');
  return worker.match(/opendv-[a-f0-9]+/)?.[0] ?? stdout.trim();
}

test('the version changes when the engine changes', async () => {
  const root = await makeExport();
  try {
    const before = await stamp(root);
    await writeFile(path.join(root, 'out', 'vendor', 'engine.mjs'), 'engine-v2');
    const after = await stamp(root);
    assert.notEqual(after, before, 'a new engine must mean a new cache');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('the version changes when the application changes', async () => {
  const root = await makeExport();
  try {
    const before = await stamp(root);
    // The contents of a chunk change, not its name. A version keyed on the
    // name would serve the old application.
    await writeFile(
      path.join(root, 'out', '_next', 'static', 'chunks', 'a.js'),
      'chunk-a-changed',
    );
    const after = await stamp(root);
    assert.notEqual(after, before, 'a changed application must mean a new cache');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('the version changes when the shell changes', async () => {
  const root = await makeExport();
  try {
    const before = await stamp(root);
    await writeFile(path.join(root, 'out', 'index.html'), '<html>shell2</html>');
    const after = await stamp(root);
    assert.notEqual(after, before, 'a changed shell must mean a new cache');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('the same build gets the same version', async () => {
  const root = await makeExport();
  try {
    const first = await stamp(root);
    const second = await stamp(root);
    assert.equal(second, first, 'the version has to be reproducible');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('a build without an engine fails rather than guessing a version', async () => {
  const root = await makeExport();
  try {
    await rm(path.join(root, 'out', 'vendor', 'engine.mjs'));
    await assert.rejects(
      () => stamp(root),
      'an export without an engine cannot be versioned',
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
