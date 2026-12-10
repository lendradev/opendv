#!/usr/bin/env node
// Licence guard: no Microsoft font may ship in the built artefact.
//
// Segoe UI, Consolas and Bahnschrift are Microsoft fonts with their own
// terms. Segoe UI Variable is explicitly not available for licensing or use
// outside Microsoft products. None of them may be redistributed.
//
// The check runs on the BUILT ARTEFACT, not on the source: a dependency
// update can reintroduce a default that the source never mentions. It scans
// the compiled CSS and the whole export, including the JavaScript bundles,
// because a font default can be inlined into a JS chunk.
//
// The scan is case-insensitive, so a lowercased 'segoe' is caught too.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

const FORBIDDEN = ['segoe', 'consolas', 'bahnschrift'];
const exportDir = path.resolve(process.argv[2] ?? 'out');

let found = false;
let scannedFiles = 0;

function scanFile(filePath) {
  const buffer = readFileSync(filePath);
  // Fonts are only ever referenced as text, so a text scan is enough. A
  // binary file is skipped rather than decoded.
  if (buffer.includes(0)) return;
  const text = buffer.toString('latin1').toLowerCase();
  for (const name of FORBIDDEN) {
    const index = text.indexOf(name);
    if (index === -1) continue;
    found = true;
    const start = Math.max(0, index - 60);
    const end = Math.min(text.length, index + name.length + 60);
    console.error(
      `::error::${path.relative(process.cwd(), filePath)} contains "${name}"`,
    );
    console.error(`  ...${text.slice(start, end).replace(/\s+/g, ' ')}...`);
  }
}

function walk(dir) {
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    const stats = statSync(full);
    if (stats.isDirectory()) {
      walk(full);
      continue;
    }
    scannedFiles += 1;
    scanFile(full);
  }
}

try {
  walk(exportDir);
} catch (error) {
  console.error(
    `::error::cannot read the static export at ${exportDir}: ${error.message}`,
  );
  process.exit(1);
}

if (found) {
  console.error(
    '::error::Licence guard failed: a Microsoft font name is in the built artefact.',
  );
  process.exit(1);
}

console.log(
  `Licence guard passed: ${scannedFiles} files scanned in ${exportDir}, no Segoe, Consolas or Bahnschrift.`,
);
