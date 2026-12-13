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

/** The number of columns on the canvas grid. */
export const GRID_COLUMNS = 6;

/** What a visual needs to know about the canvas to sit on it. */
export interface Placement {
  column: number;
  row: number;
  width: number;
  height: number;
}

/**
 * Finds a place on the grid where a visual does not cover another one.
 *
 * The place has to be free for the whole of the visual, not for one cell
 * of it: a visual that starts where another one ends still covers it, and
 * the chart underneath cannot be read.
 *
 * The first free place is used, so the canvas fills up in the order the
 * visuals were added.
 */
export function nextFreeSpot(
  visuals: Placement[],
  width: number,
  height: number,
): { column: number; row: number } {
  const taken = new Set<string>();
  for (const visual of visuals) {
    for (let column = visual.column; column < visual.column + visual.width; column += 1) {
      for (let row = visual.row; row < visual.row + visual.height; row += 1) {
        taken.add(`${column}:${row}`);
      }
    }
  }
  for (let row = 1; row < 100; row += 1) {
    for (let column = 1; column + width - 1 <= GRID_COLUMNS; column += 1) {
      let free = true;
      for (let offset = 0; offset < width && free; offset += 1) {
        for (let line = 0; line < height; line += 1) {
          if (taken.has(`${column + offset}:${row + line}`)) {
            free = false;
            break;
          }
        }
      }
      if (free) return { column, row };
    }
  }
  return { column: 1, row: 1 };
}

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
