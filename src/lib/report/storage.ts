// The shape of a report, as it is written down.
//
// The report is the user's work: the model they built, the visuals they
// placed, and the files they opened. A page that forgets all of it when it
// is reloaded throws that work away, so it is written down.
//
// The files are kept as text, because a file the browser has read cannot be
// read again once the page is closed. The engine reads the text back into
// the tables it had.
//
// Where the reports are written down is the business of
// `src/lib/report/library.ts`.

import type { Model } from "@/src/engine/model";
import type { VisualSpec } from "@/lib/visual/spec";
import type { ReportFilter } from "@/lib/report/filters";

/** The shape of file a table was made from. */
export type SourceKind = "csv" | "json" | "parquet";

/**
 * A file that was opened, kept so that it can be read again.
 *
 * A text file is kept as text, because text is what every file this
 * application reads is.
 */
export interface StoredSource {
  /** The shape of the file it was made from. */
  kind: SourceKind;
  /** The text of the file. */
  text?: string;
}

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
  /** The files that were opened, by table name. */
  sources: Record<string, StoredSource | string>;
  /** The filters the reader had set. */
  filters?: ReportFilter[];
}
