// The Node entry point of the engine worker.
//
// Node runs the same worker body as the browser, over worker_threads. The
// DuckDB-WASM Node bundle is synchronous, so it is wrapped in the async
// interface the session expects.

import { createRequire } from 'node:module';
import { parentPort, workerData } from 'node:worker_threads';

import { runWorker, setTableToIPC } from './worker';
import type { EngineConnection, EngineDatabase, EnginePreparedStatement } from './session';
import type { WorkerRequest, WorkerResponse } from './protocol';

const require = createRequire(import.meta.url);

interface SyncStatement {
  query(...params: unknown[]): unknown;
  close(): void;
}

interface SyncConnection {
  query(text: string): unknown;
  prepare(text: string): SyncStatement;
  insertArrowFromIPCStream(
    buffer: Uint8Array,
    options: { name: string; create: boolean },
  ): void;
  close(): void;
}

interface SyncBindings {
  instantiate(): Promise<void>;
  connect(): Promise<SyncConnection>;
}

interface NodeDuckDBModule {
  createDuckDB(
    bundles: unknown,
    logger: unknown,
    runtime: unknown,
  ): Promise<SyncBindings>;
  ConsoleLogger: new () => unknown;
  NODE_RUNTIME: unknown;
}

const transport = {
  post(message: WorkerResponse): void {
    parentPort?.postMessage(message);
  },
  onMessage(handler: (message: WorkerRequest) => void): void {
    parentPort?.on('message', (message: WorkerRequest) => {
      handler(message);
    });
  },
};

const environment = {
  createDatabase: async (bundles: {
    mvp: { mainModule: string; mainWorker: string | null };
    eh?: { mainModule: string; mainWorker: string | null };
    coi?: { mainModule: string; mainWorker: string | null; pthreadWorker: string | null };
  }): Promise<EngineDatabase> => {
    const duckdb = require('@duckdb/duckdb-wasm/dist/duckdb-node-blocking.cjs') as NodeDuckDBModule;
    const bindings = await duckdb.createDuckDB(
      bundles,
      new duckdb.ConsoleLogger(),
      duckdb.NODE_RUNTIME,
    );
    // The Node bundle loads the WebAssembly module only when instantiate is
    // called. Without it the connection is bound to a null module.
    await bindings.instantiate();

    return {
      open: async () => undefined,
      connect: async (): Promise<EngineConnection> => {
        const connection = await bindings.connect();
        return {
          query: async (sql: string) => connection.query(sql),
          prepare: async (sql: string): Promise<EnginePreparedStatement> => {
            const statement = connection.prepare(sql);
            return {
              query: async (...params: unknown[]) => statement.query(...params),
              close: async () => statement.close(),
            };
          },
          insertArrowFromIPCStream: async (buffer: Uint8Array, options: {
            name: string;
            create: boolean;
          }) => {
            connection.insertArrowFromIPCStream(buffer, options);
          },
          close: async () => connection.close(),
        };
      },
    };
  },
  version: typeof workerData === 'object' && workerData !== null
    ? String((workerData as { version?: unknown }).version ?? '0.0.0')
    : '0.0.0',
  tableFromIPC: (buffer: Uint8Array) => {
    const arrow = require('apache-arrow') as {
      tableFromIPC(buffer: Uint8Array): unknown;
    };
    return arrow.tableFromIPC(buffer);
  },
};

const arrow = require('apache-arrow') as { tableToIPC(table: unknown): Uint8Array };
setTableToIPC((table) => arrow.tableToIPC(table));

runWorker(transport, environment);
