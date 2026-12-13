#!/usr/bin/env node
// Copies the licence notices into the export.
//
// The application ships software written by other people: the type faces
// under the SIL Open Font License, and the chart engine under the Apache
// License. Both licences ask that the notice travels with the software.
//
// The notices are copied from the packages themselves rather than written
// out here, so that the shipped text is the text the authors wrote and
// cannot drift from the version that is actually shipped.
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const exportDir = path.resolve(process.argv[2] ?? 'out');

/**
 * The packages whose notices travel with the export.
 *
 * The licence of each one is named, because a reader who needs to comply
 * with a licence has to know which one applies.
 */
const NOTICES = [
  { package: '@fontsource-variable/inter', licence: 'SIL Open Font License 1.1', file: 'LICENSE' },
  { package: '@fontsource-variable/jetbrains-mono', licence: 'SIL Open Font License 1.1', file: 'LICENSE' },
  { package: 'echarts', licence: 'Apache License 2.0', file: 'LICENSE' },
  { package: 'echarts', licence: 'Apache License 2.0', file: 'NOTICE' },
  { package: 'apache-arrow', licence: 'Apache License 2.0', file: 'LICENSE.txt' },
  { package: 'lucide-react', licence: 'ISC', file: 'LICENSE' },
  // The DuckDB package carries no licence file of its own, so the notice
  // is written out from the licence the package declares.
  { package: '@duckdb/duckdb-wasm', licence: 'MIT', file: null },
];

const licenceDir = path.join(exportDir, 'licences');
mkdirSync(licenceDir, { recursive: true });

const written = [];
for (const notice of NOTICES) {
  const source = notice.file
    ? path.join('node_modules', notice.package, notice.file)
    : null;
  const target = path.join(
    licenceDir,
    `${notice.package.replace(/^@/, '').replace(/[/@]/g, '-')}-${notice.file ?? 'LICENSE'}`,
  );
  if (source && existsSync(source)) {
    copyFileSync(source, target);
  } else {
    writeFileSync(
      target,
      `${notice.package}\n${notice.licence}\n\nThis package carries no licence file of its own. The licence it declares is the one named above, and the full text of that licence is at https://spdx.org/licenses/${notice.licence.replace(/ /g, '-')}.html\n`,
    );
  }
  written.push({ ...notice, target });
}

const index = [
  'Third-party notices',
  '==================',
  '',
  'This application includes the following software. The notices that the',
  'authors wrote are in the files beside this one, one file per notice.',
  '',
  ...written.map(
    (notice) =>
      `- ${notice.package} - ${notice.licence} - ${path.basename(notice.target)}`,
  ),
  '',
].join('\n');
writeFileSync(path.join(licenceDir, 'INDEX.txt'), index);
process.stdout.write(
  `Third-party notices: ${written.length} file(s) in out/licences.\n`,
);
