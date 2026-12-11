// The semantic model.
//
// The model is the middle layer of the three-layer design: a model describes
// tables, the columns they hold, the relationships between them, the measures
// and the calculated columns. It says nothing about how anything is drawn, and
// nothing about the queries that will eventually be run against it.
//
// Everything here is plain data. A model is serialisable, comparable, and
// versionable; a report that references it does not own it.

/** The type of a column's values. */
export type ColumnType =
  | 'string'
  | 'number'
  | 'integer'
  | 'boolean'
  | 'date'
  | 'datetime'
  | 'duration';

/** A column of a table. */
export interface Column {
  /** The column name, unique within its table. */
  name: string;
  type: ColumnType;
  /** Whether the column may be null. */
  nullable?: boolean;
  /** A note for the user; never shown to the engine. */
  description?: string;
}

/** A table of the model. */
export interface Table {
  name: string;
  columns: Column[];
  description?: string;
}

/**
 * A relationship between two tables.
 *
 * The `from` side is the many side and the `to` side is the one side, the
 * way a foreign key reads: many rows of `fromTable` point at one row of
 * `toTable` through `fromColumn` and `toColumn`.
 */
export interface Relationship {
  name: string;
  /** The many side. */
  fromTable: string;
  fromColumn: string;
  /** The one side. */
  toTable: string;
  toColumn: string;
  cardinality: 'many-to-one' | 'one-to-one';
  /**
   * Which way a filter travels.
   *
   * "single" carries a filter from the one side to the many side only, which
   * is the direction a foreign key constrains. "both" also carries a filter
   * from the many side to the one side.
   */
  crossFilter: 'single' | 'both';
  active?: boolean;
}

/** A measure: a named expression evaluated in an aggregate context. */
export interface Measure {
  name: string;
  /** The formula, in the OpenDV formula language. */
  expression: string;
  description?: string;
}

/**
 * A calculated column: a named expression evaluated in a row context and
 * stored with the table at refresh time.
 */
export interface CalculatedColumn {
  /** The table the column belongs to. */
  table: string;
  name: string;
  /** The formula, in the OpenDV formula language. */
  expression: string;
  type?: ColumnType;
  description?: string;
}

/** The whole model. */
export interface Model {
  tables: Table[];
  relationships: Relationship[];
  measures: Measure[];
  calculatedColumns: CalculatedColumn[];
}

export class ModelError extends Error {
  readonly code:
    | 'DUPLICATE_TABLE'
    | 'DUPLICATE_COLUMN'
    | 'DUPLICATE_MEASURE'
    | 'DUPLICATE_RELATIONSHIP'
    | 'UNKNOWN_TABLE'
    | 'UNKNOWN_COLUMN';

  constructor(code: ModelError['code'], message: string) {
    super(message);
    this.name = 'ModelError';
    this.code = code;
  }
}

/**
 * Checks that a model is internally consistent.
 *
 * The resolver relies on this: a field that cannot be reached, a relationship
 * that points at a column that does not exist, and a duplicate name are all
 * errors the user has to see, not conditions the engine has to survive.
 */
export function validateProject(model: Model): void {
  const tableNames = new Set<string>();
  for (const table of model.tables) {
    if (tableNames.has(table.name)) {
      throw new ModelError('DUPLICATE_TABLE', `The model has more than one table named "${table.name}".`);
    }
    tableNames.add(table.name);

    const columnNames = new Set<string>();
    for (const column of table.columns) {
      if (columnNames.has(column.name)) {
        throw new ModelError(
          'DUPLICATE_COLUMN',
          `The table "${table.name}" has more than one column named "${column.name}".`,
        );
      }
      columnNames.add(column.name);
    }
  }

  const measureNames = new Set<string>();
  for (const measure of model.measures) {
    if (measureNames.has(measure.name)) {
      throw new ModelError('DUPLICATE_MEASURE', `The model has more than one measure named "${measure.name}".`);
    }
    measureNames.add(measure.name);
  }

  const relationshipNames = new Set<string>();
  for (const relationship of model.relationships) {
    if (relationshipNames.has(relationship.name)) {
      throw new ModelError(
        'DUPLICATE_RELATIONSHIP',
        `The model has more than one relationship named "${relationship.name}".`,
      );
    }
    relationshipNames.add(relationship.name);

    requireColumn(model, relationship.fromTable, relationship.fromColumn, relationship.name);
    requireColumn(model, relationship.toTable, relationship.toColumn, relationship.name);
  }

  for (const column of model.calculatedColumns) {
    requireColumn(model, column.table, column.name, 'a calculated column');
  }
}

function requireColumn(
  model: Model,
  tableName: string,
  columnName: string,
  owner: string,
): void {
  const table = model.tables.find((candidate) => candidate.name === tableName);
  if (!table) {
    throw new ModelError('UNKNOWN_TABLE', `${owner} refers to the unknown table "${tableName}".`);
  }
  if (!table.columns.some((column) => column.name === columnName)) {
    throw new ModelError(
      'UNKNOWN_COLUMN',
      `${owner} refers to the unknown column "${tableName}.${columnName}".`,
    );
  }
}
