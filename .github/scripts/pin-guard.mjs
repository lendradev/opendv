#!/usr/bin/env node
// Pin guard: every dependency must resolve to an exact, stable version.
//
// Two failure modes this catches:
//   1. a version RANGE in package.json (^, ~, latest, *, >, <). The caret
//      range on @duckdb/duckdb-wasm would resolve to a 1.33.1-devNN.0
//      prerelease, because npm's 'latest' dist-tag for that package points
//      at a development build;
//   2. a PRERELEASE version resolved anywhere in the lockfile.
//
// The guard parses the files rather than grepping them, so a legitimate
// range in the 'engines' field is not a false positive.
import { readFileSync } from 'node:fs';
import path from 'node:path';

const projectRoot = process.cwd();
const pkg = JSON.parse(
  readFileSync(path.join(projectRoot, 'package.json'), 'utf8'),
);
const lock = JSON.parse(
  readFileSync(path.join(projectRoot, 'package-lock.json'), 'utf8'),
);

const failures = [];

const DEPENDENCY_FIELDS = [
  'dependencies',
  'devDependencies',
  'peerDependencies',
  'optionalDependencies',
];

for (const field of DEPENDENCY_FIELDS) {
  for (const [name, range] of Object.entries(pkg[field] ?? {})) {
    const isFloating =
      /[\^~*><]/.test(range) ||
      range === 'latest' ||
      range.includes(' - ') ||
      range === '';
    if (isFloating) {
      failures.push(
        `package.json ${field}.${name} = "${range}" is a range. Pin it to an exact version.`,
      );
    }
  }
}

// A prerelease version carries a hyphen after the patch number.
const PRERELEASE = /^\d+\.\d+\.\d+-/;
for (const [location, entry] of Object.entries(lock.packages ?? {})) {
  const version = entry?.version;
  if (typeof version === 'string' && PRERELEASE.test(version)) {
    failures.push(
      `package-lock.json ${location || '(root)'} resolves to prerelease ${version}`,
    );
  }
}

if (failures.length > 0) {
  console.error('::error::Pin guard failed:');
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}

const count = Object.keys(lock.packages ?? {}).length - 1;
console.log(
  `Pin guard passed: ${count} resolved packages, all exact and all stable releases.`,
);
