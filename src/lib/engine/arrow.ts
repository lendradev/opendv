// Reading Arrow values as plain JavaScript.
//
// The engine speaks Arrow. A chart does not: it wants a number, a string,
// or nothing at all. This module is the place where the two meet, so that
// nothing above it has to know that Arrow exists.

/** The shape of an Arrow table, as far as this module is concerned. */
export interface ArrowTable {
  numRows: number;
  schema: { fields: ArrowField[] };
  get(index: number): unknown;
}

/** One column of an Arrow schema. */
export interface ArrowField {
  name: string;
  type: { typeId: number; scale?: number };
}

/** The Arrow type id of a decimal. */
const ARROW_DECIMAL = 7;

/** The marker the Arrow big numbers carry. */
const ARROW_BIG_NUMBER = Symbol.for('isArrowBigNum');

/** Turns an Arrow table into plain objects. */
export function tableToRows(table: ArrowTable): Record<string, unknown>[] {
  const fields = table.schema.fields;
  const rows: Record<string, unknown>[] = [];
  for (let index = 0; index < table.numRows; index += 1) {
    const row = table.get(index) as Record<string, unknown> | undefined;
    const result: Record<string, unknown> = {};
    for (const field of fields) {
      result[field.name] = plainValue(row?.[field.name], field);
    }
    rows.push(result);
  }
  return rows;
}

/**
 * Turns one Arrow value into a plain JavaScript value.
 *
 * A sum over whole numbers comes back as a 128-bit decimal, because that is
 * how the engine keeps a sum from overflowing. The decimal is an object
 * rather than a number, so a chart that is handed it directly draws nothing
 * at all. The value is therefore read as a number here, at the edge, where
 * the Arrow types still exist and nothing else has to know about them.
 */
export function plainValue(value: unknown, field: ArrowField): unknown {
  if (value === null || value === undefined) return null;

  if (typeof value === 'object' && ARROW_BIG_NUMBER in value) {
    const big = value as { valueOf(scale?: number): number };
    // A decimal carries the number of decimal places, and its digits are
    // stored unscaled. A big integer of another kind has no scale to apply.
    const scale =
      field.type.typeId === ARROW_DECIMAL ? (field.type.scale ?? 0) : undefined;
    try {
      return scale === undefined ? big.valueOf() : big.valueOf(scale);
    } catch {
      // The value is larger than a number can hold exactly. There is no
      // honest way to draw it, so it is left out rather than shown as a
      // rounded figure that reads as a different number.
      return null;
    }
  }

  if (typeof value === 'bigint') return Number(value);

  return value;
}
