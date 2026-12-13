#!/usr/bin/env node
// Third-party notice guard.
//
// The application ships software written by other people: the type faces
// under the SIL Open Font License, and the chart engine under the Apache
// License. Both licences ask that the notice travels with the software, so
// a deployment that ships the export without them is a deployment that
// breaks the terms it was given.
//
// The check runs on the BUILT ARTEFACT, because the artefact is what a
// reader is given, and because a build that stopped copying the notices
// would ship a licence-breaking export without anybody noticing.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

const exportDir = path.resolve(process.argv[2] ?? 'out');
const licenceDir = path.join(exportDir, 'licences');

/** The notices that have to be there. */
const REQUIRED = [
  'fontsource-variable-inter-LICENSE',
  'fontsource-variable-jetbrains-mono-LICENSE',
  'echarts-LICENSE',
  'echarts-NOTICE',
  'apache-arrow-LICENSE.txt',
  'lucide-react-LICENSE',
  'duckdb-duckdb-wasm-LICENSE',
];

if (!existsSync(licenceDir)) {
  console.error(
    `::error::the export has no licences directory at ${licenceDir}. The third-party notices are not shipped.`,
  );
  process.exit(1);
}

const present = new Set(readdirSync(licenceDir));
const missing = REQUIRED.filter((name) => !present.has(name));
if (missing.length > 0) {
  for (const name of missing) {
    console.error(`::error::the third-party notice ${name} is not in the export.`);
  }
  process.exit(1);
}

// A notice that is there but empty is no notice at all.
for (const name of REQUIRED) {
  const file = path.join(licenceDir, name);
  const stats = statSync(file);
  if (stats.size === 0) {
    console.error(`::error::the third-party notice ${name} is empty.`);
    process.exit(1);
  }
}

// The index has to name the files that are there, so that a reader can
// tell which licence applies to which part of the application.
const indexPath = path.join(licenceDir, 'INDEX.txt');
if (!existsSync(indexPath)) {
  console.error('::error::the third-party notices have no index.');
  process.exit(1);
}
const index = readFileSync(indexPath, 'utf8');
for (const name of REQUIRED) {
  if (!index.includes(name)) {
    console.error(`::error::the third-party notice index does not name ${name}.`);
    process.exit(1);
  }
}

console.log(
  `Third-party notice guard passed: ${REQUIRED.length} notices in ${licenceDir}.`,
);
