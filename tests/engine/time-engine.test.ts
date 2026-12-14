// The formula language and the engine, compared.
//
// The compiler turns a formula into SQL and the evaluator answers it
// directly. They are two answers to one question, and they have to be the
// same answer - otherwise a formula behaves one way in a test and another
// way in the application.
//
// The test runs the SQL against the engine the application loads and
// compares the answer with the evaluator's. A test that asserts on the SQL
// text cannot see this class of fault: the SQL can parse, run, and mean
// something else.
import '../../tests/loader.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parse } from '../../expr/parser';
import { compileFormula } from '../../expr/compiler';
import { evaluate, isError } from '../../expr/evaluator';
import { isDate, makeDate, type Value } from '../../expr/value';
import { daysSinceEpoch } from '../../expr/calendar';
import { engineOnce } from './engine';
import type { Row } from '../../expr/evaluator';

const COLUMNS = new Map<string, Map<string, string>>([
  ['Sales', new Map([['Amount', 'number'], ['OrderDate', 'date']])],
]);

/**
 * The evaluator's answer to a formula.
 *
 * The formula is read in an aggregate scope over a single row, so that a
 * formula about a date has something to read.
 */
function evaluateIn(source: string): unknown {
  const parsed = parse(source);
  if (parsed.error) return { error: parsed.error.message };
  const row: Row = {
    Amount: 10,
    OrderDate: makeDate(2024, 1, 15),
  };
  const result = evaluate(parsed.ast!, {
    scope: {
      table: 'Sales',
      rows: [row],
      tables: new Map([['Sales', [row]]]),
      relationships: [],
      measures: new Map(),
    },
    kind: 'aggregate',
  });
  if (isError(result)) {
    return { error: result.message ?? 'error' };
  }
  if (isTableValue(result)) return { table: true };
  return plain(result as Value);
}

/**
 * A value as it can be compared with the engine's.
 *
 * The evaluator answers a date as its parts and the engine answers it as a
 * moment in time, so both are reduced to the day they fall on.
 */
function plain(value: Value): unknown {
  if (isDate(value)) {
    return asDays(value.year, value.month, value.day);
  }
  return value;
}

/**
 * A date as the number of days it is from the Unix epoch.
 *
 * The two are compared as a count of days rather than as a written date,
 * because the Date object cannot hold a year beyond 275759 and the engine
 * can: the number of days is the same in both and holds for every year.
 */
function asDays(year: number, month: number, day: number): number {
  return daysSinceEpoch(year, month, day);
}

/** Whether a result is a table rather than a single value. */
function isTableValue(value: unknown): boolean {
  return (
    typeof value === 'object' &&
    value !== null &&
    'rows' in value &&
    !('year' in value)
  );
}

/**
 * The engine's answer to a formula.
 *
 * The formula is compiled and the SQL is run, so that the answer is the
 * engine's and not the compiler's idea of it.
 */
async function engineAnswers(source: string): Promise<unknown> {
  const parsed = parse(source);
  if (parsed.error) return { error: parsed.error.message };
  let sql: string;
  try {
    sql = compileFormula(parsed.ast!, { measures: new Map(), columns: COLUMNS }, 'Sales');
  } catch (error) {
    return { error: (error as Error).message };
  }
  const engine = await engineOnce();
  try {
    const rows = await engine.query(`SELECT ${sql} AS value`);
    const value = rows[0]?.value;
    if (value === null || value === undefined) return null;
    // The engine answers a date as a moment in time, and the day it falls
    // on is what the language means by it. A number that is small enough
    // to be an ordinary number is an ordinary number: only a moment in
    // time is as large as one.
    if (value instanceof Date) {
      return asDays(
        value.getUTCFullYear(),
        value.getUTCMonth() + 1,
        value.getUTCDate(),
      );
    }
    if (typeof value === 'bigint') return Number(value);
    if (typeof value === 'number' && Math.abs(value) > 1e11) {
      // A moment in time, as the number of days from the epoch. The Date
      // object cannot hold every year the engine can, so the count is made
      // from the moment itself.
      return Math.floor(value / 86_400_000);
    }
    return value as unknown;
  } catch (error) {
    return { error: (error as Error).message };
  }
}

/**
 * The dates and quantities the two are compared over.
 *
 * The formulas are the ones the language offers about time, each with the
 * arguments that a reader would write.
 */
const FORMULAS = [
  'YEAR(DATE(2024, 3, 15))',
  'MONTH(DATE(2024, 3, 15))',
  'DAY(DATE(2024, 3, 15))',
  'QUARTER(DATE(2024, 3, 15))',
  'QUARTER(DATE(2024, 7, 15))',
  'WEEKDAY(DATE(2024, 3, 15))',
  'WEEKDAY(DATE(2024, 3, 17))',
  'DATETIME(2024, 3, 15)',
  'DATEADD("day", 3, DATE(2024, 1, 31))',
  'DATEADD("month", 1, DATE(2024, 1, 31))',
  'DATEADD("month", -1, DATE(2024, 3, 31))',
  'DATEADD("year", 1, DATE(2024, 2, 29))',
  'DATEADD("week", 2, DATE(2024, 1, 1))',
  'DATEDIFF("day", DATE(2024, 1, 1), DATE(2024, 3, 15))',
  'DATEDIFF("month", DATE(2024, 1, 1), DATE(2024, 3, 15))',
  'DATEDIFF("month", DATE(2024, 1, 31), DATE(2024, 2, 28))',
  'DATEDIFF("year", DATE(2020, 1, 1), DATE(2024, 3, 15))',
  'DATEDIFF("quarter", DATE(2024, 1, 1), DATE(2024, 7, 1))',
  'DATEDIFF("week", DATE(2024, 1, 1), DATE(2024, 1, 29))',
  '2 ^ 10',
  '2 ^ 3 ^ 2',
  '-2 ^ 2',
  '2 ^ 0.5',
];

test('the engine and the evaluator answer a formula about time the same way', async () => {
  const differences: string[] = [];
  for (const formula of FORMULAS) {
    const evaluated = evaluateIn(formula);
    const answered = await engineAnswers(formula);
    const same = JSON.stringify(evaluated) === JSON.stringify(answered);
    if (!same) {
      differences.push(
        `${formula}: the evaluator says ${JSON.stringify(evaluated)}, the engine says ${JSON.stringify(answered)}`,
      );
    }
  }
  assert.deepEqual(differences, [], 'the two answers disagree');
});

test('the compiler refuses a year the engine would refuse', () => {
  // The engine's own error is a message about SQL, and the reader is told
  // what went wrong inside the engine rather than what is wrong with the
  // formula. The formula has to be refused before it reaches the engine.
  const parsed = parse('DATETIME(2024, 13, 1)');
  assert.equal(parsed.error, undefined);
  assert.throws(
    () => compileFormula(parsed.ast!, { measures: new Map(), columns: COLUMNS }, 'Sales'),
    /month/i,
    'a month outside the year was compiled into a query that fails at run time',
  );
});

test('the compiler refuses a day the month does not have', () => {
  const parsed = parse('DATETIME(2024, 2, 30)');
  assert.equal(parsed.error, undefined);
  assert.throws(
    () => compileFormula(parsed.ast!, { measures: new Map(), columns: COLUMNS }, 'Sales'),
    /day/i,
    'a day the month does not have was compiled into a query that fails at run time',
  );
});

test('the compiler refuses a year, a month or a day that is not a whole number', () => {
  for (const formula of [
    'DATETIME("2024", 1, 1)',
    'DATETIME(TRUE, 1, 1)',
    'DATETIME(2024, 1.5, 1)',
    'DATETIME(2024, 1, 1.5)',
  ]) {
    const parsed = parse(formula);
    assert.equal(parsed.error, undefined, `${formula} did not even parse`);
    assert.throws(
      () => compileFormula(parsed.ast!, { measures: new Map(), columns: COLUMNS }, 'Sales'),
      /number|whole/i,
      `${formula} was compiled into a query that means something else`,
    );
  }
});

/**
 * The formulas about dates in the years the Date object cannot hold.
 *
 * The Date object remaps the years 0 to 99 to the years 1900 to 1999,
 * and it holds no year beyond 275759. A formula about a date has to mean
 * the same thing in every year, and the two are compared here.
 */
const OUTSIDE_THE_DATE_OBJECT = [
  'YEAR(DATE(50, 1, 1))',
  'MONTH(DATE(50, 1, 1))',
  'DAY(DATE(50, 1, 1))',
  'WEEKDAY(DATE(50, 1, 1))',
  'WEEKDAY(DATE(99, 12, 31))',
  'WEEKDAY(DATE(1, 1, 1))',
  'DATEDIFF("day", DATE(50, 1, 1), DATE(101, 1, 1))',
  'DATEADD("day", 1, DATE(50, 1, 1))',
  'DATEADD("month", 1, DATE(50, 1, 31))',
  'WEEKDAY(DATE(294246, 1, 1))',
  'DATEADD("year", 1, DATE(294000, 1, 1))',
];

test('the engine and the evaluator answer the same way outside the years the Date object holds', async () => {
  const differences: string[] = [];
  for (const formula of OUTSIDE_THE_DATE_OBJECT) {
    const evaluated = evaluateIn(formula);
    const answered = await engineAnswers(formula);
    if (JSON.stringify(evaluated) !== JSON.stringify(answered)) {
      differences.push(
        `${formula}: the evaluator says ${JSON.stringify(evaluated)}, the engine says ${JSON.stringify(answered)}`,
      );
    }
  }
  assert.deepEqual(differences, [], 'the two answers disagree');
});

test('the day of the week of a year the Date object cannot hold is a number', () => {
  // The day of the week of a date that has no day in it is a number and
  // not nothing: the reader is told the date is wrong rather than shown an
  // empty chart.
  const weekday = evaluateIn('WEEKDAY(DATE(294246, 1, 1))');
  assert.equal(typeof weekday, 'number', 'the day of the week is not a number');
});

test('a year the engine cannot hold is refused by the language', () => {
  // The engine refuses a year it cannot hold as a message about SQL, and
  // the reader is shown that message word for word. The language refuses
  // it first, so the reader is told what is wrong with the formula.
  const parsed = parse('DATE(300000, 1, 1)');
  assert.notEqual(parsed.error, undefined, 'the date was accepted');
  assert.throws(
    () => compileFormula(parse('DATETIME(300000, 1, 1)').ast!, {
      measures: new Map(),
      columns: COLUMNS,
    }, 'Sales'),
    /year/i,
    'the date was compiled into a query the engine refuses',
  );
});
