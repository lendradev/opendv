// The evaluator of the OpenDV formula language.
//
// Two evaluation contexts exist and they are not interchangeable:
//
//   ROW context      - one row of one table is current. A column reference
//                      reads that row. An aggregate is an error.
//   AGGREGATE context - no row is current. An aggregate reads the rows of the
//                      scope table that survive the filter context. A column
//                      reference to the scope table is an error, because a
//                      column has no single value until it is aggregated.
//
// Blank propagation rules (the language's null semantics):
//
//   - BLANK is a value of its own. It is not zero and it is not "".
//   - Arithmetic (+ - * / % ^): if either operand is BLANK the result is
//     BLANK. Blank propagates; it is never silently read as zero.
//   - Concatenation (&): if either operand is BLANK the result is BLANK.
//   - Equality: BLANK = BLANK is TRUE; BLANK = anything else is FALSE.
//   - Ordering (< <= > >=): if either side is BLANK the result is FALSE.
//     A blank never sorts before or after a value.
//   - Boolean logic is three-valued. FALSE && x is FALSE, TRUE || x is TRUE,
//     BLANK && FALSE is FALSE, and any other combination involving BLANK
//     yields BLANK. NOT BLANK is BLANK.
//   - A predicate that evaluates to BLANK is not TRUE, so a row whose
//     predicate is blank does not pass a FILTER.
//
// Aggregate rules:
//
//   - SUM, MIN, MAX, AVG return BLANK when there is no value to report (an
//     empty set, or a set of nothing but blanks). They do not return zero.
//   - COUNT and COUNTROWS return 0 for an empty set: a count is never blank.
//   - AVG is SUM divided by the count of non-blank values, and is BLANK when
//     that count is zero.
//
// Errors are values, not exceptions: they propagate through operators and
// aggregates and are reported by the caller.

import type { Node } from './ast';
import { describeNode } from './ast';
import { tokenize } from './lexer';
import { FIRST_YEAR, LAST_YEAR, isPossibleYear } from './calendar';
import {
  circularReference,
  contextError,
  divideByZero,
  ExprError,
  invalidArgument,
  overflow,
  typeMismatch,
  unknownName,
} from './errors';
import {
  BLANK,
  dateToEpochDay,
  durationToMinutes,
  epochDayToDate,
  formatValue,
  isBlank,
  isDate,
  isDuration,
  makeDate,
  makeDuration,
  minutesToDuration,
  type Value,
  valuesEqual,
} from './value';
import {
  addToDate,
  daysInMonth,
  diffDates,
  parseTimeInterval,
  quarterOfMonth,
  TIME_INTERVALS,
  type TimeInterval,
  weekdayOf,
} from './time';

export type EvalResult = Value | ExprError;

/**
 * What an expression can evaluate to.
 *
 * A table expression is not a scalar: it is a list of rows. Most positions in
 * the language want a scalar, so the table result is kept in the type and
 * converted where a scalar is required.
 */
export type EvalOutcome = EvalResult | TableValue;

export function isError(result: unknown): result is ExprError {
  return result instanceof ExprError;
}

/**
 * Narrows an outcome to a scalar.
 *
 * A table has no single value, so a table reaching a position that wants a
 * scalar is an error the user has to see rather than a silent zero.
 */
function asScalar(result: EvalOutcome): EvalResult {
  if (isTableValue(result)) {
    return typeMismatch(
      `A table cannot be used where a single value is expected. Aggregate it, for example with SUM().`,
    );
  }
  return result;
}

/** A row of a table: column name to value. */
export type Row = Record<string, Value>;

/** A table expression evaluates to a list of rows plus the table it came from. */
export interface TableValue {
  kind: 'table';
  table: string;
  rows: Row[];
}

export type ScopeValue = Value | ExprError | TableValue;

/** The visible data an expression is evaluated against. */
export interface EvalScope {
  /** The scope table: the table the query groups by. */
  table: string;
  /** The rows of the scope table that survive the filter context. */
  rows: Row[];
  /** The visible rows of every table, keyed by table name. */
  tables: Map<string, Row[]>;
  /** The relationships of the model, used by RELATED and by traversal. */
  relationships: RelationshipLike[];
  /** The measures of the model, used when a measure is referenced. */
  measures: Map<string, MeasureLike>;
}

export interface RelationshipLike {
  name: string;
  fromTable: string;
  fromColumn: string;
  toTable: string;
  toColumn: string;
  cardinality: 'many-to-one' | 'one-to-one';
  crossFilter: 'single' | 'both';
}

export interface MeasureLike {
  name: string;
  expression: string;
}

export interface EvalContext {
  scope: EvalScope;
  /** 'row' when a single row is current, 'aggregate' otherwise. */
  kind: 'row' | 'aggregate';
  /** The current row, when the context is a row context. */
  row?: Row;
  /** The table the current row belongs to, when the context is a row context. */
  rowTable?: string;
  /** The table whose rows a table expression iterates, when evaluating one. */
  iterationTable?: string;
  /** Measures already being evaluated, used to detect recursion. */
  stack?: string[];
}

const EMPTY_STACK: string[] = [];

/**
 * Detects a cycle among measures.
 *
 * The dependency graph is built from the identifiers each measure's
 * expression names. A cycle is reported with the names that form it.
 */
export function findMeasureCycle(
  measures: MeasureLike[],
): string[] | null {
  const byName = new Map<string, MeasureLike>();
  for (const measure of measures) byName.set(measure.name, measure);

  const dependencies = new Map<string, string[]>();
  for (const measure of measures) {
    dependencies.set(
      measure.name,
      collectIdentifiers(measure.expression).filter((name) => byName.has(name)),
    );
  }

  const state = new Map<string, 'visiting' | 'done'>();
  const stack: string[] = [];

  const visit = (name: string): string[] | null => {
    const current = state.get(name);
    if (current === 'done') return null;
    if (current === 'visiting') {
      const start = stack.indexOf(name);
      return [...stack.slice(start), name];
    }
    state.set(name, 'visiting');
    stack.push(name);
    for (const dependency of dependencies.get(name) ?? []) {
      const cycle = visit(dependency);
      if (cycle) return cycle;
    }
    stack.pop();
    state.set(name, 'done');
    return null;
  };

  for (const measure of measures) {
    const cycle = visit(measure.name);
    if (cycle) return cycle;
  }
  return null;
}

/**
 * Orders measures so that every measure comes after the measures it
 * references. Throws when the measures contain a cycle.
 */
export function resolveMeasureOrder(measures: MeasureLike[]): string[] {
  const cycle = findMeasureCycle(measures);
  if (cycle) {
    throw circularReference(
      `The measures form a circular reference: ${cycle.join(' -> ')}.`,
      cycle[0],
    );
  }

  const byName = new Map<string, MeasureLike>();
  for (const measure of measures) byName.set(measure.name, measure);

  const ordered: string[] = [];
  const done = new Set<string>();

  const visit = (name: string): void => {
    if (done.has(name)) return;
    done.add(name);
    const measure = byName.get(name)!;
    for (const dependency of collectIdentifiers(measure.expression)) {
      if (byName.has(dependency)) visit(dependency);
    }
    ordered.push(name);
  };

  for (const measure of measures) visit(measure.name);
  return ordered;
}

/**
 * Collects identifiers from an expression, ignoring keywords and functions.
 *
 * A word inside a string literal is not a name. The interval of a DATEADD is
 * written in text, and reading it as a name would make a measure called
 * "month" look like something the formula refers to.
 */
export function collectIdentifiers(source: string): string[] {
  const names: string[] = [];
  const pattern = /[A-Za-z_][A-Za-z0-9_]*/g;
  // The string literals are found once, and not for every name: the
  // expression is lexed once here, and the names are read out of it.
  const literals = stringLiterals(source);
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(source)) !== null) {
    const name = match[0];
    // A name followed by "(" is a function call, not a reference.
    const after = source[match.index + name.length];
    if (after === '(') continue;
    if (KEYWORDS.has(name.toLowerCase())) continue;
    if (insideLiteral(literals, match.index)) continue;
    names.push(name);
  }
  return names;
}

/** The places a string literal covers, by its start and its end. */
interface Literal {
  start: number;
  end: number;
}

/**
 * The string literals of an expression.
 *
 * The literals are found from the tokens of the expression, so that an
 * escaped quote does not end one.
 */
function stringLiterals(source: string): Literal[] {
  const lex = tokenize(source);
  const literals: Literal[] = [];
  for (const token of lex.tokens) {
    if (token.type !== 'string') continue;
    literals.push({ start: token.start, end: token.end });
  }
  return literals;
}

/** Whether an offset falls inside a string literal. */
function insideLiteral(literals: Literal[], offset: number): boolean {
  for (const literal of literals) {
    if (offset >= literal.start && offset < literal.end) return true;
  }
  return false;
}

const KEYWORDS = new Set([
  'true',
  'false',
  'blank',
  'not',
  'and',
  'or',
  'date',
  'duration',
  'table',
  'true_',
]);

/** Evaluates an AST node in the given context. */
export function evaluate(node: Node, context: EvalContext): EvalOutcome {
  switch (node.kind) {
    case 'number':
      return node.value;
    case 'string':
      return node.value;
    case 'boolean':
      return node.value;
    case 'blank':
      return BLANK;
    case 'date':
      return makeDate(node.year, node.month, node.day);
    case 'duration':
      return makeDuration(node.days, node.hours, node.minutes);
    case 'identifier':
      return evaluateIdentifier(node.name, context, node.span.start);
    case 'column':
      return evaluateColumn(node.table, node.column, context, node.span.start);
    case 'measure':
      return evaluateMeasure(node.name, context, node.span.start);
    case 'table':
      return evaluateTableName(node.name, context);
    case 'call':
      return evaluateCall(node.name, node.args, context);
    case 'unary':
      return evaluateUnary(node, context);
    case 'binary':
      return evaluateBinary(node, context);
  }
}

function evaluateIdentifier(
  name: string,
  context: EvalContext,
  position: number,
): EvalOutcome {
  const { scope } = context;

  if (scope.measures.has(name)) {
    return evaluateMeasure(name, context, position);
  }

  // A bare name that is not a measure: a column of the scope table, or a
  // table name.
  if (context.kind === 'row' && context.row) {
    const value = context.row[name];
    if (value !== undefined) return value;
  }

  if (scope.tables.has(name)) {
    return { kind: 'table', table: name, rows: scope.tables.get(name)! };
  }

  if (context.kind === 'aggregate' && hasColumnIn(scope, scope.table, name)) {
    return contextError(
      `Column "${name}" cannot be used directly in an aggregate context. Aggregate it, for example with SUM(${name}).`,
      name,
    );
  }

  return unknownName(name, name);
}

/** Whether a table has a column, whatever the rows happen to hold. */
function hasColumnIn(scope: EvalScope, table: string, column: string): boolean {
  const rows = tableRows(scope, table);
  return rows !== undefined && rows.length > 0 && column in rows[0];
}

/**
 * The rows of a table.
 *
 * The scope table is known by name even when it holds no rows at all: an
 * empty result is a result, not a missing table. Any other table has to be
 * present in the scope.
 */
function tableRows(scope: EvalScope, table: string): Row[] | undefined {
  const rows = scope.tables.get(table);
  if (rows !== undefined) return rows;
  if (table === scope.table) return [];
  return undefined;
}

function evaluateColumn(
  table: string | undefined,
  column: string,
  context: EvalContext,
  position: number,
): EvalOutcome {
  const { scope } = context;

  // A qualified column names its table outright.
  if (table) {
    if (context.kind === 'row' && context.rowTable === table && context.row) {
      const value = context.row[column];
      if (value === undefined) {
        return unknownName(`${table}.${column}`, `${table}.${column}`);
      }
      return value;
    }
    if (context.kind === 'aggregate') {
      return contextError(
        `Column "${table}.${column}" cannot be used directly in an aggregate context. Aggregate it, for example with SUM(${table}.${column}).`,
        `${table}.${column}`,
      );
    }
    // In a row context over another table, the column is not available.
    const rows = scope.tables.get(table);
    if (rows && rows.length > 0 && column in rows[0]) {
      return contextError(
        `Column "${table}.${column}" is not available in the current row context.`,
        `${table}.${column}`,
      );
    }
    return unknownName(`${table}.${column}`, `${table}.${column}`);
  }

  // An unqualified column resolves against the current row, then the scope
  // table.
  if (context.kind === 'row' && context.row) {
    const value = context.row[column];
    if (value !== undefined) return value;
    return unknownName(column, column);
  }

  const scopeColumn = hasColumnIn(scope, scope.table, column);
  if (scopeColumn) {
    return contextError(
      `Column "${column}" cannot be used directly in an aggregate context. Aggregate it, for example with SUM(${column}).`,
      column,
    );
  }

  void position;
  return unknownName(column, column);
}

function evaluateMeasure(name: string, context: EvalContext, position: number): EvalResult {
  const { scope } = context;
  const measure = scope.measures.get(name);
  if (!measure) return unknownName(name, name);

  const stack = context.stack ?? EMPTY_STACK;
  if (stack.includes(name)) {
    const start = stack.indexOf(name);
    const cycle = [...stack.slice(start), name];
    return circularReference(
      `The measures form a circular reference: ${cycle.join(' -> ')}.`,
      name,
    );
  }

  const parsed = parseMeasure(measure);
  if (!parsed) {
    return invalidArgument(
      `The measure "${name}" could not be parsed: ${parsed}`,
      name,
    );
  }

  const nextContext: EvalContext = {
    ...context,
    kind: 'aggregate',
    row: undefined,
    rowTable: undefined,
    stack: [...stack, name],
  };
  return asScalar(evaluate(parsed, nextContext));
}

/** Parses a measure expression, caching the result on the measure object. */
const measureCache = new WeakMap<MeasureLike, Node | null>();

function parseMeasure(measure: MeasureLike): Node | null {
  if (measureCache.has(measure)) return measureCache.get(measure)!;
  const result = parseExpressionOrNull(measure.expression);
  measureCache.set(measure, result);
  return result;
}

// Imported lazily to keep the module graph acyclic: the parser does not
// depend on the evaluator.
import { parse as parseExpression } from './parser';

function parseExpressionOrNull(source: string): Node | null {
  const result = parseExpression(source);
  return result.ast ?? null;
}

function evaluateTableName(name: string, context: EvalContext): EvalOutcome {
  const rows = tableRows(context.scope, name);
  if (!rows) return unknownName(name, name);
  return { kind: 'table', table: name, rows };
}

function evaluateUnary(node: Extract<Node, { kind: 'unary' }>, context: EvalContext): EvalOutcome {
  const operand = asScalar(evaluate(node.operand, context));
  if (isError(operand)) return operand;

  switch (node.op) {
    case '+':
      if (isBlank(operand)) return BLANK;
      if (typeof operand !== 'number') {
        return typeMismatch(
          `Unary "+" needs a number but got ${describeValue(operand)}.`,
          describeNode(node),
        );
      }
      return operand;
    case '-':
      if (isBlank(operand)) return BLANK;
      if (typeof operand !== 'number') {
        return typeMismatch(
          `Unary "-" needs a number but got ${describeValue(operand)}.`,
          describeNode(node),
        );
      }
      const negated = -operand;
      if (!Number.isFinite(negated)) return overflow(describeNode(node));
      return negated;
    case '!': {
      if (isBlank(operand)) return BLANK;
      if (typeof operand !== 'boolean') {
        return typeMismatch(
          `NOT needs a boolean but got ${describeValue(operand)}.`,
          describeNode(node),
        );
      }
      return !operand;
    }
  }
}

function evaluateBinary(
  node: Extract<Node, { kind: 'binary' }>,
  context: EvalContext,
): EvalOutcome {
  const left = asScalar(evaluate(node.left, context));
  if (isError(left)) return left;

  // AND and OR short-circuit: the right side is only evaluated when it can
  // still change the answer. This keeps errors on the unused side from
  // leaking into the result.
  if (node.op === '&&' || node.op === '||') {
    if (typeof left === 'boolean') {
      if (node.op === '&&' && left === false) return false;
      if (node.op === '||' && left === true) return true;
    }
    const right = asScalar(evaluate(node.right, context));
    if (isError(right)) return right;
    return booleanCombine(node.op, left, right, describeNode(node));
  }

  const right = asScalar(evaluate(node.right, context));
  if (isError(right)) return right;

  switch (node.op) {
    case '+':
      return arithmetic(node, left, right, (a, b) => a + b);
    case '-':
      return arithmetic(node, left, right, (a, b) => a - b);
    case '*':
      return arithmetic(node, left, right, (a, b) => a * b);
    case '/':
      return arithmetic(node, left, right, (a, b) => a / b);
    case '%':
      return arithmetic(node, left, right, (a, b) => a % b);
    case '^':
      return arithmetic(node, left, right, (a, b) => a ** b);
    case '&':
      return concatenate(node, left, right);
    case '=':
    case '!=':
    case '<':
    case '<=':
    case '>':
    case '>=':
      return compare(node, left, right);
  }
}

function booleanCombine(
  op: '&&' | '||',
  left: Value,
  right: Value,
  expression: string,
): EvalResult {
  if (typeof left !== 'boolean' || typeof right !== 'boolean') {
    if (isBlank(left) || isBlank(right)) return BLANK;
    return typeMismatch(
      `The operator "${op}" needs booleans but got ${describeValue(left)} and ${describeValue(right)}.`,
      expression,
    );
  }
  if (op === '&&') return left && right;
  return left || right;
}

function arithmetic(
  node: Extract<Node, { kind: 'binary' }>,
  left: Value,
  right: Value,
  apply: (a: number, b: number) => number,
): EvalResult {
  if (isBlank(left) || isBlank(right)) return BLANK;

  if (isDate(left) || isDuration(left) || isDate(right) || isDuration(right)) {
    return typeMismatch(
      `The operator "${node.op}" does not accept dates or durations.`,
      describeNode(node),
    );
  }

  if (typeof left !== 'number' || typeof right !== 'number') {
    return typeMismatch(
      `The operator "${node.op}" needs numbers but got ${describeValue(left)} and ${describeValue(right)}.`,
      describeNode(node),
    );
  }

  if (node.op === '/' && right === 0) {
    return divideByZero(describeNode(node));
  }
  if (node.op === '%' && right === 0) {
    return divideByZero(describeNode(node));
  }

  const result = apply(left, right);
  if (!Number.isFinite(result)) {
    return overflow(describeNode(node));
  }
  return result;
}

function concatenate(
  node: Extract<Node, { kind: 'binary' }>,
  left: Value,
  right: Value,
): EvalResult {
  if (isBlank(left) || isBlank(right)) return BLANK;
  if (isDate(left) || isDuration(left) || isDate(right) || isDuration(right)) {
    return typeMismatch(
      'The operator "&" needs strings, numbers or booleans.',
      describeNode(node),
    );
  }
  if (typeof left !== 'string' && typeof left !== 'number' && typeof left !== 'boolean') {
    return typeMismatch(
      `The operator "&" needs strings, numbers or booleans but got ${describeValue(left)}.`,
      describeNode(node),
    );
  }
  if (typeof right !== 'string' && typeof right !== 'number' && typeof right !== 'boolean') {
    return typeMismatch(
      `The operator "&" needs strings, numbers or booleans but got ${describeValue(right)}.`,
      describeNode(node),
    );
  }
  return `${String(left)}${String(right)}`;
}

function compare(
  node: Extract<Node, { kind: 'binary' }>,
  left: Value,
  right: Value,
): EvalResult {
  if (node.op === '=') return valuesEqual(left, right);
  if (node.op === '!=') return !valuesEqual(left, right);

  // Ordering: a blank never sorts before or after a value.
  if (isBlank(left) || isBlank(right)) return false;

  const comparison = compareOrdered(left, right);
  if (comparison === null) {
    return typeMismatch(
      `The operator "${node.op}" cannot compare ${describeValue(left)} with ${describeValue(right)}.`,
      describeNode(node),
    );
  }

  switch (node.op) {
    case '<':
      return comparison < 0;
    case '<=':
      return comparison <= 0;
    case '>':
      return comparison > 0;
    case '>=':
      return comparison >= 0;
    default:
      return typeMismatch(
        `The operator "${node.op}" cannot compare ${describeValue(left)} with ${describeValue(right)}.`,
        describeNode(node),
      );
  }
}

function compareOrdered(left: Value, right: Value): number | null {
  if (isDate(left) && isDate(right)) {
    return dateToEpochDay(left) - dateToEpochDay(right);
  }
  if (isDuration(left) && isDuration(right)) {
    return durationToMinutes(left) - durationToMinutes(right);
  }
  if (isDate(left) !== isDate(right) || isDuration(left) !== isDuration(right)) {
    return null;
  }
  if (typeof left === 'number' && typeof right === 'number') {
    return left < right ? -1 : left > right ? 1 : 0;
  }
  if (typeof left === 'string' && typeof right === 'string') {
    return left < right ? -1 : left > right ? 1 : 0;
  }
  if (typeof left === 'boolean' && typeof right === 'boolean') {
    return Number(left) - Number(right);
  }
  return null;
}

function describeValue(value: Value): string {
  if (typeof value === 'number') return `the number ${value}`;
  if (typeof value === 'string') return `the string ${JSON.stringify(value)}`;
  if (typeof value === 'boolean') return `the boolean ${value}`;
  if (isDate(value)) return `the date ${formatValue(value)}`;
  if (isDuration(value)) return `the duration ${formatValue(value)}`;
  return 'a blank';
}

function evaluateCall(
  name: string,
  args: Node[],
  context: EvalContext,
): EvalOutcome {
  const upper = name.toUpperCase();

  switch (upper) {
    case 'TABLE': {
      if (args.length !== 1) {
        return invalidArgument(
          `TABLE() takes exactly one argument, got ${args.length}.`,
          name,
        );
      }
      const arg = args[0];
      if (arg.kind === 'table') {
        const rows = tableRows(context.scope, arg.name);
        if (!rows) return unknownName(arg.name, arg.name);
        return { kind: 'table', table: arg.name, rows };
      }
      if (arg.kind === 'identifier') {
        const rows = tableRows(context.scope, arg.name);
        if (!rows) return unknownName(arg.name, arg.name);
        return { kind: 'table', table: arg.name, rows };
      }
      return invalidArgument('TABLE() needs a table name.', name);
    }

    case 'FILTER': {
      if (args.length !== 2) {
        return invalidArgument(
          `FILTER() takes exactly two arguments, got ${args.length}.`,
          name,
        );
      }
      const tableArg = args[0];
      const tableName =
        tableArg.kind === 'table'
          ? tableArg.name
          : tableArg.kind === 'identifier'
            ? tableArg.name
            : null;
      if (!tableName) {
        return invalidArgument('FILTER() needs a table as its first argument.', name);
      }
      const rows = tableRows(context.scope, tableName);
      if (!rows) return unknownName(tableName, tableName);

      const kept: Row[] = [];
      for (const row of rows) {
        const rowContext: EvalContext = {
          ...context,
          kind: 'row',
          row,
          rowTable: tableName,
          iterationTable: tableName,
        };
        const verdict = evaluate(args[1], rowContext);
        if (isError(verdict)) return verdict;
        if (verdict === true) kept.push(row);
      }
      return { kind: 'table', table: tableName, rows: kept };
    }

    case 'COUNTROWS': {
      if (args.length !== 1) {
        return invalidArgument(
          `COUNTROWS() takes exactly one argument, got ${args.length}.`,
          name,
        );
      }
      const table = evaluateTableArgument(args[0], context);
      if (isError(table)) return table;
      return table.rows.length;
    }

    case 'SUM':
    case 'MIN':
    case 'MAX':
    case 'AVG':
    case 'COUNT':
    case 'DISTINCTCOUNT': {
      if (args.length !== 1) {
        return invalidArgument(
          `${upper}() takes exactly one argument, got ${args.length}.`,
          name,
        );
      }
      if (context.kind === 'row') {
        return contextError(
          `${upper}() cannot be used in a row context.`,
          name,
        );
      }
      return aggregate(upper, args[0], context);
    }

    case 'AND':
    case 'OR': {
      if (args.length !== 2) {
        return invalidArgument(
          `${upper}() takes exactly two arguments, got ${args.length}.`,
          name,
        );
      }
      const table = evaluateTableArgument(args[0], context);
      if (isError(table)) return table;
      const matches = evaluateBooleanOverRows(table, args[1], context);
      if (isError(matches)) return matches;
      if (upper === 'AND') {
        return matches.every((match) => match === true);
      }
      return matches.some((match) => match === true);
    }

    case 'NOT': {
      if (args.length !== 1) {
        return invalidArgument(
          `NOT() takes exactly one argument, got ${args.length}.`,
          name,
        );
      }
      const value = asScalar(evaluate(args[0], context));
      if (isError(value)) return value;
      if (isBlank(value)) return BLANK;
      if (typeof value !== 'boolean') {
        return typeMismatch(`NOT() needs a boolean but got ${describeValue(value)}.`, name);
      }
      return !value;
    }

    case 'RELATED': {
      if (args.length !== 1) {
        return invalidArgument(
          `RELATED() takes exactly one argument, got ${args.length}.`,
          name,
        );
      }
      const arg = args[0];
      const table = arg.kind === 'column' ? arg.table : undefined;
      const column = arg.kind === 'column' ? arg.column : undefined;
      if (!table || !column) {
        return invalidArgument(
          'RELATED() needs a qualified column, for example RELATED(Product.Category).',
          name,
        );
      }
      return evaluateRelated(table, column, context);
    }

    case 'YEAR':
    case 'MONTH':
    case 'DAY':
    case 'QUARTER':
    case 'WEEKDAY': {
      if (args.length !== 1) {
        return invalidArgument(
          `${upper}() takes exactly one argument, got ${args.length}.`,
          name,
        );
      }
      return evaluateDatePart(upper, args[0], context);
    }

    case 'DATEADD': {
      if (args.length !== 3) {
        return invalidArgument(
          `DATEADD() takes exactly three arguments, got ${args.length}.`,
          name,
        );
      }
      return evaluateDateAdd(args[0], args[1], args[2], context);
    }

    case 'DATEDIFF': {
      if (args.length !== 3) {
        return invalidArgument(
          `DATEDIFF() takes exactly three arguments, got ${args.length}.`,
          name,
        );
      }
      return evaluateDateDiff(args[0], args[1], args[2], context);
    }

    case 'DATETIME': {
      if (args.length !== 3) {
        return invalidArgument(
          `DATETIME() takes exactly three arguments, got ${args.length}.`,
          name,
        );
      }
      return evaluateDateTime(args[0], args[1], args[2], context);
    }

    default:
      return unknownName(name, name);
  }
}

/**
 * Reads one part of a date.
 *
 * The date has to be a date: a number has no calendar to be read against.
 */
function evaluateDatePart(
  part: 'YEAR' | 'MONTH' | 'DAY' | 'QUARTER' | 'WEEKDAY',
  arg: Node,
  context: EvalContext,
): EvalResult {
  const value = asScalar(evaluate(arg, context));
  if (isError(value)) return value;
  if (isBlank(value)) return BLANK;
  if (!isDate(value)) {
    return typeMismatch(
      `${part}() needs a date but got ${describeValue(value)}.`,
      part,
    );
  }
  switch (part) {
    case 'YEAR':
      return value.year;
    case 'MONTH':
      return value.month;
    case 'DAY':
      return value.day;
    case 'QUARTER':
      return quarterOfMonth(value.month);
    case 'WEEKDAY':
      return weekdayOf(value);
  }
}

/** What reading an interval can produce: the interval, or the reason not. */
type IntervalResult = { interval: TimeInterval; error?: undefined } | { interval?: undefined; error: ExprError };

/**
 * Reads the interval of a DATEADD or a DATEDIFF.
 *
 * The interval is written in text, so a reader can see which interval is
 * meant rather than having to remember a number. It has to be written in
 * the formula itself rather than read from a column, because the query that
 * moves a date has to know which interval it is before it runs.
 */
function evaluateIntervalArgument(
  arg: Node,
  functionName: string,
): IntervalResult {
  if (arg.kind !== 'string') {
    return {
      error: typeMismatch(
        `${functionName}() needs an interval name in text, for example ${functionName}("month", ...).`,
        functionName,
      ),
    };
  }
  const interval = parseTimeInterval(arg.value);
  if (!interval) {
    return {
      error: invalidArgument(
        `"${arg.value}" is not an interval. Use one of ${TIME_INTERVALS.join(', ')}.`,
        functionName,
      ),
    };
  }
  return { interval };
}

/** Moves a date by a number of intervals. */
function evaluateDateAdd(
  intervalArg: Node,
  countArg: Node,
  dateArg: Node,
  context: EvalContext,
): EvalResult {
  const read = evaluateIntervalArgument(intervalArg, 'DATEADD');
  if (read.error) return read.error;
  const interval = read.interval;

  const count = asScalar(evaluate(countArg, context));
  if (isError(count)) return count;
  if (isBlank(count)) return BLANK;
  if (typeof count !== 'number') {
    return typeMismatch(
      `DATEADD() needs a number of intervals but got ${describeValue(count)}.`,
      'DATEADD',
    );
  }

  const date = asScalar(evaluate(dateArg, context));
  if (isError(date)) return date;
  if (isBlank(date)) return BLANK;
  if (!isDate(date)) {
    return typeMismatch(
      `DATEADD() needs a date to move but got ${describeValue(date)}.`,
      'DATEADD',
    );
  }

  return addToDate(date, interval, Math.trunc(count));
}

/** Counts the intervals between two dates. */
function evaluateDateDiff(
  intervalArg: Node,
  startArg: Node,
  endArg: Node,
  context: EvalContext,
): EvalResult {
  const read = evaluateIntervalArgument(intervalArg, 'DATEDIFF');
  if (read.error) return read.error;
  const interval = read.interval;

  const start = asScalar(evaluate(startArg, context));
  if (isError(start)) return start;
  if (isBlank(start)) return BLANK;
  if (!isDate(start)) {
    return typeMismatch(
      `DATEDIFF() needs a date to count from but got ${describeValue(start)}.`,
      'DATEDIFF',
    );
  }

  const end = asScalar(evaluate(endArg, context));
  if (isError(end)) return end;
  if (isBlank(end)) return BLANK;
  if (!isDate(end)) {
    return typeMismatch(
      `DATEDIFF() needs a date to count to but got ${describeValue(end)}.`,
      'DATEDIFF',
    );
  }

  return diffDates(start, end, interval);
}

/** Builds a date at midnight. */
function evaluateDateTime(
  yearArg: Node,
  monthArg: Node,
  dayArg: Node,
  context: EvalContext,
): EvalResult {
  const parts: number[] = [];
  for (const arg of [yearArg, monthArg, dayArg]) {
    const value = asScalar(evaluate(arg, context));
    if (isError(value)) return value;
    if (isBlank(value)) return BLANK;
    if (typeof value !== 'number') {
      return typeMismatch(
        `DATETIME() needs three numbers but got ${describeValue(value)}.`,
        'DATETIME',
      );
    }
    if (!Number.isInteger(value)) {
      return invalidArgument(
        'DATETIME() needs whole numbers for the year, the month and the day.',
        'DATETIME',
      );
    }
    parts.push(value);
  }

  const [year, month, day] = parts;
  if (month < 1 || month > 12) {
    return invalidArgument(
      `DATETIME() month must be between 1 and 12, got ${month}.`,
      'DATETIME',
    );
  }
  if (!isPossibleYear(year)) {
    return invalidArgument(
      `DATETIME() year must be between ${FIRST_YEAR} and ${LAST_YEAR}, got ${year}.`,
      'DATETIME',
    );
  }
  if (day < 1 || day > daysInMonth(year, month)) {
    return invalidArgument(
      `DATETIME() day must be between 1 and ${daysInMonth(year, month)}, got ${day}.`,
      'DATETIME',
    );
  }
  return makeDate(year, month, day);
}

function evaluateTableArgument(node: Node, context: EvalContext): TableValue | ExprError {
  if (node.kind === 'table' || node.kind === 'identifier') {
    const rows = tableRows(context.scope, node.name);
    if (!rows) return unknownName(node.name, node.name);
    return { kind: 'table', table: node.name, rows };
  }
  const value = evaluate(node, context);
  if (isError(value)) return value;
  if (isTableValue(value)) return value;
  return invalidArgument('Expected a table expression.', describeNode(node));
}

export function isTableValue(value: unknown): value is TableValue {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as { kind?: string }).kind === 'table' &&
    Array.isArray((value as { rows?: unknown }).rows)
  );
}

function evaluateBooleanOverRows(
  table: TableValue,
  predicate: Node,
  context: EvalContext,
): boolean[] | ExprError {
  const results: boolean[] = [];
  for (const row of table.rows) {
    const rowContext: EvalContext = {
      ...context,
      kind: 'row',
      row,
      rowTable: table.table,
      iterationTable: table.table,
    };
    const verdict = evaluate(predicate, rowContext);
    if (isError(verdict)) return verdict;
    results.push(verdict === true);
  }
  return results;
}

/**
 * Aggregates a column expression over the rows of the scope table.
 */
function aggregate(
  fn: 'SUM' | 'MIN' | 'MAX' | 'AVG' | 'COUNT' | 'DISTINCTCOUNT',
  arg: Node,
  context: EvalContext,
): EvalResult {
  const { scope } = context;

  // The argument is evaluated per row, in a row context over the scope table.
  const values: Value[] = [];
  for (const row of scope.rows) {
    const rowContext: EvalContext = {
      ...context,
      kind: 'row',
      row,
      rowTable: scope.table,
      iterationTable: scope.table,
    };
    const value = asScalar(evaluate(arg, rowContext));
    if (isError(value)) return value;
    values.push(value);
  }

  const numbers = values.filter((value): value is number => typeof value === 'number');

  switch (fn) {
    case 'COUNT':
      return numbers.length;
    case 'DISTINCTCOUNT': {
      const distinct = new Set(
        values.filter((value) => !isBlank(value)).map((value) => JSON.stringify(value)),
      );
      return distinct.size;
    }
    case 'SUM': {
      if (numbers.length === 0) return BLANK;
      let total = 0;
      for (const value of numbers) total += value;
      if (!Number.isFinite(total)) return overflow(fn);
      return total;
    }
    case 'AVG': {
      if (numbers.length === 0) return BLANK;
      let total = 0;
      for (const value of numbers) total += value;
      const average = total / numbers.length;
      if (!Number.isFinite(average)) return overflow(fn);
      return average;
    }
    case 'MIN': {
      const present = values.filter((value) => !isBlank(value));
      if (present.length === 0) return BLANK;
      return reduceByOrder(present, -1);
    }
    case 'MAX': {
      const present = values.filter((value) => !isBlank(value));
      if (present.length === 0) return BLANK;
      return reduceByOrder(present, 1);
    }
  }
}

function reduceByOrder(values: Value[], direction: -1 | 1): EvalResult {
  let best = values[0];
  for (const value of values.slice(1)) {
    const comparison = compareOrdered(value, best);
    if (comparison === null) {
      return typeMismatch(
        `MIN() and MAX() cannot compare ${describeValue(value)} with ${describeValue(best)}.`,
      );
    }
    if (comparison * direction > 0) best = value;
  }
  return best;
}

/**
 * Looks up a related value across a relationship, from the current row.
 */
function evaluateRelated(
  table: string,
  column: string,
  context: EvalContext,
): EvalResult {
  const { scope } = context;
  if (context.kind !== 'row' || !context.row || !context.rowTable) {
    return contextError('RELATED() can only be used in a row context.', `RELATED(${table}.${column})`);
  }

  const fromTable = context.rowTable;
  const relationship = scope.relationships.find(
    (candidate) =>
      (candidate.fromTable === fromTable && candidate.toTable === table) ||
      (candidate.toTable === fromTable && candidate.fromTable === table),
  );
  if (!relationship) {
    return invalidArgument(
      `No relationship connects "${fromTable}" with "${table}".`,
      `RELATED(${table}.${column})`,
    );
  }

  const manySide = relationship.fromTable === fromTable ? relationship.fromTable : relationship.toTable;
  const oneSide = manySide === relationship.fromTable ? relationship.toTable : relationship.fromTable;
  const manyColumn = manySide === relationship.fromTable ? relationship.fromColumn : relationship.toColumn;
  const oneColumn = oneSide === relationship.toTable ? relationship.toColumn : relationship.fromColumn;

  const targetRows = scope.tables.get(oneSide);
  if (!targetRows) return unknownName(oneSide, oneSide);

  const key = context.row[manyColumn];
  if (key === undefined) {
    return unknownName(`${fromTable}.${manyColumn}`, `${fromTable}.${manyColumn}`);
  }

  for (const row of targetRows) {
    if (valuesEqual(row[oneColumn] ?? BLANK, key)) {
      const value = row[column];
      if (value === undefined) {
        return unknownName(`${oneSide}.${column}`, `${oneSide}.${column}`);
      }
      return value;
    }
  }

  return BLANK;
}

/** Evaluates a calculated column for one row. */
export function evaluateCalculatedColumn(
  expression: string,
  table: string,
  row: Row,
  scope: EvalScope,
): EvalResult {
  const parsed = parseExpressionOrNull(expression);
  if (!parsed) {
    return invalidArgument(`The calculated column expression could not be parsed.`, expression);
  }
  const context: EvalContext = {
    scope,
    kind: 'row',
    row,
    rowTable: table,
    iterationTable: table,
  };
  return asScalar(evaluate(parsed, context));
}

/** Evaluates a measure in the given scope. */
export function evaluateMeasureInScope(
  measure: MeasureLike,
  scope: EvalScope,
): EvalResult {
  const parsed = parseMeasure(measure);
  if (!parsed) {
    return invalidArgument(
      `The measure "${measure.name}" could not be parsed.`,
      measure.name,
    );
  }
  const context: EvalContext = {
    scope,
    kind: 'aggregate',
    stack: [measure.name],
  };
  return asScalar(evaluate(parsed, context));
}

export { BLANK, epochDayToDate, minutesToDuration };
