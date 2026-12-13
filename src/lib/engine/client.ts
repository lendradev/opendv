"use client";

// The engine, as the interface sees it.
//
// The engine is DuckDB, running as WebAssembly. It is started on demand -
// the WebAssembly module is around forty megabytes, and a page that never
// opens a file should never pay for it.
//
// The queries themselves do not run on this thread. DuckDB runs them in a
// worker of its own, and this thread only sends a request and waits for the
// answer, so a slow query does not freeze the interface.
//
// The WebAssembly module is fetched from the same origin, so the application
// keeps working offline and never contacts a third-party host.

import type { QueryPlan } from "@/src/engine/resolver";
import { compilePlan } from "@/src/engine/sql";
import { tableToRows, type ArrowTable } from "@/lib/engine/arrow";

export interface EngineRow {
  [column: string]: unknown;
}

export interface EngineHandle {
  /** Runs a plan and returns the rows. */
  query(plan: QueryPlan): Promise<EngineRow[]>;
  /**
   * Registers a table from a CSV file.
   *
   * The engine reads the file itself. The engine's own CSV reader knows
   * about quoted fields, embedded newlines and column types; a parser
   * written here would know less.
   */
  loadCsv(name: string, text: string): Promise<void>;
  /** Reads the rows of a table. */
  rows(table: string): Promise<EngineRow[]>;
  /** Reads the distinct values of a column, for a filter to offer. */
  distinctValues(table: string, column: string): Promise<unknown[]>;
  /** Releases the engine. */
  dispose(): void;
}

/**
 * The bundles, with the URLs they are loaded from.
 *
 * The "eh" bundle is faster where the host allows it, and the "mvp" bundle
 * works everywhere. The engine picks between them.
 */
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

/** The part of the DuckDB browser module this file uses. */
interface DuckDBModule {
  AsyncDuckDB: new (
    logger: unknown,
    worker: Worker,
  ) => {
    instantiate(mainModule: string, pthreadWorker?: string | null): Promise<void>;
    open(config: unknown): Promise<void>;
    connect(): Promise<DuckDBConnection>;
    registerFileBuffer(name: string, buffer: Uint8Array): Promise<void>;
    terminate(): Promise<void>;
  };
  ConsoleLogger: new () => unknown;
  selectBundle(bundles: unknown): Promise<{
    mainModule: string;
    mainWorker: string | null;
    pthreadWorker: string | null;
  }>;
}

interface DuckDBConnection {
  query(sql: string): Promise<ArrowTable>;
  /** Prepares a statement that takes parameters. */
  prepare(sql: string): Promise<DuckDBPreparedStatement>;
  close(): Promise<void>;
}

/** A prepared statement, with the values it is run against. */
interface DuckDBPreparedStatement {
  query(...params: unknown[]): Promise<ArrowTable>;
  close(): Promise<void>;
}

/**
 * Starts the engine.
 */
export async function startEngine(): Promise<EngineHandle> {
  // The bundle is served as a static file rather than bundled with the
  // application, because it is loaded on demand: a page that never opens a
  // file should not pay for the engine.
  const duckdb = (await loadDuckDB()) as unknown as DuckDBModule;

  const bundle = await duckdb.selectBundle(BUNDLES);
  if (!bundle.mainWorker) {
    throw new Error("The analysis engine has no worker to run in.");
  }

  // The engine runs its queries in a worker of its own. Creating it here,
  // rather than from inside a worker of ours, is what a browser allows: a
  // worker cannot start another module worker.
  const worker = new Worker(bundle.mainWorker);
  const db = new duckdb.AsyncDuckDB(new duckdb.ConsoleLogger(), worker);

  await db.instantiate(bundle.mainModule, bundle.pthreadWorker);
  await db.open({ query: { castBigIntToDouble: true } });
  const connection = await db.connect();

  return {
    async query(plan) {
      const compiled = compilePlan(plan);
      // The values of a filter are passed as parameters rather than written
      // into the statement, so a value that holds a quote cannot change the
      // statement. A statement without parameters needs no preparation.
      if (compiled.params.length === 0) {
        const table = await connection.query(compiled.sql);
        return tableToRows(table);
      }
      const statement = await connection.prepare(compiled.sql);
      try {
        const table = await statement.query(...compiled.params);
        return tableToRows(table);
      } finally {
        await statement.close();
      }
    },
    async loadCsv(name, text) {
      // The file is registered under a name of its own, because a table and
      // a registered file cannot share one: creating the table would
      // replace the file it reads from.
      const file = `${name}.csv`;
      await db.registerFileBuffer(file, new TextEncoder().encode(text));
      // The name of the file is written into the statement, so it is
      // quoted the way a name in a statement is quoted. A value that
      // holds a quote cannot change the statement.
      const path = file.replace(/'/g, "''");
      await connection.query(
        `CREATE OR REPLACE TABLE ${quoteTable(name)} AS ` +
          `SELECT * FROM read_csv_auto('${path}', header = true)`,
      );
    },
    async rows(name) {
      const table = await connection.query(
        `SELECT * FROM ${quoteTable(name)}`,
      );
      return tableToRows(table);
    },
    async distinctValues(table, column) {
      const quoted = await connection.query(
        `SELECT DISTINCT ${quoteColumn(column)} AS value FROM ${quoteTable(table)} ` +
          `WHERE ${quoteColumn(column)} IS NOT NULL ORDER BY 1`,
      );
      return tableToRows(quoted).map((row) => row.value);
    },
    dispose() {
      void connection.close();
      void db.terminate();
    },
  };
}

/** Quotes a table name for SQL. */
function quoteTable(name: string): string {
  return `"${name.replace(/"/g, '""')}"`;
}

/** Quotes a column name for SQL. */
function quoteColumn(name: string): string {
  return `"${name.replace(/"/g, '""')}"`;
}

/**
 * Loads the engine bundle.
 *
 * The path is absolute because the bundle is served from the root of the
 * site rather than from the application bundle. It is written as a variable
 * so the bundler leaves it alone: a literal path would be rewritten to a
 * chunk of the application, which is exactly what is being avoided.
 */
function loadDuckDB(): Promise<unknown> {
  const path = "/vendor/engine.mjs";
  return import(/* webpackIgnore: true */ path);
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
