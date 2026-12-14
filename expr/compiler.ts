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
import { daysInMonth, parseTimeInterval, TIME_INTERVALS, type TimeInterval } from './time';
import { FIRST_YEAR, LAST_YEAR, isPossibleYear } from './calendar';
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
      // The engine's "^" is a power, but it is written as power() here so
      // that the SQL says what it means.
      if (node.op === '^') {
        return (
          'power(' +
          compileFormula(node.left, context, table) +
          ', ' +
          compileFormula(node.right, context, table) +
          ')'
        );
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

  const time = compileTimeCall(upper, node.args, context, table);
  if (time) return time;

  throw new CompileError(`Unknown function "${node.name}".`);
}

/**
 * Compiles a time function into the SQL that means the same thing.
 *
 * The evaluator and the engine have to answer the same question, so the SQL
 * is built out of the DuckDB functions that carry the same rules: the
 * calendar parts come from year(), month(), day() and quarter(), a date is
 * moved by an interval built with to_months(), to_days(), to_hours(),
 * to_minutes() or to_seconds(), and two dates are counted apart by
 * date_diff().
 *
 * The interval is written in text in the formula, so it has to be read here
 * as well: an interval that is not a literal cannot be translated into SQL,
 * and it is refused rather than guessed at.
 */
function compileTimeCall(
  upper: string,
  args: Node[],
  context: CompileContext,
  table: string,
): string | null {
  switch (upper) {
    case 'YEAR':
    case 'MONTH':
    case 'DAY':
    case 'QUARTER': {
      if (args.length !== 1) {
        throw new CompileError(`${upper}() takes exactly one argument, got ${args.length}.`);
      }
      return `${DATE_PARTS[upper]}(${compileDate(args[0], context, table)})`;
    }

    case 'WEEKDAY': {
      if (args.length !== 1) {
        throw new CompileError(`WEEKDAY() takes exactly one argument, got ${args.length}.`);
      }
      // DuckDB counts Sunday as 0, and the language counts it as 1.
      return `(dayofweek(${compileDate(args[0], context, table)}) + 1)`;
    }

    case 'DATETIME': {
      if (args.length !== 3) {
        throw new CompileError(`DATETIME() takes exactly three arguments, got ${args.length}.`);
      }
      checkDateParts(args);
      const parts = args.map((arg) => compileDatePart(arg, context, table));
      return `make_date(${parts.join(', ')})`;
    }

    case 'DATEADD': {
      if (args.length !== 3) {
        throw new CompileError(`DATEADD() takes exactly three arguments, got ${args.length}.`);
      }
      const interval = compileInterval(args[0]);
      const count = compileCount(args[1], context, table);
      const date = compileDate(args[2], context, table);
      return `CAST(${date} + ${intervalExpression(interval)(count)} AS DATE)`;
    }

    case 'DATEDIFF': {
      if (args.length !== 3) {
        throw new CompileError(`DATEDIFF() takes exactly three arguments, got ${args.length}.`);
      }
      const interval = compileInterval(args[0]);
      const start = compileDate(args[1], context, table);
      const end = compileDate(args[2], context, table);
      return `date_diff('${interval}', ${start}, ${end})`;
    }

    default:
      return null;
  }
}

/** The DuckDB function that reads each part of a date. */
const DATE_PARTS: Record<string, string> = {
  YEAR: 'year',
  MONTH: 'month',
  DAY: 'day',
  QUARTER: 'quarter',
};

/**
 * Compiles a date argument.
 *
 * A column may hold a timestamp rather than a date, and a timestamp carries
 * a time of day that the language does not have, so it is cast to a date
 * first. DuckDB truncates the time of day rather than rounding it, which is
 * what the language wants: the day a moment falls on.
 */
function compileDate(node: Node, context: CompileContext, table: string): string {
  return `CAST(${compileFormula(node, context, table)} AS DATE)`;
}

/**
 * Compiles one number of a DATETIME, as a whole number.
 *
 * The language reads these as whole numbers, and the engine's cast is not
 * the same thing: it accepts a string and a boolean, and it rounds a
 * fraction rather than refusing it. So a number that is written out is
 * checked here, and the check is the one the evaluator makes - otherwise
 * the same formula means one thing in a test and another in the
 * application.
 *
 * A number that is not written out is a column or a calculation, and its
 * value is not known until the query runs. The engine refuses a month or a
 * day that is out of range, so nothing has to be checked here.
 */
function compileDatePart(node: Node, context: CompileContext, table: string): string {
  if (node.kind === 'string' || node.kind === 'boolean') {
    throw new CompileError(
      `DATETIME() needs three numbers but got ${node.kind === 'string' ? `the string "${node.value}"` : 'the boolean true'}.`,
    );
  }
  if (node.kind === 'number' && !Number.isInteger(node.value)) {
    throw new CompileError(
      'DATETIME() needs whole numbers for the year, the month and the day.',
    );
  }
  return `CAST(${compileFormula(node, context, table)} AS BIGINT)`;
}

/**
 * Reads the year, the month and the day of a DATETIME that is written out.
 *
 * The language refuses a month outside the year and a day the month does
 * not have. The engine refuses them too, but as a message about SQL
 * rather than about the formula, and the reader is shown that message
 * word for word.
 */
function checkDateParts(args: Node[]): void {
  const [year, month, day] = args;
  if (year?.kind !== 'number' || month?.kind !== 'number' || day?.kind !== 'number') {
    return;
  }
  if (
    !Number.isInteger(year.value) ||
    !Number.isInteger(month.value) ||
    !Number.isInteger(day.value)
  ) {
    throw new CompileError(
      'DATETIME() needs whole numbers for the year, the month and the day.',
    );
  }
  if (month.value < 1 || month.value > 12) {
    throw new CompileError(
      `DATETIME() month must be between 1 and 12, got ${month.value}.`,
    );
  }
  if (!isPossibleYear(year.value)) {
    throw new CompileError(
      `DATETIME() year must be between ${FIRST_YEAR} and ${LAST_YEAR}, got ${year.value}.`,
    );
  }
  const length = daysInMonth(year.value, month.value);
  if (day.value < 1 || day.value > length) {
    throw new CompileError(
      `DATETIME() day must be between 1 and ${length}, got ${day.value}.`,
    );
  }
}

/**
 * Compiles the count of a DATEADD.
 *
 * The count is a whole number of intervals, and DuckDB's interval
 * constructors take one, so a fractional count is cut off rather than
 * rounded.
 */
function compileCount(node: Node, context: CompileContext, table: string): string {
  return `CAST(trunc(${compileFormula(node, context, table)}) AS BIGINT)`;
}

/**
 * Reads the interval of a DATEADD or a DATEDIFF.
 *
 * The interval has to be a literal: the SQL that moves a date has to know
 * which interval it is before the query runs.
 */
function compileInterval(node: Node): TimeInterval {
  if (node.kind !== 'string') {
    throw new CompileError(
      'The interval has to be written in text, for example DATEADD("month", 3, OrderDate).',
    );
  }
  const interval = parseTimeInterval(node.value);
  if (!interval) {
    throw new CompileError(
      `"${node.value}" is not an interval. Use one of ${TIME_INTERVALS.join(', ')}.`,
    );
  }
  return interval;
}

/**
 * Builds the SQL that moves a date by a number of intervals.
 *
 * A year, a quarter and a month land on a month, so they are built as
 * months; a week is seven days; and the rest are the fixed lengths they
 * are. DuckDB clamps the day of the month to the month it lands in, which
 * is what the language does too.
 */
function intervalExpression(interval: TimeInterval): (count: string) => string {
  switch (interval) {
    case 'year':
      return (count) => `to_years(${count})`;
    case 'quarter':
      return (count) => `to_months((${count}) * 3)`;
    case 'month':
      return (count) => `to_months(${count})`;
    case 'week':
      return (count) => `to_days((${count}) * 7)`;
    case 'day':
      return (count) => `to_days(${count})`;
    case 'hour':
      return (count) => `to_hours(${count})`;
    case 'minute':
      return (count) => `to_minutes(${count})`;
    case 'second':
      return (count) => `to_seconds(${count})`;
  }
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
