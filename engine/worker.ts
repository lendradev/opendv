// The engine worker.
//
// The worker owns the DuckDB-WASM database. The main thread sends a plan and
// receives an Arrow result; no query ever runs on the main thread.
//
// The worker body is written once, against a small transport interface. The
// browser transport posts messages to a Web Worker; the Node transport uses
// worker_threads. Both live in their own entry files.

import type { WorkerRequest, WorkerResponse, WorkerRowsRequest } from './protocol';
import { DuckDBSession, type EngineDatabase } from './session';

/** The transport the worker body talks over. */
export interface WorkerTransport {
  post(message: WorkerResponse): void;
  onMessage(handler: (message: WorkerRequest) => void): void;
}

/** The environment the worker body needs. */
export interface WorkerEnvironment {
  /** Opens the DuckDB database. */
  createDatabase: (bundles: WorkerBundles) => Promise<EngineDatabase>;
  /** The version string reported back when the worker is ready. */
  version: string;
  /** Arrow's tableFromIPC, used to read a table back into rows. */
  tableFromIPC: (buffer: Uint8Array) => unknown;
}

export interface WorkerBundles {
  mvp: { mainModule: string; mainWorker: string | null };
  eh?: { mainModule: string; mainWorker: string | null };
  coi?: { mainModule: string; mainWorker: string | null; pthreadWorker: string | null };
}

/**
 * Runs the worker body. It owns the session and answers requests until the
 * host closes it.
 */
export function runWorker(
  transport: WorkerTransport,
  environment: WorkerEnvironment,
): void {
  let session: DuckDBSession | undefined;
  let bundles: WorkerBundles | undefined;

  const ensureSession = async (): Promise<DuckDBSession> => {
    if (!session) {
      if (!bundles) {
        throw new Error('The worker has not been initialised.');
      }
      const database = await environment.createDatabase(bundles);
      session = new DuckDBSession({
        database,
        tableToIPC: (table) => tableToIPCOf(table),
      });
    }
    await session.open();
    return session;
  };

  transport.onMessage((message) => {
    void handle(message).catch((error: unknown) => {
      const id = message.type === 'query' || message.type === 'rows' ? message.id : undefined;
      transport.post({
        type: 'error',
        ...(id === undefined ? {} : { id }),
        message: error instanceof Error ? error.message : String(error),
        ...(error instanceof Error && 'code' in error
          ? { code: String((error as { code?: unknown }).code) }
          : {}),
      });
    });
  });

  async function handle(message: WorkerRequest): Promise<void> {
    switch (message.type) {
      case 'init': {
        bundles = message.bundles;
        await ensureSession();
        transport.post({ type: 'ready', version: environment.version });
        return;
      }
      case 'query': {
        const active = await ensureSession();
        const result = await active.runPlan(message.plan);
        transport.post({
          type: 'result',
          id: message.id,
          ipc: result.ipc,
          rowCount: result.rowCount,
          columns: result.columns,
        });
        return;
      }
      case 'rows': {
        const active = await ensureSession();
        const rows = await readRows(active, environment.tableFromIPC, message);
        transport.post({ type: 'rows', id: message.id, rows });
        return;
      }
      case 'shutdown': {
        await session?.close();
        session = undefined;
        return;
      }
    }
  }
}

/** Reads the rows of a table as plain values. */
async function readRows(
  session: DuckDBSession,
  tableFromIPC: (buffer: Uint8Array) => unknown,
  message: WorkerRowsRequest,
): Promise<unknown[][]> {
  const result = await session.run(`SELECT * FROM "${message.table.replace(/"/g, '""')}"`);
  const table = tableFromIPC(result.ipc) as {
    numRows: number;
    get(index: number): unknown;
  };
  const rows: unknown[][] = [];
  for (let index = 0; index < table.numRows; index += 1) {
    const row = table.get(index);
    if (row && typeof row === 'object') {
      rows.push(Object.values(row as Record<string, unknown>));
    } else {
      rows.push([row]);
    }
  }
  return rows;
}

/**
 * Arrow's tableToIPC, bound lazily so that the worker body does not force
 * the Arrow module to load before it is needed.
 */
let tableToIPCImpl: ((table: unknown) => Uint8Array) | undefined;

export function setTableToIPC(impl: (table: unknown) => Uint8Array): void {
  tableToIPCImpl = impl;
}

function tableToIPCOf(table: unknown): Uint8Array {
  if (!tableToIPCImpl) {
    throw new Error('Arrow serialisation is not available in this worker.');
  }
  return tableToIPCImpl(table);
}
