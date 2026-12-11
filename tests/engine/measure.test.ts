// Checking a measure.
//
// A measure is checked before it is saved, so that a formula that cannot
// be used is reported to the person who wrote it rather than to the
// engine later.
import '../../tests/loader.mjs';

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { checkMeasure, makeMeasure } from '../../expr/measure';
import type { Column } from '../../src/engine/model';

const COLUMNS = new Map<string, Map<string, Column>>([
  [
    'Sales',
    new Map<string, Column>([
      ['Amount', { name: 'Amount', type: 'number' }],
      ['Region', { name: 'Region', type: 'string' }],
    ]),
  ],
]);

test('a measure with a readable formula is accepted', () => {
  const check = checkMeasure('Total Sales', 'SUM(Sales.Amount)', COLUMNS);
  assert.equal(check.ok, true);
  assert.equal(check.message, undefined);
});

test('a measure without a name is refused', () => {
  const check = checkMeasure('', 'SUM(Sales.Amount)', COLUMNS);
  assert.equal(check.ok, false);
  assert.match(check.message ?? '', /name/);
});

test('a measure without a formula is refused', () => {
  const check = checkMeasure('Total Sales', '  ', COLUMNS);
  assert.equal(check.ok, false);
  assert.match(check.message ?? '', /formula/);
});

test('a formula that cannot be read is refused with the reason', () => {
  const check = checkMeasure('Broken', 'SUM(Sales.Amount', COLUMNS);
  assert.equal(check.ok, false);
  assert.match(check.message ?? '', /could not be read/);
});

test('a formula naming a column the model does not hold is refused', () => {
  const check = checkMeasure('Broken', 'SUM(Sales.Missing)', COLUMNS);
  assert.equal(check.ok, false);
  assert.match(check.message ?? '', /Missing/);
});

test('a formula naming a column with a space is accepted', () => {
  // The column names come from the file the user opened, so they can hold
  // anything the file held.
  const withSpace = new Map<string, Map<string, Column>>([
    [
      'Sales',
      new Map<string, Column>([
        ['Amount (EUR)', { name: 'Amount (EUR)', type: 'number' }],
      ]),
    ],
  ]);
  const check = checkMeasure('Total', 'SUM([Amount (EUR)])', withSpace);
  assert.equal(check.ok, true);
});

test('the measure is trimmed when it is made', () => {
  const measure = makeMeasure('  Total Sales  ', '  SUM(Sales.Amount)  ');
  assert.equal(measure.name, 'Total Sales');
  assert.equal(measure.expression, 'SUM(Sales.Amount)');
});
