"use client";

// The relationship editor.
//
// A relationship says that the rows of one table point at the rows of
// another. It is what makes a filter travel from one table to another, so
// the direction it can travel is part of the relationship rather than a
// separate thing.

import * as React from "react";
import { useState } from "react";
import { Link2, Plus, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import type { Column, Relationship } from "@/src/engine/model";

export interface RelationshipEditorProps {
  /** The tables of the model, and their columns. */
  columns: Map<string, Map<string, Column>>;
  /** Called with the relationship to add. */
  onAdd: (relationship: Relationship) => void;
}

export function RelationshipEditor({ columns, onAdd }: RelationshipEditorProps) {
  const [open, setOpen] = useState(false);
  const [fromTable, setFromTable] = useState("");
  const [fromColumn, setFromColumn] = useState("");
  const [toTable, setToTable] = useState("");
  const [toColumn, setToColumn] = useState("");
  const [crossFilter, setCrossFilter] = useState<"single" | "both">("single");

  const tables = [...columns.keys()];
  const fromColumns = [...(columns.get(fromTable)?.keys() ?? [])];
  const toColumns = [...(columns.get(toTable)?.keys() ?? [])];

  // A relationship needs two tables, two columns, and the columns must not
  // be the same one on both sides.
  const ready =
    fromTable !== "" &&
    toTable !== "" &&
    fromTable !== toTable &&
    fromColumn !== "" &&
    toColumn !== "" &&
    !(fromTable === fromColumn && toTable === toColumn);

  const submit = () => {
    if (!ready) return;
    onAdd({
      name: `${fromTable}-${toTable}`,
      fromTable,
      fromColumn,
      toTable,
      toColumn,
      cardinality: "many-to-one",
      crossFilter,
    });
    setFromTable("");
    setFromColumn("");
    setToTable("");
    setToColumn("");
    setOpen(false);
  };

  if (!open) {
    return (
      <Button
        data-testid="new-relationship"
        variant="outline"
        size="sm"
        className="w-full"
        disabled={tables.length < 2}
        onClick={() => setOpen(true)}
      >
        <Plus />
        New relationship
      </Button>
    );
  }

  return (
    <div
      data-testid="relationship-editor"
      className="border-border flex flex-col gap-2 rounded-md border p-2.5"
    >
      <div className="flex items-center justify-between">
        <p className="text-xs font-medium">New relationship</p>
        <button
          type="button"
          data-testid="close-relationship-editor"
          aria-label="Close the relationship editor"
          onClick={() => setOpen(false)}
          className="text-muted-foreground hover:text-foreground"
        >
          <X className="size-3.5" />
        </button>
      </div>

      <p className="text-muted-foreground flex items-center gap-1 text-xs">
        <Link2 className="size-3" />
        The rows of the first table point at the rows of the second.
      </p>

      <select
        data-testid="relationship-from-table"
        value={fromTable}
        onChange={(event) => {
          setFromTable(event.target.value);
          setFromColumn("");
        }}
        className="border-input bg-background focus-visible:ring-ring h-8 w-full rounded-md border px-2 text-xs focus-visible:ring-2 focus-visible:outline-none"
        aria-label="The table with many rows"
      >
        <option value="">From table</option>
        {tables.map((table) => (
          <option key={table} value={table}>
            {table}
          </option>
        ))}
      </select>

      <select
        data-testid="relationship-from-column"
        value={fromColumn}
        onChange={(event) => setFromColumn(event.target.value)}
        disabled={fromTable === ""}
        className="border-input bg-background focus-visible:ring-ring h-8 w-full rounded-md border px-2 text-xs focus-visible:ring-2 focus-visible:outline-none disabled:opacity-50"
        aria-label="The column that points at the other table"
      >
        <option value="">From column</option>
        {fromColumns.map((column) => (
          <option key={column} value={column}>
            {column}
          </option>
        ))}
      </select>

      <select
        data-testid="relationship-to-table"
        value={toTable}
        onChange={(event) => {
          setToTable(event.target.value);
          setToColumn("");
        }}
        className="border-input bg-background focus-visible:ring-ring h-8 w-full rounded-md border px-2 text-xs focus-visible:ring-2 focus-visible:outline-none"
        aria-label="The table with one row per key"
      >
        <option value="">To table</option>
        {tables.map((table) => (
          <option key={table} value={table}>
            {table}
          </option>
        ))}
      </select>

      <select
        data-testid="relationship-to-column"
        value={toColumn}
        onChange={(event) => setToColumn(event.target.value)}
        disabled={toTable === ""}
        className="border-input bg-background focus-visible:ring-ring h-8 w-full rounded-md border px-2 text-xs focus-visible:ring-2 focus-visible:outline-none disabled:opacity-50"
        aria-label="The column that is pointed at"
      >
        <option value="">To column</option>
        {toColumns.map((column) => (
          <option key={column} value={column}>
            {column}
          </option>
        ))}
      </select>

      <select
        data-testid="relationship-cross-filter"
        value={crossFilter}
        onChange={(event) =>
          setCrossFilter(event.target.value === "both" ? "both" : "single")
        }
        className="border-input bg-background focus-visible:ring-ring h-8 w-full rounded-md border px-2 text-xs focus-visible:ring-2 focus-visible:outline-none"
        aria-label="Which way a filter travels"
      >
        <option value="single">Filter travels from the one side only</option>
        <option value="both">Filter travels in both directions</option>
      </select>

      <Button
        data-testid="save-relationship"
        size="sm"
        disabled={!ready}
        onClick={submit}
      >
        Add relationship
      </Button>
    </div>
  );
}
