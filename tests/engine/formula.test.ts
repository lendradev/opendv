// The formula language: parsing and evaluation.
//
// The tests here check the semantics the language promises, not the shape of
// the implementation. A test that only checks that a number came back would
// pass against a language that gets BLANK wrong, which is the failure that
// matters.
import '../../tests/loader.mjs';

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { parse } from '../../expr/parser';
import {
  evaluate,
  evaluateCalculatedColumn,
  evaluateMeasureInScope,
  findMeasureCycle,
  isError,
  type EvalScope,
  type Row,
} from '../../expr/evaluator';
import { BLANK, isBlank, type Value } from '../../expr/value';

function scopeOf(overrides: Partial<EvalScope> = {}): EvalScope {
  return {
    table: 'Sales',
    rows: [],
    tables: new Map<string, Row[]>(),
    relationships: [],
    measures: new Map(),
    ...overrides,
  };
}

function evalIn(source: string, scope: EvalScope): Value | Error {
  const parsed = parse(source);
  assert.ok(parsed.ast, `expected "${source}" to parse, got: ${parsed.error?.message}`);
  const result = evaluate(parsed.ast, { scope, kind: 'aggregate' });
  if (isError(result)) return result;
  assert.ok(
    !(typeof result === 'object' && result !== null && 'rows' in result),
    `"${source}" produced a table`,
  );
  return result as Value;
}

test('parses the literal forms', () => {
  const cases: [string, unknown][] = [
    ['42', 42],
    ['3.5', 3.5],
    ['"hello"', 'hello'],
    ['true', true],
    ['false', false],
    ['BLANK()', BLANK],
  ];
  for (const [source, expected] of cases) {
    const parsed = parse(source);
    assert.ok(parsed.ast, `expected "${source}" to parse`);
    const result = evaluate(parsed.ast, { scope: scopeOf(), kind: 'aggregate' });
    assert.deepEqual(result, expected, `literal ${source}`);
  }
});

test('reports a parse error with a position instead of guessing', () => {
  const parsed = parse('1 +');
  assert.ok(parsed.error, 'expected a parse error');
  assert.equal(typeof parsed.error.position, 'number');
  assert.equal(parsed.ast, undefined);
});

test('arithmetic follows the blank rules', () => {
  const scope = scopeOf();
  assert.ok(isBlank(evalIn('BLANK() + 1', scope) as Value));
  assert.ok(isBlank(evalIn('1 + BLANK()', scope) as Value));
  assert.ok(isBlank(evalIn('BLANK() * 5', scope) as Value));
  assert.equal(evalIn('2 + 3', scope), 5);
});

test('division by zero is an error, not infinity', () => {
  const result = evalIn('1 / 0', scopeOf());
  assert.ok(result instanceof Error, 'expected an error');
  assert.match((result as Error).message, /Division by zero/);
});

test('BLANK is distinct from zero and from the empty string', () => {
  const scope = scopeOf();
  assert.notEqual(evalIn('BLANK()', scope), 0);
  assert.notEqual(evalIn('BLANK()', scope), '');
  assert.ok(isBlank(evalIn('BLANK()', scope) as Value));
});

test('equality treats BLANK as equal to BLANK and different from everything else', () => {
  const scope = scopeOf();
  assert.equal(evalIn('BLANK() = BLANK()', scope), true);
  assert.equal(evalIn('BLANK() = 0', scope), false);
  assert.equal(evalIn('BLANK() = ""', scope), false);
  assert.equal(evalIn('BLANK() != 1', scope), true);
});

test('ordering never places a blank before or after a value', () => {
  const scope = scopeOf();
  assert.equal(evalIn('BLANK() < 1', scope), false);
  assert.equal(evalIn('BLANK() > 1', scope), false);
  assert.equal(evalIn('BLANK() <= 1', scope), false);
  assert.equal(evalIn('BLANK() >= 1', scope), false);
});

test('boolean logic is three-valued', () => {
  const scope = scopeOf();
  assert.equal(evalIn('FALSE && BLANK()', scope), false);
  assert.equal(evalIn('TRUE || BLANK()', scope), true);
  assert.ok(isBlank(evalIn('BLANK() && TRUE', scope) as Value));
  assert.ok(isBlank(evalIn('BLANK() || FALSE', scope) as Value));
  assert.ok(isBlank(evalIn('NOT BLANK()', scope) as Value));
});

test('a column cannot be used directly in an aggregate context', () => {
  const scope = scopeOf({
    table: 'Sales',
    rows: [{ Amount: 10 }],
    tables: new Map([['Sales', [{ Amount: 10 }]]]),
  });
  const result = evalIn('Amount', scope);
  assert.ok(result instanceof Error, 'expected a context error');
  assert.match((result as Error).message, /aggregate context/);
});

test('an aggregate in a row context is an error', () => {
  const scope = scopeOf({
    table: 'Sales',
    rows: [{ Amount: 10 }],
    tables: new Map([['Sales', [{ Amount: 10 }]]]),
  });
  const parsed = parse('SUM(Amount)');
  assert.ok(parsed.ast);
  const result = evaluate(parsed.ast, {
    scope,
    kind: 'row',
    row: { Amount: 10 },
    rowTable: 'Sales',
  });
  assert.ok(result instanceof Error, 'expected a context error');
  assert.match((result as Error).message, /row context/);
});

test('SUM over an empty set is BLANK, COUNT is 0', () => {
  const scope = scopeOf({ table: 'Sales', rows: [] });
  assert.ok(isBlank(evalIn('SUM(Amount)', scope) as Value));
  assert.equal(evalIn('COUNT(Amount)', scope), 0);
  assert.equal(evalIn('COUNTROWS(Sales)', scope), 0);
});

test('SUM over only blanks is BLANK', () => {
  const scope = scopeOf({
    table: 'Sales',
    rows: [{ Amount: BLANK }, { Amount: BLANK }],
    tables: new Map([['Sales', [{ Amount: BLANK }, { Amount: BLANK }]]]),
  });
  assert.ok(isBlank(evalIn('SUM(Amount)', scope) as Value));
  assert.equal(evalIn('COUNT(Amount)', scope), 0);
});

test('AVG divides by the count of non-blank values', () => {
  const scope = scopeOf({
    table: 'Sales',
    rows: [{ Amount: 10 }, { Amount: 20 }, { Amount: BLANK }],
    tables: new Map([
      ['Sales', [{ Amount: 10 }, { Amount: 20 }, { Amount: BLANK }]],
    ]),
  });
  assert.equal(evalIn('AVG(Amount)', scope), 15);
  assert.equal(evalIn('SUM(Amount)', scope), 30);
  assert.equal(evalIn('COUNT(Amount)', scope), 2);
});

test('MIN and MAX skip blanks', () => {
  const scope = scopeOf({
    table: 'Sales',
    rows: [{ Amount: 10 }, { Amount: BLANK }, { Amount: 5 }],
    tables: new Map([
      ['Sales', [{ Amount: 10 }, { Amount: BLANK }, { Amount: 5 }]],
    ]),
  });
  assert.equal(evalIn('MIN(Amount)', scope), 5);
  assert.equal(evalIn('MAX(Amount)', scope), 10);
});

test('FILTER keeps the rows whose predicate is true', () => {
  const scope = scopeOf({
    table: 'Sales',
    rows: [{ Amount: 10 }, { Amount: 20 }],
    tables: new Map([
      [
        'Sales',
        [
          { Amount: 10, Region: 'North' },
          { Amount: 20, Region: 'South' },
        ],
      ],
    ]),
  });
  const parsed = parse('FILTER(Sales, Sales.Region = "North")');
  assert.ok(parsed.ast);
  const result = evaluate(parsed.ast, { scope, kind: 'aggregate' });
  assert.ok(
    result !== null && typeof result === 'object' && 'rows' in result,
    'expected a table result',
  );
  const rows = (result as { rows: Row[] }).rows;
  assert.equal(rows.length, 1);
  assert.equal(rows[0].Amount, 10);
});

test('a measure reads the scope it is evaluated against', () => {
  const scope = scopeOf({
    table: 'Sales',
    rows: [{ Amount: 10 }, { Amount: 20 }],
    tables: new Map([
      ['Sales', [{ Amount: 10 }, { Amount: 20 }]],
    ]),
    measures: new Map([['Total', { name: 'Total', expression: 'SUM(Amount)' }]]),
  });
  assert.equal(evalIn('Total', scope), 30);
});

test('a measure may refer to another measure', () => {
  const scope = scopeOf({
    table: 'Sales',
    rows: [{ Amount: 10 }, { Amount: 20 }],
    tables: new Map([
      ['Sales', [{ Amount: 10 }, { Amount: 20 }]],
    ]),
    measures: new Map([
      ['Total', { name: 'Total', expression: 'SUM(Amount)' }],
      ['Average', { name: 'Average', expression: 'Total / 2' }],
    ]),
  });
  assert.equal(evalIn('Average', scope), 15);
});

test('a circular measure reference is reported, not looped on', () => {
  const cycle = findMeasureCycle([
    { name: 'A', expression: 'B + 1' },
    { name: 'B', expression: 'A + 1' },
  ]);
  assert.ok(cycle, 'expected a cycle');
  assert.deepEqual(cycle, ['A', 'B', 'A']);
});

test('evaluating a measure in scope reports a cycle instead of recursing', () => {
  const scope = scopeOf({
    measures: new Map([
      ['A', { name: 'A', expression: 'B + 1' }],
      ['B', { name: 'B', expression: 'A + 1' }],
    ]),
  });
  const result = evaluateMeasureInScope({ name: 'A', expression: 'B + 1' }, scope);
  assert.ok(result instanceof Error, 'expected a circular reference error');
  assert.match((result as Error).message, /circular/i);
});

test('a calculated column is evaluated per row', () => {
  const scope = scopeOf({
    table: 'Sales',
    rows: [{ Amount: 10, Tax: 1 }],
    tables: new Map([['Sales', [{ Amount: 10, Tax: 1 }]]]),
  });
  const result = evaluateCalculatedColumn(
    'Amount * Tax',
    'Sales',
    { Amount: 10, Tax: 1 },
    scope,
  );
  assert.equal(result, 10);
});

test('a date literal produces a date value', () => {
  const parsed = parse('DATE(2026, 12, 11)');
  assert.ok(parsed.ast);
  const result = evaluate(parsed.ast, { scope: scopeOf(), kind: 'aggregate' });
  assert.ok(!isError(result), 'expected a value, not an error');
  assert.ok(
    typeof result === 'object' && result !== null && 'year' in result,
    'expected a date value',
  );
});

test('string concatenation propagates blanks', () => {
  const scope = scopeOf();
  assert.equal(evalIn('"a" & "b"', scope), 'ab');
  assert.ok(isBlank(evalIn('"a" & BLANK()', scope) as Value));
});
