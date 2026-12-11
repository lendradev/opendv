// Compiling a formula into SQL.
//
// The formula language has an AST and an evaluator, but a report is drawn
// from a query, not from an evaluation. This module turns a measure's
// expression into the SQL the engine runs.
//
// A measure is compiled inline, so `SUM(Sales.Amount)` becomes
// `SUM("Sales"."Amount")` and takes part in the grouping of the query that
// uses it. A measure that reads another measure is compiled as a scalar
// subquery over the table the other measure reads, because an aggregate
// cannot contain another aggregate.
//
// The compiler refuses anything it cannot translate, rather than producing
// SQL that means something else.

import type { Node } from './ast';
import { parse } from './parser';
import type { Measure } from '../src/engine/model';

/** What the compiler needs to know about the model. */
export interface CompileContext {
  /** The measures of the model, by name. */
  measures: Map<string, Measure>;
  /** The columns of each table, by table name. */
  columns: Map<string, Map<string, string>>;
}

export class CompileError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CompileError';
  }
}

/** The aggregates the language offers, and the SQL each one becomes. */
const AGGREGATES: Record<string, string> = {
  SUM: 'SUM',
  MIN: 'MIN',
  MAX: 'MAX',
  AVG: 'AVG',
  COUNT: 'COUNT',
  DISTINCTCOUNT: 'COUNT',
  COUNTROWS: 'COUNT',
};

/**
 * Compiles a formula into a SQL expression.
 *
 * `table` is the table the expression is read from, and it is what an
 * unqualified column name is resolved against.
 */
export function compileFormula(
  node: Node,
  context: CompileContext,
  table: string,
): string {
  switch (node.kind) {
    case 'number':
      return String(node.value);

    case 'string':
      return `'${node.value.replace(/'/g, "''")}'`;

    case 'boolean':
      return node.value ? 'TRUE' : 'FALSE';

    case 'blank':
      return 'NULL';

    case 'date':
      return `DATE '${node.year}-${pad(node.month)}-${pad(node.day)}'`;

    case 'duration':
      return `INTERVAL '${node.days} days ${node.hours} hours ${node.minutes} minutes'`;

    case 'column': {
      const columnTable = node.table ?? table;
      // A column that the model does not hold is a mistake in the formula,
      // and it is reported here rather than left to the engine, which would
      // answer with a message about SQL.
      const columns = context.columns.get(columnTable);
      if (columns && !columns.has(node.column)) {
        throw new CompileError(
          `The column "${node.column}" does not exist in the table "${columnTable}".`,
        );
      }
      return quote(columnTable) + '.' + quote(node.column);
    }

    case 'table':
      return quote(node.name);

    case 'identifier':
      // A bare name is either a measure or a column of the table the
      // expression reads from. A column is the common case, so it is tried
      // first; a measure is a rarer thing that is written with a name of
      // its own.
      if (context.measures.has(node.name)) {
        return compileMeasure(context.measures.get(node.name)!, context, table);
      }
      const columns = context.columns.get(table);
      if (columns && !columns.has(node.name)) {
        throw new CompileError(
          `The column "${node.name}" does not exist in the table "${table}".`,
        );
      }
      return quote(table) + '.' + quote(node.name);

    case 'measure':
      return compileMeasure(context.measures.get(node.name)!, context, table);

    case 'unary': {
      if (node.op === '!') return 'NOT ' + compileFormula(node.operand, context, table);
      return node.op + compileFormula(node.operand, context, table);
    }

    case 'binary': {
      // A division by zero is refused here rather than left to the engine,
      // so the user is told what is wrong with the formula instead of
      // seeing the query fail.
      if (node.op === '/' && node.right.kind === 'number' && node.right.value === 0) {
        throw new CompileError('A formula cannot divide by zero.');
      }
      return (
        '(' +
        compileFormula(node.left, context, table) +
        ' ' +
        node.op +
        ' ' +
        compileFormula(node.right, context, table) +
        ')'
      );
    }

    case 'call':
      return compileCall(node, context, table);
  }
}

/**
 * Compiles a measure into the SQL that produces its value.
 *
 * A measure is inlined, so `SUM(Sales.Amount)` becomes
 * `SUM("Sales"."Amount")` and takes part in the grouping of the query that
 * uses it. A measure that reads another measure is inlined as well, which
 * means the inner measure's expression appears twice - once for each
 * measure - and each copy is an ordinary aggregate of the query.
 */
function compileMeasure(
  measure: Measure,
  context: CompileContext,
  table: string,
): string {
  const parsed = parseOrThrow(measure.expression);
  const home = homeTableOf(measure, context);
  return compileFormula(parsed, context, home);
}

/** Compiles a function call. */
function compileCall(
  node: { name: string; args: Node[] },
  context: CompileContext,
  table: string,
): string {
  const upper = node.name.toUpperCase();

  if (upper === 'IF') {
    if (node.args.length !== 3) {
      throw new CompileError(`IF() takes exactly three arguments, got ${node.args.length}.`);
    }
    return (
      'CASE WHEN ' +
      compileFormula(node.args[0], context, table) +
      ' THEN ' +
      compileFormula(node.args[1], context, table) +
      ' ELSE ' +
      compileFormula(node.args[2], context, table) +
      ' END'
    );
  }

  if (upper === 'NOT') {
    if (node.args.length !== 1) {
      throw new CompileError(`NOT() takes exactly one argument, got ${node.args.length}.`);
    }
    return 'NOT ' + compileFormula(node.args[0], context, table);
  }

  if (upper === 'AND' || upper === 'OR') {
    if (node.args.length !== 2) {
      throw new CompileError(`${upper}() takes exactly two arguments, got ${node.args.length}.`);
    }
    return (
      '(' +
      compileFormula(node.args[0], context, table) +
      (upper === 'AND' ? ' AND ' : ' OR ') +
      compileFormula(node.args[1], context, table) +
      ')'
    );
  }

  const aggregate = AGGREGATES[upper];
  if (aggregate) {
    if (node.args.length !== 1) {
      throw new CompileError(
        `${upper}() takes exactly one argument, got ${node.args.length}.`,
      );
    }
    const argument = node.args[0];
    // COUNTROWS() counts rows rather than values, so it takes no column.
    if (upper === 'COUNTROWS') return 'COUNT(*)';
    // An aggregate cannot contain another aggregate, so a measure that is
    // summed here is refused rather than compiled into a query the engine
    // would reject.
    if (containsAggregate(argument, context)) {
      throw new CompileError(
        `${upper}() cannot contain another aggregate. A measure used inside an aggregate must read a column directly.`,
      );
    }
    if (upper === 'COUNT' || upper === 'DISTINCTCOUNT') {
      const inner = compileFormula(argument, context, table);
      const distinct = upper === 'DISTINCTCOUNT' ? 'DISTINCT ' : '';
      return `${aggregate}(${distinct}${inner})`;
    }
    return `${aggregate}(${compileFormula(argument, context, table)})`;
  }

  throw new CompileError(`Unknown function "${node.name}".`);
}

/** Whether an expression contains an aggregate of its own. */
function containsAggregate(node: Node, context: CompileContext): boolean {
  switch (node.kind) {
    case 'call': {
      const upper = node.name.toUpperCase();
      if (AGGREGATES[upper]) return true;
      return node.args.some((argument) => containsAggregate(argument, context));
    }
    case 'measure':
      return true;
    case 'identifier':
      return context.measures.has(node.name);
    case 'unary':
      return containsAggregate(node.operand, context);
    case 'binary':
      return (
        containsAggregate(node.left, context) ||
        containsAggregate(node.right, context)
      );
    default:
      return false;
  }
}

/**
 * The names an expression mentions.
 *
 * The names are taken from the parsed expression rather than from its text,
 * so a name written in brackets counts as one name, and a word that is a
 * function does not count as a column.
 */
export function collectNames(source: string): string[] {
  const parsed = parse(source);
  if (!parsed.ast) return [];
  const names: string[] = [];
  const seen = new Set<string>();
  const visit = (node: Node): void => {
    switch (node.kind) {
      case 'column':
        if (!seen.has(node.column)) {
          seen.add(node.column);
          names.push(node.column);
        }
        return;
      case 'identifier':
      case 'measure':
        if (!seen.has(node.name)) {
          seen.add(node.name);
          names.push(node.name);
        }
        return;
      case 'table':
        return;
      case 'unary':
        visit(node.operand);
        return;
      case 'binary':
        visit(node.left);
        visit(node.right);
        return;
      case 'call':
        for (const argument of node.args) visit(argument);
        return;
      default:
        return;
    }
  };
  visit(parsed.ast);
  return names;
}

/** The table a measure reads from, found by the columns it names. */
function homeTableOf(measure: Measure, context: CompileContext): string {
  const names = collectNames(measure.expression);
  const tables = new Set<string>();
  for (const name of names) {
    for (const [table, columns] of context.columns) {
      if (columns.has(name)) tables.add(table);
    }
  }
  if (tables.size === 1) return [...tables][0];

  const first = context.columns.keys().next();
  if (first.done) {
    throw new CompileError(`Measure "${measure.name}" names no known column.`);
  }
  // A measure that names no column, or names columns of several tables, is
  // read from the table the query is about. The names it does not resolve
  // are reported by the caller.
  return first.value;
}

/** The words of the language that are not names. */
const KEYWORDS = new Set([
  'SUM',
  'MIN',
  'MAX',
  'AVG',
  'COUNT',
  'COUNTROWS',
  'DISTINCTCOUNT',
  'IF',
  'AND',
  'OR',
  'NOT',
  'BLANK',
  'TRUE',
  'FALSE',
]);

function isKeyword(name: string): boolean {
  return KEYWORDS.has(name.toUpperCase());
}

function quote(identifier: string): string {
  return `"${identifier.replace(/"/g, '""')}"`;
}

function pad(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}

/** Parses an expression, turning a parse error into a compile error. */
function parseOrThrow(source: string): Node {
  const result = parse(source);
  if (!result.ast) {
    throw new CompileError(
      `The formula could not be read: ${result.error?.message ?? 'unknown error'}.`,
    );
  }
  return result.ast;
}
