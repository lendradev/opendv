"use client";

// The engine, as the interface sees it.
//
// The engine runs in a Web Worker so that a query never blocks the page. The
// main thread asks for a plan and gets rows back. Nothing here knows how
// the query is executed; that is the worker's business.
//
// The WebAssembly module is fetched from the same origin, so the application
// keeps working offline and never contacts a third-party host.

import type { QueryPlan } from "@/src/engine/resolver";
import { compilePlan } from "@/src/engine/sql";

export interface EngineRow {
  [column: string]: unknown;
}

export interface EngineHandle {
  /** Runs a plan and returns the rows. */
  query(plan: QueryPlan): Promise<EngineRow[]>;
  /** Registers a table from a CSV file. */
  loadCsv(name: string, text: string): Promise<void>;
  /** Reads the rows of a table. */
  rows(table: string): Promise<EngineRow[]>;
  /** Releases the worker. */
  dispose(): void;
}

/** The bundles, with the URLs the worker loads them from. */
const BUNDLES = {
  mvp: {
    mainModule: "/duckdb/duckdb-mvp.wasm",
    mainWorker: "/duckdb/duckdb-browser-mvp.worker.js",
  },
  eh: {
    mainModule: "/duckdb/duckdb-eh.wasm",
    mainWorker: "/duckdb/duckdb-browser-eh.worker.js",
  },
};

interface WorkerResponse {
  type: "ready" | "result" | "rows" | "registered" | "error";
  id?: number;
  rows?: EngineRow[];
  rowCount?: number;
  columns?: string[];
  message?: string;
}

/**
 * Starts the engine.
 *
 * The worker is created lazily and only once, because the WebAssembly module
 * it loads is large and starting the engine is not cheap.
 */
export async function startEngine(): Promise<EngineHandle> {
  const worker = new Worker("/worker.js", { type: "module" });

  const pending = new Map<
    number,
    { resolve: (value: WorkerResponse) => void; reject: (error: Error) => void }
  >();
  let nextId = 1;
  let resolveReady: (() => void) | undefined;
  let rejectReady: ((error: Error) => void) | undefined;

  const failAll = (error: Error) => {
    rejectReady?.(error);
    for (const entry of pending.values()) entry.reject(error);
    pending.clear();
  };

  worker.addEventListener("message", (event: MessageEvent<WorkerResponse>) => {
    const response = event.data;
    if (response.type === "ready") {
      resolveReady?.();
      return;
    }
    if (response.type === "error") {
      const error = new Error(response.message ?? "The engine failed.");
      if (response.id === undefined) {
        failAll(error);
        return;
      }
      const entry = pending.get(response.id);
      pending.delete(response.id);
      entry?.reject(error);
      return;
    }
    const id = response.id;
    if (id === undefined) return;
    const entry = pending.get(id);
    pending.delete(id);
    entry?.resolve(response);
  });

  worker.addEventListener("error", (event) => {
    failAll(
      new Error(
        event instanceof ErrorEvent
          ? event.message
          : "The analysis engine could not be started.",
      ),
    );
  });

  const request = (
    message: Record<string, unknown>,
  ): Promise<WorkerResponse> =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { resolve, reject });
      worker.postMessage({ ...message, id });
    });

  const ready = new Promise<void>((resolve, reject) => {
    resolveReady = resolve;
    rejectReady = reject;
  });
  worker.postMessage({ type: "init", bundles: BUNDLES });
  await ready;

  return {
    async query(plan) {
      const compiled = compilePlan(plan);
      const response = await request({ type: "query", sql: compiled.sql });
      return response.rows ?? [];
    },
    async loadCsv(name, text) {
      // The engine reads the file itself. The engine's own CSV reader knows
      // about quoted fields, embedded newlines and column types; a parser
      // written here would know less.
      const bytes = new TextEncoder().encode(text);
      await request({ type: "loadCsv", name, bytes });
    },
    async rows(name) {
      const response = await request({ type: "rows", table: name });
      return response.rows ?? [];
    },
    dispose() {
      worker.postMessage({ type: "shutdown" });
      worker.terminate();
    },
  };
}

/**
 * Keeps one engine alive for the lifetime of the page.
 *
 * The engine is expensive to start, so it is started once and shared. The
 * reference is kept in a module variable rather than in a component, because
 * a component that unmounts and remounts must not restart it.
 */
let shared: Promise<EngineHandle> | undefined;

export function engineOnce(): Promise<EngineHandle> {
  if (!shared) {
    shared = startEngine().catch((error: unknown) => {
      shared = undefined;
      throw error;
    });
  }
  return shared;
}
