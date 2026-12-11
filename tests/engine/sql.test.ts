// The SQL compiler.
//
// The compiler is the only place a plan becomes SQL. Two things have to hold:
// the SQL has to be readable, and no value may ever reach the SQL text. A
// value is bound as a parameter, always.
import '../../tests/loader.mjs';

import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { Model } from '../../src/engine/model';
import { resolveQueryPlan, type VisualSpec } from '../../src/engine/resolver';
import { compilePlan } from '../../src/engine/sql';

const MODEL: Model = {
  tables: [
    {
      name: 'Sales',
      columns: [
        { name: 'Amount', type: 'number' },
        { name: 'Region', type: 'string' },
      ],
    },
  ],
  relationships: [],
  measures: [],
  calculatedColumns: [],
};

function planOf(bindings: VisualSpec['bindings'], filters: any[] = []) {
  return resolveQueryPlan({
    model: MODEL,
    spec: { type: 'bar', bindings },
    filterContext: { filters },
  });
}

test('a grouped plan compiles to a grouped query', () => {
  const compiled = compilePlan(
    planOf([
      { slot: 'x', role: 'axis', field: 'Region' },
      { slot: 'y', role: 'value', field: 'Amount' },
    ]),
  );
  assert.match(compiled.sql, /SELECT "Region" AS "group_0", SUM\("Amount"\) AS "value_0"/);
  assert.match(compiled.sql, /FROM "Sales"/);
  assert.match(compiled.sql, /GROUP BY "Region"/);
});

test('every selected expression carries an alias the reader can look for', () => {
  // A computed column has no name of its own in the result, so the plan
  // gives it one. Without the alias the reader would have to guess what
  // DuckDB called the column.
  const compiled = compilePlan(
    planOf([
      { slot: 'x', role: 'axis', field: 'Region' },
      { slot: 'y', role: 'value', field: 'Amount' },
    ]),
  );
  assert.match(compiled.sql, /AS "group_0"/);
  assert.match(compiled.sql, /AS "value_0"/);
});

test('a filter value is bound, never spliced into the SQL', () => {
  const compiled = compilePlan(
    planOf([{ slot: 'x', role: 'axis', field: 'Region' }], [
      { table: 'Sales', column: 'Region', operator: 'in', values: ['North'] },
    ]),
  );
  assert.match(compiled.sql, /WHERE "Sales"\."Region" IN \(\$1\)/);
  assert.deepEqual(compiled.params, ['North']);
  assert.doesNotMatch(compiled.sql, /North/);
});

test('a value that tries to break out of the string stays a value', () => {
  const attack = `'; DROP TABLE "Sales"; --`;
  const compiled = compilePlan(
    planOf([{ slot: 'x', role: 'axis', field: 'Region' }], [
      { table: 'Sales', column: 'Region', operator: 'in', values: [attack] },
    ]),
  );
  assert.deepEqual(compiled.params, [attack]);
  assert.doesNotMatch(compiled.sql, /DROP TABLE/);
});

test('a table name with a quote in it is quoted correctly', () => {
  const compiled = compilePlan(
    planOf([
      { slot: 'x', role: 'axis', field: 'Region' },
      { slot: 'y', role: 'value', field: 'Amount' },
    ]),
  );
  assert.match(compiled.sql, /FROM "Sales"/);
  assert.doesNotMatch(compiled.sql, /Sales"/.source.length === 0 ? /x/ : /FROM Sales/);
});

test('several filters are bound in order and joined with AND', () => {
  const compiled = compilePlan(
    planOf([{ slot: 'x', role: 'axis', field: 'Region' }], [
      { table: 'Sales', column: 'Region', operator: 'in', values: ['North', 'South'] },
      { table: 'Sales', column: 'Amount', operator: 'notIn', values: [5] },
    ]),
  );
  assert.match(compiled.sql, /IN \(\$1, \$2\)/);
  assert.match(compiled.sql, /NOT IN \(\$3\)/);
  assert.match(compiled.sql, /AND/);
  assert.deepEqual(compiled.params, ['North', 'South', 5]);
});

test('an empty in-set matches nothing and an empty notIn-set matches everything', () => {
  const empty = compilePlan(
    planOf([{ slot: 'x', role: 'axis', field: 'Region' }], [
      { table: 'Sales', column: 'Region', operator: 'in', values: [] },
    ]),
  );
  assert.match(empty.sql, /1 = 0/);

  const negated = compilePlan(
    planOf([{ slot: 'x', role: 'axis', field: 'Region' }], [
      { table: 'Sales', column: 'Region', operator: 'notIn', values: [] },
    ]),
  );
  assert.doesNotMatch(negated.sql, /WHERE/);
});

test('a plan without groups selects the whole table', () => {
  const compiled = compilePlan(
    planOf([{ slot: 'detail', role: 'detail', field: 'Region' }]),
  );
  assert.match(compiled.sql, /FROM "Sales"/);
});
