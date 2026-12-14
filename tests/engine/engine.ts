// The engine, run in a test.
//
// The compiler turns a formula into SQL and the evaluator answers it
// directly, and the two have to mean the same thing. A test that asserts
// on the SQL text cannot see that they differ: the SQL can parse, run,
// and answer something else.
//
// So the SQL is run here, against the same pinned engine the application
// loads, and its answer is compared with the evaluator's. The engine is
// the same version in the browser and here, so an answer here is an answer
// in the application.
//
// The engine is started once and shared, because it is expensive to start
// and every test that needs it needs the same one.
import { createRequire } from "node:module";
import { createDuckDB, NODE_RUNTIME, ConsoleLogger } from "@duckdb/duckdb-wasm/blocking";

const require = createRequire(import.meta.url);

let engine: Promise<{
  query: (sql: string) => Promise<Record<string, unknown>[]>;
}> | null = null;

/**
 * The engine, started the first time it is asked for.
 *
 * The bundle is read from the package it ships in rather than fetched,
 * because this project makes no connection to any host but its own.
 */
export function engineOnce(): Promise<{
  query: (sql: string) => Promise<Record<string, unknown>[]>;
}> {
  if (engine) return engine;
  engine = (async () => {
    const wasm = require.resolve("@duckdb/duckdb-wasm/dist/duckdb-eh.wasm");
    const worker = require.resolve(
      "@duckdb/duckdb-wasm/dist/duckdb-node-eh.worker.cjs",
    );
    const db = await createDuckDB(
      {
        mvp: { mainModule: wasm, mainWorker: null as unknown as string },
        eh: { mainModule: wasm, mainWorker: worker },
      },
      new ConsoleLogger(),
      NODE_RUNTIME,
    );
    await db.instantiate();
    await db.open({ query: { castBigIntToDouble: true } });
    const connection = await db.connect();
    return {
      async query(sql: string) {
        const result = await connection.query(sql);
        return result.toArray() as Record<string, unknown>[];
      },
    };
  })();
  return engine;
}
