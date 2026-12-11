// The browser entry point of the engine worker.
//
// The browser loads this file with:
//   new Worker(new URL('./worker-browser.ts', import.meta.url), { type: 'module' })
//
// The DuckDB-WASM browser bundle is already asynchronous, so it speaks the
// interface the session expects directly.

import * as arrow from 'apache-arrow';

import { runWorker, setTableToIPC } from './worker';
import type { EngineDatabase } from './session';
import type { WorkerRequest, WorkerResponse } from './protocol';

interface BrowserDuckDBModule {
  createWorker(bundles: unknown): Promise<{
    connect(): Promise<{
      query(sql: string): Promise<unknown>;
      prepare(sql: string): Promise<{
        query(...params: unknown[]): Promise<unknown>;
        close(): Promise<void>;
      }>;
      insertArrowFromIPCStream(
        buffer: Uint8Array,
        options: { name: string; create: boolean },
      ): Promise<void>;
      close(): Promise<void>;
    }>;
  }>;
}

const transport = {
  post(message: WorkerResponse): void {
    (self as unknown as { postMessage(message: WorkerResponse): void }).postMessage(message);
  },
  onMessage(handler: (message: WorkerRequest) => void): void {
    (self as unknown as {
      addEventListener(type: string, listener: (event: MessageEvent) => void): void;
    }).addEventListener('message', (event: MessageEvent) => {
      handler(event.data as WorkerRequest);
    });
  },
};

const environment = {
  createDatabase: async (bundles: unknown): Promise<EngineDatabase> => {
    const duckdb = (await import('@duckdb/duckdb-wasm')) as unknown as BrowserDuckDBModule;
    const db = await duckdb.createWorker(bundles);
    return {
      // The browser bundle loads its WebAssembly module when the worker
      // starts, so there is nothing left to do here.
      open: async () => undefined,
      connect: async () => {
        const connection = await db.connect();
        return {
          query: (sql: string) => connection.query(sql),
          prepare: (sql: string) => connection.prepare(sql),
          insertArrowFromIPCStream: (
            buffer: Uint8Array,
            options: { name: string; create: boolean },
          ) => connection.insertArrowFromIPCStream(buffer, options),
          close: () => connection.close(),
        };
      },
    };
  },
  version: '0.1.0',
  tableFromIPC: (buffer: Uint8Array) => arrow.tableFromIPC(buffer),
};

setTableToIPC((table) => arrow.tableToIPC(table as Parameters<typeof arrow.tableToIPC>[0]));

runWorker(transport, environment);
