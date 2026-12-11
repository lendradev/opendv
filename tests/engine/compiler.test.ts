// Compiling a formula into SQL.
//
// A measure is written in the formula language and used in a query. The
// compiler is the step in between, and this test covers what it produces.
import '../../tests/loader.mjs';

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { compileFormula, CompileError } from '../../expr/compiler';
import { parse } from '../../expr/parser';
import type { Measure } from '../../src/engine/model';

const MEASURES = new Map<string, Measure>([
  ['Total Sales', { name: 'Total Sales', expression: 'SUM(Sales.Amount)' }],
  [
    'Average Sale',
    { name: 'Average Sale', expression: 'AVERAGE(Sales.Amount)' },
  ],
  [
    'Big Sales',
    {
      name: 'Big Sales',
      expression: 'IF(Sales.Amount > 100, 1, 0)',
    },
  ],
]);

const COLUMNS = new Map([
  [
    'Sales',
    new Map([
      ['Amount', 'Amount'],
      ['Region', 'Region'],
    ]),
  ],
]);

const CONTEXT = { measures: MEASURES, columns: COLUMNS };

/** Compiles an expression, reading it in the formula language first. */
function compile(source: string, table = 'Sales'): string {
  const parsed = parse(source);
  assert.ok(parsed.ast, `the formula should parse: ${parsed.error?.message}`);
  return compileFormula(parsed.ast, CONTEXT, table);
}

test('a sum of a column becomes a sum in SQL', () => {
  assert.equal(compile('SUM(Sales.Amount)'), 'SUM("Sales"."Amount")');
});

test('a bare column is qualified with the table it is read from', () => {
  assert.equal(compile('Amount'), '"Sales"."Amount"');
});

test('a number and a string keep their meaning', () => {
  assert.equal(compile('42'), '42');
  assert.equal(compile('"North"'), "'North'");
  assert.equal(compile('TRUE'), 'TRUE');
  assert.equal(compile('BLANK'), 'NULL');
});

test('an arithmetic expression is grouped so the order is kept', () => {
  assert.equal(
    compile('Sales.Amount * 2 + 1'),
    '(("Sales"."Amount" * 2) + 1)',
  );
});

test('a division by zero is prevented rather than attempted', () => {
  // The engine has no way to divide by zero, so the compiler refuses the
  // expression instead of producing a query that fails at run time.
  assert.throws(() => compile('1 / 0'), CompileError);
});

test('a conditional becomes a case expression', () => {
  assert.equal(
    compile('IF(Sales.Amount > 100, 1, 0)'),
    'CASE WHEN ("Sales"."Amount" > 100) THEN 1 ELSE 0 END',
  );
});

test('a measure is compiled into the SQL that produces its value', () => {
  assert.equal(compile('[Total Sales]'), 'SUM("Sales"."Amount")');
});

test('a measure whose name has spaces is written in brackets', () => {
  // The name is one name, not two words, so the compiler can tell it apart
  // from a column.
  assert.equal(compile('[Total Sales]'), 'SUM("Sales"."Amount")');
});

test('an aggregate cannot contain another aggregate', () => {
  // The engine would reject the query, so the formula is refused instead.
  assert.throws(() => compile('SUM([Total Sales])'), CompileError);
});

test('an unknown function is refused rather than guessed at', () => {
  assert.throws(() => compile('MAGIC(Sales.Amount)'), CompileError);
});

test('a function called with the wrong number of arguments is refused', () => {
  assert.throws(() => compile('SUM(Sales.Amount, Sales.Region)'), CompileError);
});
