// The worker protocol.
//
// The engine runs in a Web Worker. The main thread sends a request and
// receives a response; nothing heavy happens on the main thread. The
// protocol is a small discriminated union so both sides can be typed.

import type { QueryPlan } from './resolver';

export interface WorkerInitRequest {
  type: 'init';
  /** The bundles the DuckDB-WASM worker should load, with URLs resolved by the host. */
  bundles: DuckDBBundleSpec;
}

export interface DuckDBBundleSpec {
  mvp: { mainModule: string; mainWorker: string | null };
  eh?: { mainModule: string; mainWorker: string | null };
  coi?: { mainModule: string; mainWorker: string | null; pthreadWorker: string | null };
}

export interface WorkerQueryRequest {
  type: 'query';
  /** Correlates the response with the request. */
  id: number;
  plan: QueryPlan;
}

export interface WorkerRowsRequest {
  type: 'rows';
  id: number;
  table: string;
}

export interface WorkerShutdownRequest {
  type: 'shutdown';
}

export type WorkerRequest =
  | WorkerInitRequest
  | WorkerQueryRequest
  | WorkerRowsRequest
  | WorkerShutdownRequest;

export interface WorkerReadyResponse {
  type: 'ready';
  version: string;
}

export interface WorkerQueryResponse {
  type: 'result';
  id: number;
  /** The Arrow IPC stream of the result, as a transferable byte array. */
  ipc: Uint8Array;
  /** The number of rows in the result. */
  rowCount: number;
  /** The column names, in order. */
  columns: string[];
}

export interface WorkerRowsResponse {
  type: 'rows';
  id: number;
  /** The rows of the table, as plain JSON values. */
  rows: unknown[][];
}

export interface WorkerErrorResponse {
  type: 'error';
  id?: number;
  message: string;
  code?: string;
}

export type WorkerResponse =
  | WorkerReadyResponse
  | WorkerQueryResponse
  | WorkerRowsResponse
  | WorkerErrorResponse;
