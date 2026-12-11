// The slot resolver.
//
// A visual spec is a set of slot bindings. Each binding names a field, and
// the SLOT ROLE decides what the field is used for: an axis field groups, a
// value field aggregates, a series field partitions. The resolver reads the
// model, resolves each binding to a column, applies the aggregation implied
// by the role and by whether the field is a measure or a plain column,
// traverses relationships when the field is not in the base table, applies the
// filter context, and produces a QUERY PLAN - a serialisable, inspectable
// object, not a SQL string.
//
// The role-to-operation mapping is table-driven (SLOT_ROLE_OPERATIONS), not
// scattered through the code.

import type {
  CalculatedColumn,
  Column,
  ColumnType,
  Measure,
  Model,
  Relationship,
  Table,
} from './model';
import { compileFormula, collectNames, CompileError } from '../../expr/compiler';
import { parse } from '../../expr/parser';

/** The role a binding plays inside a visual. */
export type SlotRole =
  | 'axis'
  | 'value'
  | 'series'
  | 'legend'
  | 'filter'
  | 'tooltip'
  | 'detail';

export const SLOT_ROLES: readonly SlotRole[] = [
  'axis',
  'value',
  'series',
  'legend',
  'filter',
  'tooltip',
  'detail',
];

/** How a field is aggregated in a given slot role. */
export type Aggregation =
  | 'none'
  | 'sum'
  | 'count'
  | 'countRows'
  | 'min'
  | 'max'
  | 'avg'
  | 'distinctCount';

export interface SlotBinding {
  /** The slot name, e.g. "x", "y", "series". */
  slot: string;
  role: SlotRole;
  /** The field name: a measure name, or a column name, optionally "Table.Column". */
  field: string;
  /** An explicit aggregation override, when the visual asks for one. */
  aggregation?: Aggregation;
}

export interface VisualSpec {
  /** The visual kind, e.g. "bar", "line", "table". */
  type: string;
  bindings: SlotBinding[];
}

/** A filter applied to a table column. */
export interface FilterCondition {
  table: string;
  column: string;
  /** The values to include. An empty set matches nothing. */
  values: FilterValue[];
  /** "in" keeps the listed values, "notIn" excludes them. */
  operator: 'in' | 'notIn';
}

export type FilterValue = string | number | boolean | null;

export interface FilterContext {
  /** Filters keyed by table name. */
  filters: FilterCondition[];
}

export const EMPTY_FILTER_CONTEXT: FilterContext = { filters: [] };

/** Where a resolved field came from. */
export type FieldOrigin =
  | { kind: 'column'; table: string; column: string }
  | { kind: 'measure'; name: string }
  | { kind: 'calculatedColumn'; table: string; column: string };

export interface ResolvedField {
  /** The name as written in the binding. */
  name: string;
  origin: FieldOrigin;
  /** The table the field physically lives in. */
  table: string;
  /** The physical column, when the field is a column. */
  column?: string;
  /** The type of the field. */
  type: ColumnType;
  /** The aggregation applied to the field in this slot. */
  aggregation: Aggregation;
  /**
   * The path of relationships walked to reach the field from the base table.
   * Empty when the field is in the base table.
   */
  path: RelationshipPathStep[];
}

export interface RelationshipPathStep {
  relationship: string;
  fromTable: string;
  toTable: string;
  fromColumn: string;
  toColumn: string;
  /**
   * True when a filter on the table this step leaves reaches the table this
   * step arrives at.
   *
   * A join can be walked in either direction. A filter cannot: it travels
   * from the one side to the many side always, and from the many side to the
   * one side only when the relationship says so.
   */
  filteredFrom: boolean;
}

export interface PlanGroup {
  field: ResolvedField;
  /** The SQL expression that produces the group key. */
  expression: string;
}

export interface PlanValue {
  field: ResolvedField;
  /** The SQL expression that produces the aggregate. */
  expression: string;
}

export interface PlanFilter {
  table: string;
  column: string;
  operator: 'in' | 'notIn';
  values: FilterValue[];
  /** How the filter reaches the query, given the relationship directions. */
  appliedVia: 'direct' | 'relationship' | 'none';
  /** The relationship that carried the filter into the query. */
  relationship?: string;
  /** Every relationship the filter travelled through, in order. */
  path?: string[];
  /** True when the filter could not reach the query because the direction blocks it. */
  blocked?: boolean;
}

export interface QueryPlan {
  /** The table the query groups by. */
  baseTable: string;
  groups: PlanGroup[];
  values: PlanValue[];
  filters: PlanFilter[];
  /** Every table the query touches, with the join conditions. */
  joins: PlanJoin[];
  /** Human-readable notes about decisions the resolver made. */
  notes: string[];
}

export interface PlanJoin {
  relationship: string;
  fromTable: string;
  fromColumn: string;
  toTable: string;
  toColumn: string;
  /** "left" keeps rows of the base table that have no match. */
  joinType: 'left';
}

/**
 * The role-to-operation table. This is the single place where a slot role
 * decides what happens to a field.
 */
export const SLOT_ROLE_OPERATIONS: Record<
  SlotRole,
  {
    /** Whether the field is grouped by. */
    groups: boolean;
    /** Whether the field is aggregated and reported as a value. */
    aggregates: boolean;
    /** The aggregation used for a plain (non-measure) column in this role. */
    defaultAggregation: Aggregation;
    /** Whether the field may carry a filter. */
    filters: boolean;
  }
> = {
  axis: { groups: true, aggregates: false, defaultAggregation: 'none', filters: false },
  series: { groups: true, aggregates: false, defaultAggregation: 'none', filters: false },
  legend: { groups: true, aggregates: false, defaultAggregation: 'none', filters: false },
  detail: { groups: true, aggregates: false, defaultAggregation: 'none', filters: false },
  value: { groups: false, aggregates: true, defaultAggregation: 'sum', filters: false },
  filter: { groups: false, aggregates: false, defaultAggregation: 'none', filters: true },
  tooltip: { groups: false, aggregates: false, defaultAggregation: 'none', filters: false },
};

export class ResolverError extends Error {
  readonly code:
    | 'UNKNOWN_FIELD'
    | 'AMBIGUOUS_FIELD'
    | 'UNKNOWN_TABLE'
    | 'NO_BASE_TABLE'
    | 'UNREACHABLE_FIELD'
    | 'INVALID_MEASURE'
    | 'INVALID_FILTER';

  constructor(
    code: ResolverError['code'],
    message: string,
  ) {
    super(message);
    this.name = 'ResolverError';
    this.code = code;
  }
}

interface ModelIndex {
  tables: Map<string, Table>;
  columns: Map<string, Map<string, Column>>;
  measures: Map<string, Measure>;
  calculatedColumns: Map<string, CalculatedColumn>;
  relationships: Relationship[];
}

export function indexModel(model: Model): ModelIndex {
  const tables = new Map<string, Table>();
  const columns = new Map<string, Map<string, Column>>();
  const measures = new Map<string, Measure>();
  const calculatedColumns = new Map<string, CalculatedColumn>();

  for (const table of model.tables) {
    tables.set(table.name, table);
    const columnMap = new Map<string, Column>();
    for (const column of table.columns) {
      columnMap.set(column.name, column);
    }
    columns.set(table.name, columnMap);
  }
  for (const measure of model.measures) {
    measures.set(measure.name, measure);
  }
  for (const column of model.calculatedColumns) {
    calculatedColumns.set(`${column.table}.${column.name}`, column);
  }

  return { tables, columns, measures, calculatedColumns, relationships: model.relationships };
}

export interface ResolveOptions {
  model: Model;
  spec: VisualSpec;
  filterContext?: FilterContext;
  /**
   * The table the visual reads from. When absent, the resolver infers it from
   * the bindings: the table that every grouped field can be reached from.
   */
  baseTable?: string;
}

/**
 * Resolves a visual spec plus a filter context into a query plan.
 *
 * Preconditions: the model is internally consistent (validated by
 * validateProject). Postconditions: the plan names a base table, and every
 * field in the plan is reachable from that table.
 */
export function resolveQueryPlan(options: ResolveOptions): QueryPlan {
  const { model, spec, filterContext = EMPTY_FILTER_CONTEXT } = options;
  const index = indexModel(model);
  const notes: string[] = [];

  // Every binding is checked against the model first, so an unknown field is
  // reported as such rather than as a failure to infer the base table.
  for (const binding of spec.bindings) {
    if (!index.measures.has(binding.field) && !fieldExists(index, binding.field)) {
      throw new ResolverError(
        'UNKNOWN_FIELD',
        `Field "${binding.field}" does not exist in the model.`,
      );
    }
    // A measure is read as early as possible, so that a formula that cannot
    // be read is reported as such rather than as a failure further down.
    if (index.measures.has(binding.field)) {
      compileMeasureToSql(index.measures.get(binding.field)!, index, '');
    }
  }

  const baseTable = options.baseTable ?? inferBaseTable(index, spec, notes);
  if (!index.tables.has(baseTable)) {
    throw new ResolverError(
      'UNKNOWN_TABLE',
      `Base table "${baseTable}" does not exist in the model.`,
    );
  }

  const groups: PlanGroup[] = [];
  const values: PlanValue[] = [];
  const joins = new Map<string, PlanJoin>();
  const joinPaths = new Map<string, RelationshipPathStep[]>();

  for (const binding of spec.bindings) {
    const operation = SLOT_ROLE_OPERATIONS[binding.role];
    if (!operation) {
      throw new ResolverError(
        'UNKNOWN_FIELD',
        `Unknown slot role "${binding.role}" on slot "${binding.slot}".`,
      );
    }

    const resolved = resolveField(index, baseTable, binding.field, notes);

    // The slot role decides the default aggregation. A binding may override
    // it, and a measure keeps its own aggregation.
    if (resolved.origin.kind !== 'measure' && resolved.aggregation === 'none') {
      resolved.aggregation = binding.aggregation ?? operation.defaultAggregation;
    }

    // Record the joins needed to reach the field.
    for (const step of resolved.path) {
      if (!joins.has(step.relationship)) {
        joins.set(step.relationship, {
          relationship: step.relationship,
          fromTable: step.fromTable,
          fromColumn: step.fromColumn,
          toTable: step.toTable,
          toColumn: step.toColumn,
          joinType: 'left',
        });
      }
    }
    if (resolved.path.length > 0) {
      joinPaths.set(resolved.table, resolved.path);
    }

    if (operation.groups) {
      groups.push({
        field: resolved,
        expression: quoteIdentifier(resolved.column ?? resolved.name),
      });
    } else if (operation.aggregates) {
      values.push({
        field: resolved,
        expression: aggregateExpression(resolved, index),
      });
    }
  }

  const filters = resolveFilters(index, baseTable, filterContext, notes, joinPaths, joins);

  return {
    baseTable,
    groups,
    values,
    filters,
    joins: [...joins.values()],
    notes,
  };
}

/** Resolves one field name against the model, walking relationships if needed. */
function resolveField(
  index: ModelIndex,
  baseTable: string,
  fieldName: string,
  notes: string[],
): ResolvedField {
  const parts = fieldName.split('.');
  const bareName = parts.length > 1 ? parts[parts.length - 1] : parts[0];
  const tableHint = parts.length > 1 ? parts[parts.length - 2] : undefined;

  // A measure is matched by its exact name, and never by a column name.
  if (parts.length === 1 && index.measures.has(bareName)) {
    const measure = index.measures.get(bareName)!;
    const homeTable = inferMeasureHomeTable(index, measure, notes);
    const path = homeTable === '' ? [] : findPath(index, baseTable, homeTable);
    if (path === null) {
      throw new ResolverError(
        'UNREACHABLE_FIELD',
        `Measure "${fieldName}" reads from table "${homeTable}", which is not reachable from "${baseTable}".`,
      );
    }
    return {
      name: fieldName,
      origin: { kind: 'measure', name: bareName },
      table: homeTable,
      type: 'number',
      aggregation: 'none',
      path,
    };
  }

  // A column, optionally qualified by its table.
  const candidates: { table: string; column: Column }[] = [];
  if (tableHint) {
    const columnMap = index.columns.get(tableHint);
    const column = columnMap?.get(bareName);
    if (column) {
      candidates.push({ table: tableHint, column });
    }
  } else {
    for (const [tableName, columnMap] of index.columns) {
      const column = columnMap.get(bareName);
      if (column) candidates.push({ table: tableName, column });
    }
  }

  // A calculated column is a column of its table with an expression.
  const calculated = candidates.length
    ? index.calculatedColumns.get(`${candidates[0].table}.${candidates[0].column.name}`)
    : undefined;

  if (candidates.length === 0) {
    throw new ResolverError(
      'UNKNOWN_FIELD',
      `Field "${fieldName}" does not exist in the model.`,
    );
  }

  if (candidates.length > 1) {
    const reachable = candidates.filter(
      (candidate) => findPath(index, baseTable, candidate.table) !== null,
    );
    if (reachable.length === 0) {
      throw new ResolverError(
        'UNREACHABLE_FIELD',
        `Field "${fieldName}" exists, but no table containing it is reachable from "${baseTable}".`,
      );
    }
    if (reachable.length > 1) {
      throw new ResolverError(
        'AMBIGUOUS_FIELD',
        `Field "${fieldName}" exists in more than one table (${reachable
          .map((candidate) => candidate.table)
          .join(', ')}). Qualify it with its table name.`,
      );
    }
    candidates.length = 0;
    candidates.push(reachable[0]);
  }

  const chosen = candidates[0];
  const path = findPath(index, baseTable, chosen.table);
  if (path === null) {
    throw new ResolverError(
      'UNREACHABLE_FIELD',
      `Field "${fieldName}" lives in table "${chosen.table}", which is not reachable from "${baseTable}".`,
    );
  }

  if (path.length > 0) {
    notes.push(
      `Field "${fieldName}" was reached from "${baseTable}" through ${
        path.length
      } relationship(s): ${path.map((step) => step.relationship).join(' -> ')}.`,
    );
  }

  return {
    name: fieldName,
    origin: calculated
      ? { kind: 'calculatedColumn', table: chosen.table, column: chosen.column.name }
      : { kind: 'column', table: chosen.table, column: chosen.column.name },
    table: chosen.table,
    column: chosen.column.name,
    type: chosen.column.type,
    aggregation: 'none',
    path,
  };
}

/**
 * Finds the relationship path from one table to another.
 *
 * The path is a join path: a relationship connects two tables whichever way
 * it is walked, because a join can go in both directions. Whether a filter
 * may travel along the path is a separate question, answered by
 * `findFilterPath`.
 */
function findPath(
  index: ModelIndex,
  fromTable: string,
  toTable: string,
): RelationshipPathStep[] | null {
  if (fromTable === toTable) return [];

  const queue: { table: string; path: RelationshipPathStep[] }[] = [
    { table: fromTable, path: [] },
  ];
  const seen = new Set<string>([fromTable]);

  while (queue.length > 0) {
    const current = queue.shift()!;
    for (const relationship of index.relationships) {
      // Walk from the many side to the one side.
      if (relationship.fromTable === current.table) {
        const step: RelationshipPathStep = {
          relationship: relationship.name,
          fromTable: relationship.fromTable,
          toTable: relationship.toTable,
          fromColumn: relationship.fromColumn,
          toColumn: relationship.toColumn,
          // A filter on the one side reaches the many side.
          filteredFrom: true,
        };
        if (relationship.toTable === toTable) {
          return [...current.path, step];
        }
        if (!seen.has(relationship.toTable)) {
          seen.add(relationship.toTable);
          queue.push({ table: relationship.toTable, path: [...current.path, step] });
        }
      }

      // Walk from the one side to the many side. The join is possible either
      // way; only the filter direction is restricted.
      if (relationship.toTable === current.table) {
        const step: RelationshipPathStep = {
          relationship: relationship.name,
          fromTable: relationship.toTable,
          toTable: relationship.fromTable,
          fromColumn: relationship.toColumn,
          toColumn: relationship.fromColumn,
          // A filter on the many side reaches the one side only when the
          // relationship says so.
          filteredFrom: relationship.crossFilter === 'both',
        };
        if (relationship.fromTable === toTable) {
          return [...current.path, step];
        }
        if (!seen.has(relationship.fromTable)) {
          seen.add(relationship.fromTable);
          queue.push({ table: relationship.fromTable, path: [...current.path, step] });
        }
      }
    }
  }

  return null;
}

/**
 * Finds a path along which a filter may travel.
 *
 * A filter on the one side of a relationship reaches the many side, because
 * that is the direction a foreign key constrains. A filter on the many side
 * reaches the one side only when the relationship is two-way. A path exists
 * only when every hop allows the filter through.
 */
function findFilterPath(
  index: ModelIndex,
  filteredTable: string,
  baseTable: string,
): string[] | null {
  if (filteredTable === baseTable) return [];

  const queue: { table: string; path: string[] }[] = [
    { table: filteredTable, path: [] },
  ];
  const seen = new Set<string>([filteredTable]);

  while (queue.length > 0) {
    const current = queue.shift()!;
    for (const relationship of index.relationships) {
      // The many side is `fromTable`; the one side is `toTable`.
      const manyTable = relationship.fromTable;
      const oneTable = relationship.toTable;

      let nextTable: string | undefined;
      if (current.table === oneTable) {
        // A filter on the one side reaches the many side.
        nextTable = manyTable;
      } else if (current.table === manyTable && relationship.crossFilter === 'both') {
        // A filter on the many side reaches the one side only when the
        // relationship says so.
        nextTable = oneTable;
      }
      if (nextTable === undefined) continue;

      const path = [...current.path, relationship.name];
      if (nextTable === baseTable) return path;
      if (!seen.has(nextTable)) {
        seen.add(nextTable);
        queue.push({ table: nextTable, path });
      }
    }
  }

  return null;
}

/** Finds the table a measure reads from, by looking at the columns it names. */
function inferMeasureHomeTable(
  index: ModelIndex,
  measure: Measure,
  notes: string[],
): string {
  const names = collectNames(measure.expression);
  const tables = new Set<string>();
  for (const name of names) {
    for (const [tableName, columnMap] of index.columns) {
      if (columnMap.has(name)) tables.add(tableName);
    }
  }
  if (tables.size === 1) {
    return [...tables][0];
  }
  if (tables.size === 0) {
    notes.push(
      `Measure "${measure.name}" names no known column; it is read from the base table.`,
    );
    return '';
  }
  notes.push(
    `Measure "${measure.name}" names columns in ${[...tables].join(', ')}; it is read from the base table.`,
  );
  return '';
}

/** Whether the model holds a column or a measure under this name. */
function fieldExists(index: ModelIndex, fieldName: string): boolean {
  if (index.measures.has(fieldName)) return true;
  const parts = fieldName.split('.');
  const bareName = parts[parts.length - 1];
  if (parts.length > 1) {
    const tableHint = parts[parts.length - 2];
    return index.columns.get(tableHint)?.has(bareName) === true;
  }
  for (const columnMap of index.columns.values()) {
    if (columnMap.has(bareName)) return true;
  }
  return false;
}

/**
 * Chooses the base table when the caller did not name one.
 *
 * A table that every binding can be reached from is the base table. When the
 * bindings name several tables, the one that reaches the others is chosen.
 */
function inferBaseTable(
  index: ModelIndex,
  spec: VisualSpec,
  notes: string[],
): string {
  const candidates = new Set<string>();

  for (const binding of spec.bindings) {
    const operation = SLOT_ROLE_OPERATIONS[binding.role];
    if (!operation) continue;
    const bareName = binding.field.split('.').pop()!;

    if (binding.field.indexOf('.') === -1 && index.measures.has(bareName)) {
      // A measure reads a table; that table is a candidate.
      const home = inferMeasureHomeTable(index, index.measures.get(bareName)!, notes);
      if (home !== '') candidates.add(home);
      continue;
    }

    const tableHint =
      binding.field.indexOf('.') === -1 ? undefined : binding.field.split('.')[0];
    if (tableHint !== undefined) {
      if (index.tables.has(tableHint)) candidates.add(tableHint);
      continue;
    }
    for (const [tableName, columnMap] of index.columns) {
      if (columnMap.has(bareName)) {
        candidates.add(tableName);
        break;
      }
    }
  }

  if (candidates.size === 1) {
    return [...candidates][0];
  }
  if (candidates.size === 0) {
    throw new ResolverError(
      'NO_BASE_TABLE',
      'Could not infer a base table from the visual spec. Name one explicitly.',
    );
  }

  // Several candidates: the one that reaches all the others is the base.
  const reachable = [...candidates].filter((candidate) =>
    [...candidates].every(
      (other) => other === candidate || findPath(index, candidate, other) !== null,
    ),
  );
  if (reachable.length === 1) {
    return reachable[0];
  }

  notes.push(
    `The base table was inferred as "${[...candidates][0]}" from the visual spec; several tables were candidates.`,
  );
  return [...candidates][0];
}

/** Builds the SQL aggregate expression for a value field. */
function aggregateExpression(field: ResolvedField, index: ModelIndex): string {
  if (field.origin.kind === 'measure') {
    // A measure carries its own expression, which is compiled into SQL so
    // that it takes part in the grouping of the query that uses it.
    const measure = index.measures.get(field.origin.name);
    if (!measure) {
      throw new ResolverError(
        'UNKNOWN_FIELD',
        `Measure "${field.origin.name}" does not exist in the model.`,
      );
    }
    return compileMeasureToSql(measure, index, field.table);
  }
  const column = quoteIdentifier(field.column!);
  switch (field.aggregation) {
    case 'none':
      return column;
    case 'sum':
      return `SUM(${column})`;
    case 'count':
      return `COUNT(${column})`;
    case 'countRows':
      return 'COUNT(*)';
    case 'min':
      return `MIN(${column})`;
    case 'max':
      return `MAX(${column})`;
    case 'avg':
      return `AVG(${column})`;
    case 'distinctCount':
      return `COUNT(DISTINCT ${column})`;
  }
}

/**
 * Compiles a measure into the SQL that produces its value.
 *
 * The measure's expression is read in the formula language and compiled into
 * SQL, so that the measure takes part in the grouping of the query that uses
 * it rather than being computed separately.
 */
function compileMeasureToSql(
  measure: Measure,
  index: ModelIndex,
  table: string,
): string {
  const parsed = parse(measure.expression);
  if (!parsed.ast) {
    throw new ResolverError(
      'INVALID_MEASURE',
      `Measure "${measure.name}" could not be read: ${parsed.error?.message ?? 'unknown error'}.`,
    );
  }
  const columns = new Map<string, Map<string, string>>();
  for (const [name, columnMap] of index.columns) {
    const names = new Map<string, string>();
    for (const [columnName] of columnMap) {
      names.set(columnName, columnName);
    }
    columns.set(name, names);
  }
  try {
    return compileFormula(parsed.ast, { measures: index.measures, columns }, table);
  } catch (cause: unknown) {
    if (cause instanceof CompileError) {
      throw new ResolverError('INVALID_MEASURE', cause.message);
    }
    throw cause;
  }
}

/**
 * Applies the filter context. A filter on a table that the query already
 * touches is applied directly. A filter on a table reachable through a
 * relationship travels along that relationship when the direction allows it.
 *
 * A filter that travels has to bring its table with it: the query names the
 * column the filter is on, so the table that column lives in has to be in
 * the query as well.
 */
function resolveFilters(
  index: ModelIndex,
  baseTable: string,
  filterContext: FilterContext,
  notes: string[],
  joinPaths: Map<string, RelationshipPathStep[]>,
  joins: Map<string, PlanJoin>,
): PlanFilter[] {
  const filters: PlanFilter[] = [];

  for (const condition of filterContext.filters) {
    const columnMap = index.columns.get(condition.table);
    if (!columnMap || !columnMap.has(condition.column)) {
      throw new ResolverError(
        'INVALID_FILTER',
        `Filter references "${condition.table}.${condition.column}", which does not exist in the model.`,
      );
    }

    if (condition.table === baseTable) {
      filters.push({
        table: condition.table,
        column: condition.column,
        operator: condition.operator,
        values: condition.values,
        appliedVia: 'direct',
      });
      continue;
    }

    // The filter travels from the filtered table towards the base table. It
    // may only use hops the relationship directions allow.
    const filterPath = findFilterPath(index, condition.table, baseTable);
    if (filterPath === null) {
      const joinPath = joinPaths.get(condition.table) ?? findPath(index, baseTable, condition.table);
      filters.push({
        table: condition.table,
        column: condition.column,
        operator: condition.operator,
        values: condition.values,
        appliedVia: 'none',
        blocked: true,
        ...(joinPath && joinPath.length > 0
          ? { relationship: joinPath[joinPath.length - 1].relationship }
          : {}),
      });
      notes.push(
        joinPath && joinPath.length > 0
          ? `Filter on "${condition.table}.${condition.column}" was blocked by relationship "${joinPath[joinPath.length - 1].relationship}", whose cross filter direction does not carry it to "${baseTable}".`
          : `Filter on "${condition.table}.${condition.column}" was blocked: "${condition.table}" is not reachable from "${baseTable}".`,
      );
      continue;
    }

    // The filter travels through the relationships of its path, so the
    // tables it passes are joined into the query. The path of the filter
    // runs from the filtered table towards the base table; the join is
    // built from the base table outwards, so the path is found again in
    // that direction.
    const steps = findPath(index, baseTable, condition.table) ?? [];
    for (const step of steps) {
      if (!joins.has(step.relationship)) {
        joins.set(step.relationship, {
          relationship: step.relationship,
          fromTable: step.fromTable,
          fromColumn: step.fromColumn,
          toTable: step.toTable,
          toColumn: step.toColumn,
          joinType: 'left',
        });
      }
    }

    filters.push({
      table: condition.table,
      column: condition.column,
      operator: condition.operator,
      values: condition.values,
      appliedVia: 'relationship',
      relationship: filterPath[filterPath.length - 1],
      path: filterPath,
    });
  }

  return filters;
}

/** Quotes a SQL identifier, doubling embedded quotes. */
export function quoteIdentifier(name: string): string {
  return `"${name.replace(/"/g, '""')}"`;
}
