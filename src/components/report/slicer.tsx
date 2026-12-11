"use client";

// The filters of a report.
//
// A slicer is a list of the values a column holds, and the reader ticks the
// ones to keep. The report is re-run against the chosen values, and every
// visual on the canvas answers to it.
//
// The list is read from the engine rather than kept in the report, because
// the values belong to the data and the data can change under the report.

import * as React from "react";
import { useEffect, useState } from "react";
import { Check, Filter, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { engineOnce } from "@/lib/engine/client";
import {
  clearFilter,
  filterKey,
  holdsValue,
  toggleValue,
  type FilterValue,
  type ReportFilter,
} from "@/lib/report/filters";

export interface SlicerColumn {
  table: string;
  column: string;
}

export interface SlicerProps {
  /** The columns that can be filtered. */
  columns: SlicerColumn[];
  /** The filters that are in effect. */
  filters: ReportFilter[];
  /** Called with the filters after the reader changes one. */
  onChange: (filters: ReportFilter[]) => void;
}

export function Slicer({ columns, filters, onChange }: SlicerProps) {
  const [values, setValues] = useState<Record<string, FilterValue[]>>({});
  const [error, setError] = useState<string | null>(null);

  // The values of every column are read once, when the columns change. A
  // column with many distinct values is left out: a list of ten thousand
  // values is not a list a reader can use.
  useEffect(() => {
    let cancelled = false;
    if (columns.length === 0) {
      setValues({});
      return;
    }
    void (async () => {
      try {
        const handle = await engineOnce();
        const read: Record<string, FilterValue[]> = {};
        for (const column of columns) {
          const key = filterKey(column.table, column.column);
          const distinct = await handle.distinctValues(column.table, column.column);
          if (distinct.length > 200) continue;
          read[key] = distinct.map((value) => normalise(value));
        }
        if (!cancelled) {
          setValues(read);
          setError(null);
        }
      } catch (caught: unknown) {
        if (!cancelled) {
          setError(
            caught instanceof Error
              ? caught.message
              : "The values of the column could not be read.",
          );
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [columns]);

  if (columns.length === 0) {
    return (
      <div data-testid="slicer" className="px-4 py-3">
        <p className="text-muted-foreground text-xs">
          No column to filter yet. Open a file and its columns appear here.
        </p>
      </div>
    );
  }

  return (
    <div data-testid="slicer" className="flex flex-col gap-3 px-4 py-3">
      <div className="flex items-center gap-2">
        <Filter className="size-3.5 opacity-60" />
        <p className="text-sm font-medium">Filters</p>
        {filters.length > 0 ? (
          <Button
            variant="ghost"
            size="sm"
            className="ml-auto h-6 px-2 text-xs"
            onClick={() => onChange([])}
          >
            <X className="size-3" />
            Clear all
          </Button>
        ) : null}
      </div>

      {error ? (
        <p role="alert" className="text-destructive text-xs">
          {error}
        </p>
      ) : null}

      {columns.map((column) => {
        const key = filterKey(column.table, column.column);
        const options = values[key];
        const active = filters.some(
          (filter) => filterKey(filter.table, filter.column) === key,
        );
        return (
          <section key={key} data-testid={`slicer-${key}`}>
            <div className="flex items-center gap-2">
              <h3 className="text-xs font-medium">{column.column}</h3>
              {active ? (
                <button
                  type="button"
                  aria-label={`Clear the filter on ${column.column}`}
                  onClick={() =>
                    onChange(clearFilter(filters, column.table, column.column))
                  }
                  className="text-muted-foreground hover:text-foreground"
                >
                  <X className="size-3" />
                </button>
              ) : null}
            </div>
            {options === undefined ? (
              <p className="text-muted-foreground text-xs">
                {values[key] === undefined && Object.keys(values).length > 0
                  ? "Too many values to list."
                  : "Reading the values..."}
              </p>
            ) : options.length === 0 ? (
              <p className="text-muted-foreground text-xs">No values.</p>
            ) : (
              <ul className="mt-1 flex flex-col gap-0.5">
                {options.map((value) => {
                  const held = holdsValue(
                    filters,
                    column.table,
                    column.column,
                    value,
                  );
                  return (
                    <li key={String(value)}>
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={held}
                        data-testid={`slicer-value-${key}-${String(value)}`}
                        onClick={() =>
                          onChange(
                            toggleValue(
                              filters,
                              column.table,
                              column.column,
                              value,
                            ),
                          )
                        }
                        className={cn(
                          "flex w-full items-center gap-2 rounded px-1.5 py-0.5 text-left text-xs transition-colors",
                          held ? "text-foreground" : "text-muted-foreground",
                        )}
                      >
                        <span
                          className={cn(
                            "flex size-3.5 shrink-0 items-center justify-center rounded-sm border",
                            held
                              ? "bg-primary text-primary-foreground"
                              : "border-border",
                          )}
                        >
                          {held ? <Check className="size-2.5" /> : null}
                        </span>
                        <span className="truncate">{String(value)}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}

/** Turns a value from the engine into a value a filter can hold. */
function normalise(value: unknown): FilterValue {
  if (value === null || value === undefined) return null;
  if (
    typeof value === "number" ||
    typeof value === "string" ||
    typeof value === "boolean"
  ) {
    return value;
  }
  if (typeof value === "bigint") return Number(value);
  return String(value);
}
