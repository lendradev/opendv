// The DuckDB session.
//
// One session owns one DuckDB-WASM database and one connection. It knows
// how to insert data as Arrow, how to run a compiled plan, and how to read
// the result back as Arrow.
//
// The interface below is the async DuckDB-WASM API. The browser bundle
// already speaks it; the Node bundle is synchronous, so the Node entry
// point wraps it in a thin adapter. One session, one code path, both
// environments.
//
// The WASM binary is loaded from the local package in Node and from a
// same-origin URL in the browser. Nothing is fetched from a third-party
// host, so the application works offline.

import { compilePlan, type CompiledQuery } from './sql';
import type { QueryPlan } from './resolver';

/** A prepared statement, as the session needs it. */
export interface EnginePreparedStatement {
  query(...params: unknown[]): Promise<unknown>;
  close(): Promise<void>;
}

/** A connection, as the session needs it. */
export interface EngineConnection {
  /** Runs a statement and returns the Arrow table. */
  query(sql: string): Promise<unknown>;
  /** Prepares a statement so that values can be bound to it. */
  prepare(sql: string): Promise<EnginePreparedStatement>;
  /** Inserts rows from an Arrow IPC stream. */
  insertArrowFromIPCStream(
    buffer: Uint8Array,
    options: { name: string; create: boolean },
  ): Promise<void>;
  close(): Promise<void>;
}

/** The database, as the session needs it. */
export interface EngineDatabase {
  /** Loads the WebAssembly module. */
  open(): Promise<void>;
  connect(): Promise<EngineConnection>;
}

export interface DuckDBBundleSpec {
  mvp: { mainModule: string; mainWorker: string | null };
  eh?: { mainModule: string; mainWorker: string | null };
  coi?: { mainModule: string; mainWorker: string | null; pthreadWorker: string | null };
}

/** A result, as Arrow. */
export interface QueryResult {
  /** The Arrow IPC stream bytes. */
  ipc: Uint8Array;
  rowCount: number;
  columns: string[];
}

export interface SessionOptions {
  /** Opens the database. */
  database: EngineDatabase;
  /** Arrow's tableToIPC, used to serialise results. */
  tableToIPC: (table: unknown) => Uint8Array;
}

export class DuckDBSession {
  private connection: EngineConnection | undefined;
  private opening: Promise<EngineConnection> | undefined;
  private readonly options: SessionOptions;

  constructor(options: SessionOptions) {
    this.options = options;
  }

  /** Opens the database. Calling it twice returns the same connection. */
  async open(): Promise<EngineConnection> {
    if (this.connection) return this.connection;
    if (this.opening) return this.opening;

    this.opening = (async () => {
      await this.options.database.open();
      const connection = await this.options.database.connect();
      this.connection = connection;
      return connection;
    })();

    try {
      return await this.opening;
    } finally {
      this.opening = undefined;
    }
  }

  /** Closes the connection. */
  async close(): Promise<void> {
    if (this.connection) {
      await this.connection.close();
      this.connection = undefined;
    }
  }

  /**
   * Creates a table from an Arrow IPC stream and registers it under `name`.
   * The data goes in as Arrow, which is the interchange format DuckDB-WASM
   * reads natively.
   */
  async insertArrowTable(name: string, ipcBuffer: Uint8Array): Promise<void> {
    const connection = await this.open();
    await connection.query(`DROP TABLE IF EXISTS ${quoteTable(name)}`);
    await connection.insertArrowFromIPCStream(ipcBuffer, { name, create: true });
  }

  /**
   * Runs a plan and returns the result as Arrow.
   *
   * The plan is compiled to SQL with bound parameters; the parameters are
   * applied through a prepared statement, so no value is ever spliced into
   * the SQL text.
   */
  async runPlan(plan: QueryPlan): Promise<QueryResult> {
    const compiled: CompiledQuery = compilePlan(plan);
    return this.run(compiled.sql, compiled.params);
  }

  /** Runs a statement and returns the result as Arrow. */
  async run(sql: string, params: unknown[] = []): Promise<QueryResult> {
    const connection = await this.open();
    const table = await this.runWithParameters(connection, { sql, params });
    return this.toResult(table);
  }

  private async runWithParameters(
    connection: EngineConnection,
    compiled: CompiledQuery,
  ): Promise<unknown> {
    if (compiled.params.length === 0) {
      return connection.query(compiled.sql);
    }
    const statement = await connection.prepare(compiled.sql);
    try {
      return await statement.query(...compiled.params);
    } finally {
      await statement.close();
    }
  }

  private toResult(table: unknown): QueryResult {
    const arrowTable = table as {
      numRows: number;
      schema: { fields: { name: string }[] };
    };
    return {
      ipc: this.options.tableToIPC(table),
      rowCount: arrowTable.numRows,
      columns: arrowTable.schema.fields.map((field) => field.name),
    };
  }
}

/** Quotes a table name for SQL. */
export function quoteTable(name: string): string {
  return `"${name.replace(/"/g, '""')}"`;
}
