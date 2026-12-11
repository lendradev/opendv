"use client";

// Running a visual.
//
// This is the path the whole project is built around: a visual names fields,
// the resolver turns that into a query plan, the plan is executed by the
// engine, and the result comes back as the shape a chart draws.
//
// The visual itself never sees a table, a column, or a row. It only ever
// receives categories and values.

import type { Model } from "@/src/engine/model";
import {
  EMPTY_FILTER_CONTEXT,
  resolveQueryPlan,
  type FilterContext,
} from "@/src/engine/resolver";
import {
  GROUP_ALIAS_PREFIX,
  VALUE_ALIAS_PREFIX,
} from "@/src/engine/sql";
import type { VisualData, VisualSpec } from "@/lib/visual/spec";
import type { EngineHandle, EngineRow } from "@/lib/engine/client";

/**
 * Runs a visual and returns what it should draw.
 *
 * The rows come back keyed by the plan's expressions, so the categories and
 * the values are found by position rather than by name: the plan knows the
 * order, and the visual only knows the order.
 */
export async function runVisual(
  handle: EngineHandle,
  model: Model,
  spec: VisualSpec,
  baseTable: string,
  filterContext: FilterContext = EMPTY_FILTER_CONTEXT,
): Promise<VisualData> {
  const plan = resolveQueryPlan({ model, spec, baseTable, filterContext });

  const groupCount = plan.groups.length;
  const valueCount = plan.values.length;

  const rows = await handle.query(plan);

  const categories: string[] = [];
  const series = plan.values.map((value) => ({
    name: value.field.name,
    values: [] as (number | null)[],
  }));

  for (const row of rows) {
    const keys = plan.groups.map(
      (_group, index) => formatKey(row[`${GROUP_ALIAS_PREFIX}${index}`]),
    );
    categories.push(keys.join(" · "));
    plan.values.forEach((_value, index) => {
      series[index].values.push(toNumber(row[`${VALUE_ALIAS_PREFIX}${index}`]));
    });
  }

  // A visual with no value slot still has to produce something to draw.
  if (valueCount === 0 && groupCount > 0) {
    series.push({
      name: "Rows",
      values: rows.map(() => 1),
    });
  }

  return { categories, series };
}

function formatKey(value: unknown): string {  if (value === null || value === undefined) return "(blank)";
  if (typeof value === 'number') {
    return Number.isInteger(value) ? String(value) : value.toFixed(2);
  }
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

function toNumber(value: unknown): number | null {
  if (typeof value === 'number') return value;
  if (typeof value === 'bigint') return Number(value);
  if (typeof value === 'string') {
    const number = Number(value);
    return Number.isNaN(number) ? null : number;
  }
  return null;
}