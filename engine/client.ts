// The client side of the worker boundary.
//
// The main thread never touches DuckDB. It sends a plan to the worker and
// receives an Arrow result. This module is the only place that knows how
// the two sides talk, so a visual can be written without thinking about
// workers.

import type { QueryPlan } from './resolver';
import type {
  DuckDBBundleSpec,
  WorkerErrorResponse,
  WorkerRequest,
  WorkerResponse,
} from './protocol';

export interface WorkerLike {
  postMessage(message: WorkerRequest): void;
  addEventListener(type: 'message', listener: (event: { data: WorkerResponse }) => void): void;
  addEventListener(type: 'error', listener: (event: unknown) => void): void;
  terminate(): void;
}

export interface EngineClientOptions {
  /** The worker that runs the engine. */
  worker: WorkerLike;
  /** The Arrow module, used to read results back. */
  tableFromIPC: (buffer: Uint8Array) => unknown;
}

export class EngineError extends Error {
  readonly code: string | undefined;

  constructor(message: string, code?: string) {
    super(message);
    this.name = 'EngineError';
    this.code = code;
  }
}

/**
 * The main-thread handle on the engine. Every call returns a promise; the
 * main thread stays responsive while the worker runs the query.
 */
export class EngineClient {
  private readonly worker: WorkerLike;
  private readonly tableFromIPC: (buffer: Uint8Array) => unknown;
  private nextId = 1;
  private readonly pending = new Map<
    number,
    { resolve: (value: unknown) => void; reject: (error: Error) => void }
  >();
  private readyPromise: Promise<void> | undefined;
  private resolveReady: (() => void) | undefined;
  private rejectReady: ((error: Error) => void) | undefined;

  constructor(options: EngineClientOptions) {
    this.worker = options.worker;
    this.tableFromIPC = options.tableFromIPC;

    this.worker.addEventListener('message', (event) => {
      this.handleMessage(event.data);
    });
    this.worker.addEventListener('error', (event) => {
      const message =
        event instanceof ErrorEvent
          ? event.message
          : 'The engine worker failed to start.';
      this.failAll(new EngineError(message));
    });
  }

  /** Starts the engine and waits until it is ready. */
  async init(bundles: DuckDBBundleSpec): Promise<void> {
    if (this.readyPromise) return this.readyPromise;
    this.readyPromise = new Promise<void>((resolve, reject) => {
      this.resolveReady = resolve;
      this.rejectReady = reject;
    });
    this.worker.postMessage({ type: 'init', bundles });
    return this.readyPromise;
  }

  /** Runs a plan and returns the Arrow table. */
  async query(plan: QueryPlan): Promise<{ table: unknown; rowCount: number; columns: string[] }> {
    const id = this.nextId++;
    const response = (await this.request({ type: 'query', id, plan })) as {
      ipc: Uint8Array;
      rowCount: number;
      columns: string[];
    };
    return {
      table: this.tableFromIPC(response.ipc),
      rowCount: response.rowCount,
      columns: response.columns,
    };
  }

  /** Reads the rows of a table. */
  async rows(table: string): Promise<unknown[][]> {
    const id = this.nextId++;
    const response = (await this.request({ type: 'rows', id, table })) as {
      rows: unknown[][];
    };
    return response.rows;
  }

  /** Shuts the engine down. */
  shutdown(): void {
    this.worker.postMessage({ type: 'shutdown' });
    this.worker.terminate();
  }

  private request(message: WorkerRequest): Promise<unknown> {
    return new Promise<unknown>((resolve, reject) => {
      this.pending.set(idOf(message), { resolve, reject });
      this.worker.postMessage(message);
    });
  }

  private handleMessage(response: WorkerResponse): void {
    if (response.type === 'ready') {
      this.resolveReady?.();
      return;
    }
    if (response.type === 'error') {
      const error = new EngineError(response.message, response.code);
      if (response.id === undefined) {
        this.rejectReady?.(error);
        this.failAll(error);
        return;
      }
      const entry = this.pending.get(response.id);
      this.pending.delete(response.id);
      entry?.reject(error);
      return;
    }
    const entry = this.pending.get(response.id);
    this.pending.delete(response.id);
    entry?.resolve(response);
  }

  private failAll(error: Error): void {
    for (const [, entry] of this.pending) {
      entry.reject(error);
    }
    this.pending.clear();
    this.rejectReady?.(error);
  }
}

function idOf(message: WorkerRequest): number {
  return message.type === 'query' || message.type === 'rows' ? message.id : -1;
}

export type { WorkerErrorResponse };
