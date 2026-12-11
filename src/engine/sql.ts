// Compiles a query plan into DuckDB SQL.
//
// The plan is the contract; this module is the only place that turns it into
// SQL. Identifiers are quoted, values are bound as parameters, and the SQL
// that comes out can be read by a human.
//
// Measures are compiled as scalar subqueries over the scope table, so a
// measure that references another measure composes without the caller
// needing to know the dependency order.

import type { PlanFilter, QueryPlan } from './resolver';
import { quoteIdentifier } from './resolver';

export interface CompiledQuery {
  /** The SQL text, with $1, $2, ... placeholders for parameters. */
  sql: string;
  /** The parameter values, in placeholder order. */
  params: unknown[];
}

/**
 * The names the result columns carry.
 *
 * A computed column has no name of its own in the result - DuckDB calls
 * `SUM("Amount")` something like `sum("Amount")` - so every selected
 * expression is given an alias. The alias is what the reader looks for, so
 * it has to be the same on both sides.
 */
export const GROUP_ALIAS_PREFIX = 'group_';
export const VALUE_ALIAS_PREFIX = 'value_';

/** Compiles a plan into SQL and its bound parameters. */
export function compilePlan(plan: QueryPlan): CompiledQuery {
  const params: unknown[] = [];
  const binds: string[] = [];

  const from = buildFrom(plan, params, binds);
  const where = buildWhere(plan.filters, params, binds);

  const groupExpressions = plan.groups.map((group) => group.expression);
  const valueExpressions = plan.values.map((value) => value.expression);

  const selectParts = [
    ...plan.groups.map(
      (group, index) =>
        `${group.expression} AS ${quoteIdentifier(`${GROUP_ALIAS_PREFIX}${index}`)}`,
    ),
    ...plan.values.map(
      (value, index) =>
        `${value.expression} AS ${quoteIdentifier(`${VALUE_ALIAS_PREFIX}${index}`)}`,
    ),
  ];
  const select =
    selectParts.length > 0 ? selectParts.join(', ') : quoteIdentifier(plan.baseTable) + '.*';

  const groupBy =
    groupExpressions.length > 0 ? ` GROUP BY ${groupExpressions.join(', ')}` : '';

  const orderBy =
    groupExpressions.length > 0
      ? ` ORDER BY ${groupExpressions.map((_, index) => index + 1).join(', ')}`
      : '';

  const sql = `SELECT ${select}\nFROM ${from}${where}${groupBy}${orderBy}`;
  return { sql, params };
}

/**
 * Builds the FROM clause: the base table plus the joins needed to reach the
 * fields and filters the plan uses.
 */
function buildFrom(plan: QueryPlan, params: unknown[], binds: string[]): string {
  let from = quoteIdentifier(plan.baseTable);

  for (const join of plan.joins) {
    from += `\n  LEFT JOIN ${quoteIdentifier(join.toTable)} ON ${quoteIdentifier(
      join.fromTable,
    )}.${quoteIdentifier(join.fromColumn)} = ${quoteIdentifier(join.toTable)}.${quoteIdentifier(
      join.toColumn,
    )}`;
  }

  void params;
  void binds;
  return from;
}

/** Builds the WHERE clause from the filters that reached the query. */
function buildWhere(
  filters: PlanFilter[],
  params: unknown[],
  binds: string[],
): string {
  const active = filters.filter((filter) => filter.appliedVia !== 'none');
  if (active.length === 0) return '';

  const clauses: string[] = [];
  for (const filter of active) {
    const column = `${quoteIdentifier(filter.table)}.${quoteIdentifier(filter.column)}`;

    if (filter.values.length === 0) {
      // An empty value set matches nothing. For "notIn" it matches
      // everything, so the clause is dropped.
      if (filter.operator === 'in') {
        clauses.push('1 = 0');
      }
      continue;
    }

    const placeholders = filter.values.map((value) => {
      const index = params.length + 1;
      params.push(value);
      binds.push(`$${index}`);
      return `$${index}`;
    });

    const operator = filter.operator === 'in' ? 'IN' : 'NOT IN';
    clauses.push(`${column} ${operator} (${placeholders.join(', ')})`);
  }

  if (clauses.length === 0) return '';
  return `\nWHERE ${clauses.join('\n  AND ')}`;
}
