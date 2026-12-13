// Turning a JSON file into a table.
//
// The engine reads a JSON file through an extension that is fetched from a
// third-party host, and this application makes no connection to any host
// but its own. So a JSON file is turned into CSV here, in the tab, and the
// engine reads that.
//
// A JSON file is a table when it holds an array of objects that all have
// the same keys. Anything else - a single object, an array of arrays, an
// object whose values are not objects - is not a table, and the reader is
// told so rather than being given something that looks like one.

/** The rows of a JSON file, as text in the CSV shape. */
export interface JsonTable {
  /** The column names, in the order they first appear. */
  columns: string[];
  /** The rows, as CSV lines. */
  lines: string[];
}

/**
 * Turns the text of a JSON file into rows of CSV.
 *
 * Answers null when the file is not a table.
 */
export function jsonToCsv(text: string): JsonTable | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (!Array.isArray(parsed) || parsed.length === 0) return null;
  const records: Record<string, unknown>[] = [];
  for (const entry of parsed) {
    // A row that is not an object makes the file a different shape, not a
    // row with missing values.
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) {
      return null;
    }
    records.push(entry as Record<string, unknown>);
  }
  const columns: string[] = [];
  const seen = new Set<string>();
  for (const record of records) {
    for (const key of Object.keys(record)) {
      if (seen.has(key)) continue;
      seen.add(key);
      columns.push(key);
    }
  }
  if (columns.length === 0) return null;
  const lines = [columns.map(quote).join(",")];
  for (const record of records) {
    lines.push(
      columns.map((column) => quote(cellText(record[column]))).join(","),
    );
  }
  return { columns, lines };
}

/**
 * Turns a value into the text that goes in a cell.
 *
 * An object or an array has no place in a cell, so it is written as JSON.
 * That keeps the value rather than losing it.
 */
function cellText(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  return JSON.stringify(value);
}

/**
 * Quotes a value for a CSV file.
 *
 * A value that holds a comma, a quote or a newline is quoted, and a quote
 * inside it is doubled. A value that holds a formula sign is quoted too,
 * so that a spreadsheet that opens the file later does not read it as a
 * formula.
 */
function quote(value: string): string {
  // An empty cell is written as nothing. A cell that holds an empty string
  // and a cell that holds nothing are the same in a CSV file, and writing
  // it as nothing is the shorter form.
  if (value === "") return "";
  if (
    value.includes(",") ||
    value.includes('"') ||
    value.includes("\n") ||
    value.includes("\r") ||
    startsLikeFormula(value)
  ) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

/**
 * Whether a value would be read as a formula.
 *
 * A spreadsheet reads a cell that starts with a sign as a formula, so such
 * a value is quoted. A number that is negative is not a formula, so it is
 * left alone: quoting it would turn it into text.
 */
function startsLikeFormula(value: string): boolean {
  const first = value[0];
  if (first === "+" || first === "-") {
    // A sign in front of a number is a number, not a formula.
    return !/^[-+]?\d+(\.\d+)?([eE][-+]?\d+)?$/.test(value);
  }
  return first === "=" || first === "@";
}
