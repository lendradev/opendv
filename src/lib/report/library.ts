// Keeping more than one report.
//
// A reader who works on two datasets wants two reports, not one report
// that holds both. The reports are kept under names of their own, so that
// switching between them is a choice rather than a rebuild.
//
// The list of reports is written down beside the reports themselves. The
// report that was open last is remembered too, so a page that is reloaded
// comes back to the report the reader was working on.
//
// The engine holds every table that was opened, so a report that is opened
// again has its files read back into the engine. The tables of a report
// that is not open are still there, but nothing reads them until their
// report is opened again.

import type { StoredReport } from "@/lib/report/storage";

/** A report, and what it is called. */
export interface ReportEntry {
  /** The id of the report. It never changes, so a report keeps its place. */
  id: string;
  /** The name of the report, as the reader sees it. */
  name: string;
  /**
   * The report itself.
   *
   * A report that has no file open yet holds nothing, and says so.
   */
  report: StoredReport | null;
  /**
   * Whether the report has been named after a file yet.
   *
   * A report that is named by hand keeps its name, and a report that is
   * named after the file it was made from is named once.
   */
  named: boolean;
  /**
   * The name of the file the report was made from.
   *
   * The report is named after it, so the name is remembered with the
   * report rather than worked out again.
   */
  fileName: string | null;
}

/** What is written down: the reports, and the one that was open last. */
export interface ReportLibrary {
  /** The reports, in the order they were created. */
  entries: ReportEntry[];
  /** The id of the report that was open last. */
  currentId: string | null;
}

/** The library as it is before the reader has made anything. */
export const EMPTY_LIBRARY: ReportLibrary = { entries: [], currentId: null };

const DATABASE = "opendv";
const STORE = "library";
const KEY = "reports";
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
    request.onerror = () =>
      reject(request.error ?? new Error("The reports could not be opened."));
  });
}

/**
 * Makes a name that is not taken yet.
 *
 * The name says which report it is, so a reader with several reports can
 * tell them apart. When the name is taken, a number is added to it.
 */
export function reportName(entries: ReportEntry[], base: string): string {
  const taken = new Set(entries.map((entry) => entry.name));
  if (!taken.has(base)) return base;
  for (let number = 2; number < 1000; number += 1) {
    const candidate = `${base} ${number}`;
    if (!taken.has(candidate)) return candidate;
  }
  return base;
}

/**
 * The name a new report gets.
 *
 * A report is named after the file it was made from, because that is what
 * the reader will recognise it by. A report with no file yet is called
 * what the reader would call it.
 */
export function defaultReportName(
  entries: ReportEntry[],
  fileName?: string,
): string {
  const base = fileName ? fileName.replace(/\.[^.]+$/, "") : "Report";
  return reportName(entries, base || "Report");
}

/**
 * Makes an id for a report.
 *
 * The id only has to be different from the other ids, so the time and a
 * counter are enough.
 */
export function reportId(): string {
  reportCounter += 1;
  return `report-${Date.now().toString(36)}-${reportCounter}`;
}

let reportCounter = 0;

/** Writes the library down. */
export async function saveLibrary(library: ReportLibrary): Promise<void> {
  if (typeof indexedDB === "undefined") return;
  const database = await open();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(STORE, "readwrite");
      transaction.objectStore(STORE).put(library, KEY);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () =>
        reject(transaction.error ?? new Error("The reports could not be written."));
      transaction.onabort = () =>
        reject(transaction.error ?? new Error("The reports could not be written."));
    });
  } finally {
    database.close();
  }
}

/** Reads the library back, or answers an empty one when there is none. */
export async function loadLibrary(): Promise<ReportLibrary> {
  if (typeof indexedDB === "undefined") return EMPTY_LIBRARY;
  const database = await open();
  try {
    const library = await new Promise<ReportLibrary | undefined>(
      (resolve, reject) => {
        const transaction = database.transaction(STORE, "readonly");
        const request = transaction.objectStore(STORE).get(KEY);
        request.onsuccess = () =>
          resolve(request.result as ReportLibrary | undefined);
        request.onerror = () =>
          reject(request.error ?? new Error("The reports could not be read."));
      },
    );
    if (!library || !Array.isArray(library.entries)) return EMPTY_LIBRARY;
    // A library written before reports were named after their file has no
    // flag, and such a report may still be named.
    return {
      entries: library.entries.map((entry) => ({
        ...entry,
        named: entry.named ?? false,
        fileName: entry.fileName ?? null,
      })),
      currentId: library.currentId ?? null,
    };
  } finally {
    database.close();
  }
}
