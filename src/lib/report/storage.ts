// Keeping a report between visits.
//
// The report is the user's work: the model they built, the visuals they
// placed, and the files they opened. A page that forgets all of it when it
// is reloaded throws that work away, so it is written down.
//
// Everything is written to the browser's own storage. Nothing is sent
// anywhere, which is the whole point of the application: the data stays on
// the device it was opened on.
//
// The files are kept as text, because a file the browser has read cannot be
// read again once the page is closed. The engine reads the text back into
// the tables it had.

import type { Model } from "@/src/engine/model";
import type { VisualSpec } from "@/lib/visual/spec";
import type { ReportFilter } from "@/lib/report/filters";

/** The state of a report, as it is written down. */
export interface StoredReport {
  /** The model: the tables, the relationships, the measures. */
  model: Model;
  /** The visuals: what each one shows and where it sits. */
  visuals: {
    id: string;
    spec: VisualSpec;
    column: number;
    row: number;
    width: number;
    height: number;
  }[];
  /** The text of each file that was opened, by table name. */
  sources: Record<string, string>;
  /** The filters the reader had set. */
  filters?: ReportFilter[];
}

const DATABASE = "opendv";
const STORE = "report";
const KEY = "current";
const VERSION = 1;

/** Opens the database, creating it the first time. */
function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE)) {
        database.createObjectStore(STORE);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("The storage could not be opened."));
  });
}

/** Writes the report down. */
export async function saveReport(report: StoredReport): Promise<void> {
  const database = await open();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(STORE, "readwrite");
      transaction.objectStore(STORE).put(report, KEY);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () =>
        reject(transaction.error ?? new Error("The report could not be written."));
      transaction.onabort = () =>
        reject(transaction.error ?? new Error("The report could not be written."));
    });
  } finally {
    database.close();
  }
}

/** Reads the report back, or answers null when there is none. */
export async function loadReport(): Promise<StoredReport | null> {
  if (typeof indexedDB === "undefined") return null;
  const database = await open();
  try {
    return await new Promise<StoredReport | null>((resolve, reject) => {
      const transaction = database.transaction(STORE, "readonly");
      const request = transaction.objectStore(STORE).get(KEY);
      request.onsuccess = () => resolve((request.result as StoredReport) ?? null);
      request.onerror = () =>
        reject(request.error ?? new Error("The report could not be read."));
    });
  } finally {
    database.close();
  }
}

/** Throws the report away. */
export async function clearReport(): Promise<void> {
  if (typeof indexedDB === "undefined") return;
  const database = await open();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(STORE, "readwrite");
      transaction.objectStore(STORE).delete(KEY);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () =>
        reject(transaction.error ?? new Error("The report could not be cleared."));
    });
  } finally {
    database.close();
  }
}
