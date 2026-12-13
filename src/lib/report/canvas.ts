// Where a visual sits on the canvas.
//
// The canvas is a grid. A visual covers the cells it spans, and a visual
// that covers another one hides it, so a place on the canvas is only free
// when every cell the visual would cover is free.
//
// These are the rules of the canvas, kept apart from the component that
// draws it, because they are rules about the report rather than about the
// screen.

import type { Model, ColumnType } from "@/src/engine/model";
import type { FieldDescriptor, VisualSpec } from "@/lib/visual/spec";
import { qualifiedName } from "@/lib/visual/spec";

/**
 * Puts the model back in step with the files that were read.
 *
 * The engine holds one table per name, and a file that is read under a name
 * the engine already holds replaces it. The model has to say the same
 * thing, or the model describes columns the engine no longer has: every
 * visual bound to one of them fails with a query error the reader cannot
 * act on.
 *
 * A table that is read again under its own name is therefore described by
 * the columns of the file that was read, and the relationships and the
 * calculated columns that mention columns that are gone are dropped with
 * it.
 */
export function reconcileModel(
  model: Model | null,
  loaded: { name: string; columns: { name: string; type: ColumnType }[] }[],
): Model {
  const existing = model?.tables ?? [];
  const names = new Set(loaded.map((table) => table.name));
  const kept = existing.filter((table) => !names.has(table.name));
  const replaced = loaded.map((table) => ({
    name: table.name,
    columns: table.columns.map((column) => ({ name: column.name, type: column.type })),
  }));
  const tables = [...kept, ...replaced];
  const columnsOf = new Map(
    tables.map((table) => [
      table.name,
      new Set(table.columns.map((column) => column.name)),
    ]),
  );
  const hasColumn = (table: string, column: string): boolean =>
    columnsOf.get(table)?.has(column) === true;
  return {
    tables,
    relationships: (model?.relationships ?? []).filter(
      (relationship) =>
        hasColumn(relationship.fromTable, relationship.fromColumn) &&
        hasColumn(relationship.toTable, relationship.toColumn),
    ),
    measures: model?.measures ?? [],
    calculatedColumns: (model?.calculatedColumns ?? []).filter((column) =>
      hasColumn(column.table, column.name),
    ),
  };
}

/**
 * Finds the bindings that point at a field the model no longer holds.
 *
 * A visual bound to a column that has gone reads nothing, and the engine
 * says so in its own words. The binding is let go here instead, so that the
 * visual shows an empty frame the reader can fill again rather than a
 * query error.
 */
export function bindingsWithout(
  spec: VisualSpec,
  fields: FieldDescriptor[],
): VisualSpec["bindings"] {
  const known = new Set(fields.map((field) => qualifiedName(field)));
  return spec.bindings.filter((binding) => known.has(binding.field));
}
