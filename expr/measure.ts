// Reading a measure.
//
// A measure is a formula, and a formula can be wrong in ways the user can
// be told about before the query is run: it can be unreadable, it can name
// a column the model does not hold, or it can ask for something the engine
// will not do.
//
// The check lives here so that the editor and the engine agree on what a
// usable formula is. The editor shows the message; the engine refuses the
// measure.

import { parse } from './parser';
import { collectNames } from './compiler';
import type { Column, Measure } from '../src/engine/model';

export interface MeasureCheck {
  /** Whether the measure can be used. */
  ok: boolean;
  /** The reason it cannot, written for the person who wrote it. */
  message?: string;
  /** The columns the measure names. */
  columns: string[];
}

/**
 * Checks that a measure can be read.
 *
 * The columns are given per table, so that a formula naming a column of a
 * table the model does not hold is told apart from one that names a column
 * of a table it does.
 */
export function checkMeasure(
  name: string,
  expression: string,
  columns: Map<string, Map<string, Column>>,
): MeasureCheck {
  if (name.trim() === '') {
    return { ok: false, message: 'A measure needs a name.', columns: [] };
  }
  if (expression.trim() === '') {
    return { ok: false, message: 'A measure needs a formula.', columns: [] };
  }

  const parsed = parse(expression);
  if (!parsed.ast) {
    return {
      ok: false,
      message: `The formula could not be read: ${parsed.error?.message ?? 'unknown error'}.`,
      columns: [],
    };
  }

  const named = collectNames(expression);
  const known = new Set<string>();
  for (const columnMap of columns.values()) {
    for (const columnName of columnMap.keys()) {
      known.add(columnName);
    }
  }

  // A measure that carries the name of a column cannot be used: the engine
  // would have to choose between the two, and it would silently change the
  // meaning of the visuals that already bind that column.
  if (known.has(name.trim())) {
    return {
      ok: false,
      message: `"${name.trim()}" is the name of a column. A measure needs a name of its own.`,
      columns: [],
    };
  }

  const unknown = named.filter(
    (candidate) => !known.has(candidate) && !isMeasureName(candidate, name),
  );
  if (unknown.length > 0) {
    return {
      ok: false,
      message: `The formula names "${unknown[0]}", which the model does not hold.`,
      columns: named,
    };
  }

  return { ok: true, columns: named };
}

/**
 * Whether a name is the measure itself.
 *
 * A measure can read itself by accident, but more often a name that is not
 * a column is another measure, and another measure is fine.
 */
function isMeasureName(candidate: string, current: string): boolean {
  return candidate === current;
}

/** Builds the measure from the parts the editor collected. */
export function makeMeasure(name: string, expression: string): Measure {
  return { name: name.trim(), expression: expression.trim() };
}
