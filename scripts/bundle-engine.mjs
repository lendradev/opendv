// Bundles the engine's JavaScript dependencies into one file.
//
// The engine worker is a static module worker, so the files it imports have
// to be served as paths a browser can name. The DuckDB browser bundle
// imports Arrow and tslib by package name, and Arrow imports flatbuffers
// the same way, and a browser cannot resolve a package name.
//
// Serving the dependency tree as it is - a hundred and thirty modules with
// circular imports between them - does not work either: a browser resolves
// every module in the graph before it runs any of it, and the graph has
// cycles. So the tree is bundled into one module here.
//
// The bundler is the copy of webpack that ships inside Next.js, so the
// project gains no dependency for this.
//
// Run: node scripts/bundle-engine.mjs
import { createRequire } from 'node:module';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const TARGET = join(ROOT, 'out', 'vendor');
const OUTPUT = 'engine.mjs';

/**
 * The entry point of the bundle.
 *
 * It is written to a temporary directory rather than kept in the repository,
 * because it exists only to give the bundler something to start from: the
 * DuckDB browser bundle and the three names the worker imports.
 */
const ENTRY = `
export {
  AsyncDuckDB,
  ConsoleLogger,
  selectBundle,
} from '@duckdb/duckdb-wasm';
`;

async function main() {
  const { webpack } = require('next/dist/compiled/webpack/webpack.js');

  const work = join(ROOT, '.bundle-engine');
  await rm(work, { recursive: true, force: true });
  await mkdir(work, { recursive: true });
  const entry = join(work, 'entry.mjs');
  await writeFile(entry, ENTRY.trim());

  await mkdir(TARGET, { recursive: true });

  await new Promise((resolve, reject) => {
    webpack(
      {
        mode: 'production',
        target: 'web',
        entry,
        output: {
          path: TARGET,
          filename: OUTPUT,
          library: { type: 'module' },
          module: true,
        },
        experiments: { outputModule: true },
        // Next.js does not ship the minifier this build of webpack expects,
        // so the bundle is left unminified. The engine is fetched once and
        // then cached.
        optimization: {
          minimize: false,
          // Arrow marks itself as free of side effects, which is true of its
          // module graph but not of the classes it registers: the reader
          // that turns an IPC stream back into a table is reached through a
          // lookup the tree shaker cannot see, and dropping it breaks every
          // query. The package is therefore treated as having side effects,
          // and only that package.
          sideEffects: true,
        },
        module: {
          rules: [
            {
              test: /[\\/]node_modules[\\/]apache-arrow[\\/]/,
              sideEffects: true,
            },
          ],
        },
        resolve: {
          // The browser build of Arrow is the one without the Node streams,
          // and it is only chosen when the browser condition is first.
          conditionNames: ['browser', 'import', 'module', 'default'],
          extensionAlias: { '.js': ['.mjs', '.js'] },
        },
      },
      (error, stats) => {
        if (error) {
          reject(error);
          return;
        }
        const info = stats.toJson({ errors: true, warnings: true });
        if (stats.hasErrors()) {
          reject(
            new Error(
              info.errors
                .slice(0, 3)
                .map((entry) => entry.message)
                .join('\n'),
            ),
          );
          return;
        }
        for (const warning of info.warnings.slice(0, 3)) {
          console.warn(`Warning: ${warning.message}`);
        }
        resolve();
      },
    );
  });

  await rm(work, { recursive: true, force: true });
  console.log(`Engine bundle: out/vendor/${OUTPUT}`);
}

await main();
