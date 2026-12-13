// A visual specification.
//
// A visual is data, not a component instance. It names the kind of chart and
// which fields fill which slots. The renderer reads the spec and produces
// pixels; it never learns what the data means.
//
// This is the seam that lets the model, the report, and the canvas be
// replaced independently.

/**
 * The role a binding plays inside a visual.
 *
 * The vocabulary is the one the resolver knows, so a spec that uses it can
 * be handed to the resolver without a translation step.
 */
export type SlotRole =
  | "axis"
  | "value"
  | "series"
  | "legend"
  | "filter"
  | "tooltip"
  | "detail";

export interface SlotBinding {
  /** The slot name, e.g. "x", "y", "series". */
  slot: string;
  role: SlotRole;
  /** A measure name, or a column name, optionally "Table.Column". */
  field: string;
  /**
   * How the field is aggregated, when the visual asks for something other
   * than the default of the role.
   */
  aggregation?: "none" | "sum" | "count" | "countRows" | "min" | "max" | "avg" | "distinctCount";
}

export interface VisualSpec {
  /** The kind of visual, e.g. "bar", "line", "table". */
  type: string;
  bindings: SlotBinding[];
  /** The title shown above the visual. */
  title?: string;
}

/** A field the user can bind to a slot. */
export interface FieldDescriptor {
  /** The name as it appears in the model. */
  name: string;
  /** The table it lives in. */
  table: string;
  kind: "measure" | "column";
  /** The type of the values. */
  type: string;
}

/**
 * The name a field is bound by.
 *
 * Two tables may hold a column of the same name, and then the bare name
 * does not say which one is meant. A column is therefore named by its table
 * as well. A measure is named by itself: a measure is not a column of a
 * table, and the engine knows a measure by its own name.
 */
export function qualifiedName(field: FieldDescriptor): string {
  return field.kind === "measure" ? field.name : `${field.table}.${field.name}`;
}

/** The result of running a visual's plan. */
export interface VisualData {
  /** The group keys, in order. */
  categories: string[];
  /** One value list per series. */
  series: { name: string; values: (number | null)[] }[];
}

/** The state a visual region can be in. */
export type VisualState =
  | { kind: "empty"; message: string }
  | { kind: "loading"; message: string }
  | { kind: "error"; message: string }
  | { kind: "ready"; data: VisualData };
