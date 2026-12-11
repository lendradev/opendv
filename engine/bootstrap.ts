// Creating the engine worker.
//
// The host creates the worker; the worker creates the database. This module
// hides whether the host is a browser page or a Node process, so a visual can
// be written without knowing.

import { EngineClient, type WorkerLike } from './client';
import type { DuckDBBundleSpec } from './protocol';

export interface EngineHandle {
  client: EngineClient;
  /** Stops the worker and releases the database. */
  dispose(): void;
}

/**
 * The DuckDB bundles, with URLs the worker can load.
 *
 * In the browser the wasm and the worker script must be served from the same
 * origin. The paths below are the ones the static export serves; the host
 * may override them when the assets live elsewhere.
 */
export function browserBundles(base = '/'): DuckDBBundleSpec {
  return {
    mvp: {
      mainModule: `${base}duckdb/duckdb-mvp.wasm`,
      mainWorker: `${base}duckdb/duckdb-browser-mvp.worker.js`,
    },
    eh: {
      mainModule: `${base}duckdb/duckdb-eh.wasm`,
      mainWorker: `${base}duckdb/duckdb-browser-eh.worker.js`,
    },
  };
}

/**
 * The DuckDB bundles for Node, pointing at the installed package. The paths
 * are file paths, and the Node bundle reads the wasm from disk, so nothing is
 * fetched from the network.
 */
export function nodeBundles(packageRoot: string): DuckDBBundleSpec {
  const dist = `${packageRoot}/dist`;
  return {
    mvp: {
      mainModule: `${dist}/duckdb-mvp.wasm`,
      mainWorker: `${dist}/duckdb-node-mvp.worker.cjs`,
    },
    eh: {
      mainModule: `${dist}/duckdb-eh.wasm`,
      mainWorker: `${dist}/duckdb-node-eh.worker.cjs`,
    },
  };
}

/**
 * Creates an engine client in a browser page.
 *
 * The worker is a module worker, so the engine code is loaded as ES modules
 * and the DuckDB bundle is loaded from the same origin.
 */
export function createBrowserEngine(options?: {
  base?: string;
  workerUrl?: URL;
}): EngineHandle {
  const workerUrl =
    options?.workerUrl ?? new URL('./worker-browser.ts', import.meta.url);
  const worker = new Worker(workerUrl, { type: 'module' }) as unknown as WorkerLike;

  const client = new EngineClient({
    worker,
    tableFromIPC: (buffer) => {
      throw new Error(
        'The browser client must be given an Arrow reader: pass tableFromIPC from the Arrow module.',
      );
    },
  });

  return {
    client,
    dispose: () => client.shutdown(),
  };
}
