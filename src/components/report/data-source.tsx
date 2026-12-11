"use client";

// The data source.
//
// A file the user opens stays on their device. It is read into memory, handed
// to the WebAssembly engine, and the engine answers queries about it. There
// is no upload step anywhere in this file, and there is no endpoint to
// upload to.

import * as React from "react";
import { useCallback, useRef, useState } from "react";
import { FileUp, Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { engineOnce, type EngineHandle, type EngineRow } from "@/lib/engine/client";
import type { ColumnType } from "@/src/engine/model";

export interface LoadedTable {
  name: string;
  rowCount: number;
  columns: { name: string; type: ColumnType }[];
  /** The text of the file, so that it can be read again after a reload. */
  text: string;
}

export interface DataSourceProps {
  onLoaded: (tables: LoadedTable[]) => void;
  onError: (message: string) => void;
}

export function DataSource({ onLoaded, onError }: DataSourceProps) {
  const input = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [engine, setEngine] = useState<EngineHandle | null>(null);

  /**
   * Reads the files into the engine and reports the tables they hold.
   *
   * More than one file can be opened at once, because a model that has
   * relationships needs more than one table.
   */
  const handleFiles = useCallback(
    async (files: File[]) => {
      if (files.length === 0) return;
      setBusy(true);
      try {
        const handle = engine ?? (await engineOnce());
        setEngine(handle);

        const loaded: LoadedTable[] = [];
        for (const file of files) {
          const text = await file.text();
          const name = tableName(file.name.replace(/\.[^.]+$/, ""));
          await handle.loadCsv(name, text);
          const rows = await handle.rows(name);
          loaded.push({
            name,
            rowCount: rows.length,
            columns: inferColumns(rows),
            text,
          });
        }
        onLoaded(loaded);
      } catch (error: unknown) {
        onError(
          error instanceof Error
            ? error.message
            : "The file could not be read.",
        );
      } finally {
        setBusy(false);
      }
    },
    [engine, onLoaded, onError],
  );

  return (
    <div className="p-4">
      <input
        ref={input}
        type="file"
        multiple
        accept=".csv,text/csv"
        className="sr-only"
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          void handleFiles(files);
          event.target.value = "";
        }}
      />
      <Button
        variant="outline"
        className="w-full"
        disabled={busy}
        onClick={() => input.current?.click()}
      >
        {busy ? <Loader2 className="animate-spin" /> : <FileUp />}
        {busy ? "Reading the file" : "Open a CSV file"}
      </Button>
      <p className="text-muted-foreground mt-2 text-xs">
        The file is read in this browser tab and never leaves the device.
      </p>
    </div>
  );
}

/**
 * Turns a file name into a name a table can be given.
 *
 * A file is called whatever its owner called it, and a table is named in
 * the formulas that read it. The name therefore has to be made of the
 * characters a name in a formula can hold: letters, digits, and
 * underscores, starting with a letter.
 */
export function tableName(fileName: string): string {
  const cleaned = fileName
    .replace(/[^A-Za-z0-9_]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .replace(/_{2,}/g, "_");
  if (cleaned === "") return "data";
  return /^[0-9]/.test(cleaned) ? `t_${cleaned}` : cleaned;
}

/** Works out a column's type from the values it holds. */
function inferColumns(
  rows: EngineRow[],
): { name: string; type: ColumnType }[] {
  if (rows.length === 0) return [];
  const names = Object.keys(rows[0]);
  return names.map((name) => {
    const values = rows
      .slice(0, 50)
      .map((row) => row[name])
      .filter((value) => value !== null && value !== undefined);
    const allNumbers = values.every((value) => typeof value === 'number');
    const allBooleans = values.every((value) => typeof value === 'boolean');
    return {
      name,
      type: allNumbers ? 'number' : allBooleans ? 'boolean' : 'string',
    };
  });
}
