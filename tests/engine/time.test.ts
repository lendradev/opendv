// Time intelligence.
//
// The language can ask a question about time: what year a date falls in,
// how many months separate two dates, when a date falls a month later. The
// tests here cover the rules the language promises, because the rules are
// where the meaning lives: a month is a place on the calendar, a week is a
// span of seven days, and the two are counted differently.
import '../../tests/loader.mjs';

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { parse } from '../../expr/parser';
import {
  evaluate,
  evaluateCalculatedColumn,
  findMeasureCycle,
  isError,
  type EvalScope,
  type Row,
} from '../../expr/evaluator';
import { isBlank, isDate, makeDate, type Value } from '../../expr/value';

/** A scope with no rows at all. */
function scopeOf(): EvalScope {
  return {
    table: 'Sales',
    rows: [],
    tables: new Map(),
    relationships: [],
    measures: new Map(),
  };
}

/** A scope holding one row with a date in it. */
function scopeWithDate(year: number, month: number, day: number): EvalScope {
  const rows: Row[] = [{ OrderDate: makeDate(year, month, day) }];
  return {
    table: 'Sales',
    rows,
    tables: new Map([['Sales', rows]]),
    relationships: [],
    measures: new Map(),
  };
}

/** Evaluates a formula in an aggregate context. */
function evalIn(source: string, scope: EvalScope): Value | Error {
  const parsed = parse(source);
  assert.ok(parsed.ast, `expected "${source}" to parse, got: ${parsed.error?.message}`);
  const result = evaluate(parsed.ast, { scope, kind: 'aggregate' });
  return isError(result) ? result : (result as Value);
}

/** Evaluates a formula in a row context over the first row of a scope. */
function rowIn(source: string, scope: EvalScope): Value | Error {
  const parsed = parse(source);
  assert.ok(parsed.ast, `expected "${source}" to parse, got: ${parsed.error?.message}`);
  const result = evaluate(parsed.ast, {
    scope,
    kind: 'row',
    row: scope.rows[0],
    rowTable: 'Sales',
  });
  return isError(result) ? result : (result as Value);
}

/** Evaluates a formula and returns the date it produced. */
function dateIn(
  source: string,
  scope: EvalScope,
): { year: number; month: number; day: number } {
  const result = rowIn(source, scope);
  assert.ok(!isError(result), `expected "${source}" to work, got: ${(result as Error).message}`);
  assert.ok(isDate(result as Value), `expected "${source}" to produce a date`);
  const date = result as { year: number; month: number; day: number };
  return { year: date.year, month: date.month, day: date.day };
}

test('YEAR, MONTH and DAY read a plain date', () => {
  const scope = scopeOf();
  assert.equal(evalIn('YEAR(DATE(2024, 3, 31))', scope), 2024);
  assert.equal(evalIn('MONTH(DATE(2024, 3, 31))', scope), 3);
  assert.equal(evalIn('DAY(DATE(2024, 3, 31))', scope), 31);
});

test('YEAR, MONTH and DAY read a column of dates', () => {
  const scope = scopeWithDate(2024, 3, 31);
  assert.equal(rowIn('YEAR(OrderDate)', scope), 2024);
  assert.equal(rowIn('MONTH(OrderDate)', scope), 3);
  assert.equal(rowIn('DAY(OrderDate)', scope), 31);
});

test('QUARTER reads the quarter a month falls in', () => {
  const scope = scopeOf();
  assert.equal(evalIn('QUARTER(DATE(2024, 1, 15))', scope), 1);
  assert.equal(evalIn('QUARTER(DATE(2024, 3, 31))', scope), 1);
  assert.equal(evalIn('QUARTER(DATE(2024, 4, 1))', scope), 2);
  assert.equal(evalIn('QUARTER(DATE(2024, 12, 31))', scope), 4);
});

test('WEEKDAY counts Sunday as 1 and Monday as 2', () => {
  const scope = scopeOf();
  // 2024-03-03 is a Sunday and 2024-03-04 is the Monday after it.
  assert.equal(evalIn('WEEKDAY(DATE(2024, 3, 3))', scope), 1);
  assert.equal(evalIn('WEEKDAY(DATE(2024, 3, 4))', scope), 2);
  assert.equal(evalIn('WEEKDAY(DATE(2024, 3, 9))', scope), 7);
});

test('DATEADD moves a date by a number of intervals', () => {
  const scope = scopeOf();
  assert.deepEqual(dateIn('DATEADD("month", 3, DATE(2024, 1, 15))', scope), {
    year: 2024,
    month: 4,
    day: 15,
  });
  assert.deepEqual(dateIn('DATEADD("day", 10, DATE(2024, 1, 31))', scope), {
    year: 2024,
    month: 2,
    day: 10,
  });
  assert.deepEqual(dateIn('DATEADD("week", 2, DATE(2024, 1, 1))', scope), {
    year: 2024,
    month: 1,
    day: 15,
  });
  assert.deepEqual(dateIn('DATEADD("quarter", 1, DATE(2024, 1, 15))', scope), {
    year: 2024,
    month: 4,
    day: 15,
  });
  assert.deepEqual(dateIn('DATEADD("year", 1, DATE(2024, 1, 15))', scope), {
    year: 2025,
    month: 1,
    day: 15,
  });
});

test('DATEADD reads the interval without regard to case', () => {
  const scope = scopeOf();
  assert.deepEqual(dateIn('DATEADD("Month", 1, DATE(2024, 1, 15))', scope), {
    year: 2024,
    month: 2,
    day: 15,
  });
});

test('DATEADD moves a date backwards when the count is negative', () => {
  const scope = scopeOf();
  assert.deepEqual(dateIn('DATEADD("month", -3, DATE(2024, 4, 15))', scope), {
    year: 2024,
    month: 1,
    day: 15,
  });
  assert.deepEqual(dateIn('DATEADD("day", -10, DATE(2024, 1, 31))', scope), {
    year: 2024,
    month: 1,
    day: 21,
  });
});

test('DATEADD leaves the date alone when the count is zero', () => {
  const scope = scopeOf();
  assert.deepEqual(dateIn('DATEADD("month", 0, DATE(2024, 1, 15))', scope), {
    year: 2024,
    month: 1,
    day: 15,
  });
  assert.deepEqual(dateIn('DATEADD("year", 0, DATE(2024, 1, 15))', scope), {
    year: 2024,
    month: 1,
    day: 15,
  });
});

test('DATEADD clamps the day to the month it lands in', () => {
  const scope = scopeOf();
  // The 31st of January has no counterpart in February, so the date lands
  // on the last day of February.
  assert.deepEqual(dateIn('DATEADD("month", 1, DATE(2024, 1, 31))', scope), {
    year: 2024,
    month: 2,
    day: 29,
  });
  assert.deepEqual(dateIn('DATEADD("month", 1, DATE(2023, 1, 31))', scope), {
    year: 2023,
    month: 2,
    day: 28,
  });
});

test('DATEADD moves a column of dates', () => {
  const scope = scopeWithDate(2024, 1, 31);
  assert.deepEqual(dateIn('DATEADD("month", 1, OrderDate)', scope), {
    year: 2024,
    month: 2,
    day: 29,
  });
});

test('DATEDIFF counts the months between two dates on the calendar', () => {
  const scope = scopeOf();
  // March is two months after January, however the days fall.
  assert.equal(evalIn('DATEDIFF("month", DATE(2024, 1, 1), DATE(2024, 3, 31))', scope), 2);
  assert.equal(evalIn('DATEDIFF("month", DATE(2024, 1, 31), DATE(2024, 2, 28))', scope), 1);
  assert.equal(evalIn('DATEDIFF("month", DATE(2024, 1, 31), DATE(2024, 3, 30))', scope), 2);
});

test('DATEDIFF counts the days and the weeks between two dates', () => {
  const scope = scopeOf();
  assert.equal(evalIn('DATEDIFF("day", DATE(2024, 1, 1), DATE(2024, 1, 31))', scope), 30);
  assert.equal(evalIn('DATEDIFF("week", DATE(2024, 1, 1), DATE(2024, 1, 29))', scope), 4);
  assert.equal(evalIn('DATEDIFF("week", DATE(2024, 1, 1), DATE(2024, 1, 28))', scope), 3);
});

test('DATEDIFF gives a negative number when the end comes first', () => {
  const scope = scopeOf();
  assert.equal(evalIn('DATEDIFF("month", DATE(2024, 3, 31), DATE(2024, 1, 1))', scope), -2);
  assert.equal(evalIn('DATEDIFF("day", DATE(2024, 3, 31), DATE(2024, 1, 1))', scope), -90);
});

test('DATEDIFF is zero between a date and itself', () => {
  const scope = scopeOf();
  assert.equal(evalIn('DATEDIFF("month", DATE(2024, 1, 1), DATE(2024, 1, 1))', scope), 0);
  assert.equal(evalIn('DATEDIFF("day", DATE(2024, 1, 1), DATE(2024, 1, 1))', scope), 0);
});

test('DATETIME builds a date at midnight', () => {
  const scope = scopeOf();
  assert.deepEqual(dateIn('DATETIME(2024, 3, 31)', scope), {
    year: 2024,
    month: 3,
    day: 31,
  });
});

test('a date function given a number says what it needs', () => {
  const scope = scopeOf();
  const result = evalIn('YEAR(42)', scope);
  assert.ok(result instanceof Error, 'expected an error');
  assert.match((result as Error).message, /needs a date/);
});

test('DATEADD given a number instead of a date says what it needs', () => {
  const scope = scopeOf();
  const result = evalIn('DATEADD("month", 3, 42)', scope);
  assert.ok(result instanceof Error, 'expected an error');
  assert.match((result as Error).message, /needs a date to move/);
});

test('DATEDIFF given a number instead of a date says what it needs', () => {
  const scope = scopeOf();
  const result = evalIn('DATEDIFF("month", DATE(2024, 1, 1), 42)', scope);
  assert.ok(result instanceof Error, 'expected an error');
  assert.match((result as Error).message, /needs a date to count to/);
});

test('an interval that is not one of the offered names is refused', () => {
  const scope = scopeOf();
  const result = evalIn('DATEADD("fortnight", 3, DATE(2024, 1, 1))', scope);
  assert.ok(result instanceof Error, 'expected an error');
  assert.match((result as Error).message, /not an interval/);
});

test('an interval given as a number is refused', () => {
  const scope = scopeOf();
  const result = evalIn('DATEADD(3, 3, DATE(2024, 1, 1))', scope);
  assert.ok(result instanceof Error, 'expected an error');
  assert.match((result as Error).message, /interval name in text/);
});

test('a time function given the wrong number of arguments is refused', () => {
  const scope = scopeOf();
  for (const source of [
    'YEAR(DATE(2024, 1, 1), DATE(2024, 1, 2))',
    'DATEADD("month", 1)',
    'DATEDIFF("month", DATE(2024, 1, 1))',
    'DATETIME(2024, 1)',
  ]) {
    const result = evalIn(source, scope);
    assert.ok(result instanceof Error, `expected "${source}" to be refused`);
    assert.match((result as Error).message, /takes exactly/);
  }
});

test('a date function given a blank gives a blank', () => {
  const scope = scopeOf();
  const result = evalIn('YEAR(BLANK())', scope);
  assert.ok(isBlank(result as Value), 'expected a blank');
});

test('a time function works in a calculated column', () => {
  const scope = scopeWithDate(2024, 3, 31);
  const result = evaluateCalculatedColumn(
    'YEAR(OrderDate)',
    'Sales',
    { OrderDate: makeDate(2024, 3, 31) },
    scope,
  );
  assert.equal(result, 2024);
});

test('the power operator raises a number to another', () => {
  const scope = scopeOf();
  assert.equal(evalIn('2 ^ 3', scope), 8);
  assert.equal(evalIn('2 ^ 0.5', scope), Math.sqrt(2));
});

test('the interval of a DATEADD is not read as the name of a measure', () => {
  // The interval is written in text. A measure that happens to be called
  // "month" is a different thing, and the formula does not refer to it.
  const cycle = findMeasureCycle([
    { name: 'month', expression: 'Shipped' },
    { name: 'Shipped', expression: 'DATEADD("month", 3, Sales.OrderDate)' },
  ]);
  assert.equal(cycle, null, 'expected no cycle');
});
