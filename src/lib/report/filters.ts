// The filters of a report.
//
// A filter names a column and the values to keep in it. The filters of a
// report are held apart from the model, because they belong to the report:
// the model says how the tables relate, and the filter says what the reader
// is looking at right now.
//
// The engine already knows how to carry a filter through a relationship and
// how to refuse one that the relationship's direction blocks. This file
// only holds the filters themselves and the small amount of bookkeeping
// around them.

import type { FilterCondition, FilterContext } from "@/src/engine/resolver";

export type { FilterCondition, FilterContext };

/** A filter, identified by the column it applies to. */
export interface ReportFilter {
  table: string;
  column: string;
  operator: "in" | "notIn";
  values: FilterValue[];
}

export type FilterValue = string | number | boolean | null;

/** The key a filter is stored under: one filter per column. */
export function filterKey(table: string, column: string): string {
  return `${table}.${column}`;
}

/** Whether two filters are the same filter with the same values. */
export function sameFilter(left: ReportFilter, right: ReportFilter): boolean {
  return (
    left.table === right.table &&
    left.column === right.column &&
    left.operator === right.operator &&
    left.values.length === right.values.length &&
    left.values.every((value, index) => sameValue(value, right.values[index]))
  );
}

function sameValue(left: FilterValue, right: FilterValue): boolean {
  return left === right;
}

/**
 * The filters as the engine wants them.
 *
 * A filter with no values is not passed on: an empty "in" matches nothing,
 * which reads as an empty report rather than as a filter the reader has set
 * and then emptied.
 */
export function toFilterContext(filters: ReportFilter[]): FilterContext {
  return {
    filters: filters
      .filter((filter) => filter.values.length > 0)
      .map((filter) => ({
        table: filter.table,
        column: filter.column,
        operator: filter.operator,
        values: filter.values,
      })),
  };
}

/**
 * Adds a value to a filter, or takes it away.
 *
 * The filter is found by its column, so a column can only be filtered once.
 * A filter that ends up with no values is removed rather than kept, so the
 * report holds no filter the reader cannot see.
 */
export function toggleValue(
  filters: ReportFilter[],
  table: string,
  column: string,
  value: FilterValue,
): ReportFilter[] {
  const key = filterKey(table, column);
  const existing = filters.find(
    (filter) => filterKey(filter.table, filter.column) === key,
  );
  const others = filters.filter(
    (filter) => filterKey(filter.table, filter.column) !== key,
  );
  if (!existing) {
    return [...others, { table, column, operator: "in", values: [value] }];
  }
  const held = existing.values.some((heldValue) => sameValue(heldValue, value));
  const values = held
    ? existing.values.filter((heldValue) => !sameValue(heldValue, value))
    : [...existing.values, value];
  if (values.length === 0) return others;
  return [...others, { ...existing, values }];
}

/** Whether a value is held by the filter on a column. */
export function holdsValue(
  filters: ReportFilter[],
  table: string,
  column: string,
  value: FilterValue,
): boolean {
  const key = filterKey(table, column);
  const existing = filters.find(
    (filter) => filterKey(filter.table, filter.column) === key,
  );
  if (!existing) return false;
  return existing.values.some((heldValue) => sameValue(heldValue, value));
}

/** Removes the filter on a column, if there is one. */
export function clearFilter(
  filters: ReportFilter[],
  table: string,
  column: string,
): ReportFilter[] {
  const key = filterKey(table, column);
  return filters.filter(
    (filter) => filterKey(filter.table, filter.column) !== key,
  );
}
