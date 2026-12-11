"use client";

// The data panel.
//
// It lists what is loaded: the tables, their columns, and the rows. The
// application is a browser application, so everything here came from the
// user's own device and nothing left it.

import * as React from "react";
import { useState } from "react";
import { Database, Table2 } from "lucide-react";

import { cn } from "@/lib/utils";
import type { FieldDescriptor } from "@/lib/visual/spec";

export interface DataPanelProps {
  fields: FieldDescriptor[];
  /** The tables that are loaded. */
  tables: string[];
  /** The row count per table. */
  rowCounts: Record<string, number>;
  onTableSelect: (table: string) => void;
}

export function DataPanel({
  fields,
  tables,
  rowCounts,
  onTableSelect,
}: DataPanelProps) {
  const [selected, setSelected] = useState<string | null>(tables[0] ?? null);

  const byTable = React.useMemo(() => {
    const map = new Map<string, FieldDescriptor[]>();
    for (const field of fields) {
      const list = map.get(field.table) ?? [];
      list.push(field);
      map.set(field.table, list);
    }
    return map;
  }, [fields]);

  return (
    <div data-testid="data-panel" className="flex h-full flex-col">
      <div className="border-border border-b px-4 py-3">
        <p className="text-sm font-medium">Data</p>
        <p className="text-muted-foreground text-xs">
          Everything stays on this device.
        </p>
      </div>

      <div className="flex-1 overflow-auto p-3">
        {tables.length === 0 ? (
          <div className="text-muted-foreground flex flex-col items-center gap-2 px-4 py-10 text-center">
            <Database className="size-6 opacity-50" />
            <p className="text-xs">No data loaded yet.</p>
            <p className="text-xs opacity-70">
              Open a file or connect to a database to begin.
            </p>
          </div>
        ) : (
          <ul className="flex flex-col gap-1">
            {tables.map((table) => {
              const open = table === selected;
              return (
                <li key={table}>
                  <button
                    type="button"
                    onClick={() => {
                      setSelected(table);
                      onTableSelect(table);
                    }}
                    aria-expanded={open}
                    className={cn(
                      "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors",
                      open
                        ? "bg-accent text-accent-foreground"
                        : "hover:bg-accent/60",
                    )}
                  >
                    <Table2 className="size-3.5 shrink-0 opacity-60" />
                    <span className="flex-1 truncate font-medium">{table}</span>
                    <span className="text-muted-foreground tabular-nums">
                      {rowCounts[table] ?? 0}
                    </span>
                  </button>
                  {open ? (
                    <ul className="border-border mt-0.5 ml-4 border-l pl-2">
                      {(byTable.get(table) ?? []).map((field) => (
                        <li
                          key={field.name}
                          className="text-muted-foreground flex items-center gap-2 py-0.5 text-xs"
                        >
                          <span className="flex-1 truncate">{field.name}</span>
                          <span className="opacity-60">{field.type}</span>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
