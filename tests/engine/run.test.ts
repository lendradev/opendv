// Running a visual.
//
// This is the path the whole project is built around: a visual names fields,
// the resolver turns that into a query plan, the plan is executed, and the
// result comes back as the shape a chart draws.
//
// The visual never sees a table, a column, or a row. It only ever receives
// categories and values.
import '../../tests/loader.mjs';

import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { Model } from '../../src/engine/model';
import { runVisual } from '../../src/lib/visual/run';
import type { EngineHandle, EngineRow } from '../../src/lib/engine/client';

const MODEL: Model = {
  tables: [
    {
      name: 'Sales',
      columns: [
        { name: 'Region', type: 'string' },
        { name: 'Amount', type: 'number' },
      ],
    },
  ],
  relationships: [],
  measures: [],
  calculatedColumns: [],
};

/** An engine that answers with the rows it is given. */
function engineReturning(rows: EngineRow[]): EngineHandle {
  return {
    async query() {
      return rows;
    },
    async loadCsv() {},
    async rows() {
      return [];
    },
    async distinctValues() {
      return [];
    },
    dispose() {},
  };
}

test('a bar visual reads its categories and its values', async () => {
  const handle = engineReturning([
    { group_0: 'North', value_0: 48200 },
    { group_0: 'South', value_0: 31500 },
  ]);

  const data = await runVisual(
    handle,
    MODEL,
    {
      type: 'bar',
      bindings: [
        { slot: 'x', role: 'axis', field: 'Region' },
        { slot: 'y', role: 'value', field: 'Amount' },
      ],
    },
    'Sales',
  );

  assert.deepEqual(data.categories, ['North', 'South']);
  assert.equal(data.series.length, 1);
  assert.deepEqual(data.series[0].values, [48200, 31500]);
});

test('a value that is not a number becomes a gap, not a zero', async () => {
  const handle = engineReturning([
    { group_0: 'North', value_0: 100 },
    { group_0: 'South', value_0: null },
  ]);

  const data = await runVisual(
    handle,
    MODEL,
    {
      type: 'bar',
      bindings: [
        { slot: 'x', role: 'axis', field: 'Region' },
        { slot: 'y', role: 'value', field: 'Amount' },
      ],
    },
    'Sales',
  );

  assert.deepEqual(data.series[0].values, [100, null]);
});

test('a blank category reads as blank rather than as an empty label', async () => {
  const handle = engineReturning([{ group_0: null, value_0: 5 }]);

  const data = await runVisual(
    handle,
    MODEL,
    {
      type: 'bar',
      bindings: [
        { slot: 'x', role: 'axis', field: 'Region' },
        { slot: 'y', role: 'value', field: 'Amount' },
      ],
    },
    'Sales',
  );

  assert.deepEqual(data.categories, ['(blank)']);
});

test('two group columns read as one combined category', async () => {
  const handle = engineReturning([{ group_0: 'North', group_1: 'Q1', value_0: 7 }]);

  const data = await runVisual(
    handle,
    MODEL,
    {
      type: 'bar',
      bindings: [
        { slot: 'x', role: 'axis', field: 'Region' },
        { slot: 'x2', role: 'axis', field: 'Amount' },
        { slot: 'y', role: 'value', field: 'Amount' },
      ],
    },
    'Sales',
  );

  assert.deepEqual(data.categories, ['North · Q1']);
});

test('a visual with no value slot still reports the rows it found', async () => {
  const handle = engineReturning([{ group_0: 'North' }, { group_0: 'South' }]);

  const data = await runVisual(
    handle,
    MODEL,
    {
      type: 'bar',
      bindings: [{ slot: 'x', role: 'axis', field: 'Region' }],
    },
    'Sales',
  );

  assert.deepEqual(data.categories, ['North', 'South']);
  assert.deepEqual(data.series[0].values, [1, 1]);
});
