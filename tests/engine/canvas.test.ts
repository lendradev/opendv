// The rules of the canvas.
//
// A visual covers the cells it spans, and a visual that covers another one
// hides it. A model that describes columns the engine no longer has makes
// every visual bound to one of them fail. These are the rules that keep the
// canvas and the model in step with what the engine holds.
import '../../tests/loader.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  bindingsWithout,
  nextFreeSpot,
  reconcileModel,
} from '../../src/lib/report/canvas';
import type { Model } from '../../src/engine/model';
import type { FieldDescriptor, VisualSpec } from '../../src/lib/visual/spec';

const MODEL: Model = {
  tables: [
    {
      name: 'same',
      columns: [
        { name: 'Alpha', type: 'string' },
        { name: 'Beta', type: 'number' },
      ],
    },
  ],
  relationships: [],
  measures: [],
  calculatedColumns: [],
};

test('the first visual goes into the top left corner', () => {
  assert.deepEqual(nextFreeSpot([], 3, 2), { column: 1, row: 1 });
});

test('a place is only free when the whole visual fits there', () => {
  // A visual that is three columns wide cannot start at column 2 when
  // another one already covers columns 2 to 4: it would cover it.
  const existing = [{ column: 2, row: 1, width: 3, height: 2 }];
  const spot = nextFreeSpot(existing, 3, 2);
  assert.ok(
    spot.column + 3 - 1 <= 2 || spot.row > 2,
    `a visual at column ${spot.column} row ${spot.row} covers the one at column 2 row 1`,
  );
});

test('two visuals do not cover each other when one is added', () => {
  const first = { column: 1, row: 1, width: 3, height: 2 };
  const spot = nextFreeSpot([first], 3, 2);
  const overlaps =
    spot.column < first.column + first.width &&
    spot.column + 3 > first.column &&
    spot.row < first.row + first.height &&
    spot.row + 2 > first.row;
  assert.equal(overlaps, false, 'the new visual covers the one that is there');
});

test('a visual that is moved to the right is not covered either', () => {
  const first = { column: 2, row: 1, width: 3, height: 2 };
  const spot = nextFreeSpot([first], 3, 2);
  const overlaps =
    spot.column < first.column + first.width &&
    spot.column + 3 > first.column &&
    spot.row < first.row + first.height &&
    spot.row + 2 > first.row;
  assert.equal(overlaps, false, 'the new visual covers the one that is there');
});

test('a file read under a name the model holds replaces that table', () => {
  const model = reconcileModel(MODEL, [
    { name: 'same', columns: [{ name: 'Gamma', type: 'string' }] },
  ]);
  assert.equal(model.tables.length, 1);
  assert.deepEqual(
    model.tables[0].columns.map((column) => column.name),
    ['Gamma'],
  );
});

test('a table the file does not name is kept', () => {
  const model = reconcileModel(
    {
      ...MODEL,
      tables: [...MODEL.tables, { name: 'other', columns: [{ name: 'X', type: 'number' }] }],
    },
    [{ name: 'same', columns: [{ name: 'Gamma', type: 'string' }] }],
  );
  assert.deepEqual(
    model.tables.map((table) => table.name).sort(),
    ['other', 'same'],
  );
});

test('a relationship on a column that is gone is dropped', () => {
  const model = reconcileModel(
    {
      ...MODEL,
      tables: [
        ...MODEL.tables,
        { name: 'other', columns: [{ name: 'X', type: 'number' }] },
      ],
      relationships: [
        {
          name: 'link',
          fromTable: 'same',
          fromColumn: 'Beta',
          toTable: 'other',
          toColumn: 'X',
          cardinality: 'many-to-one',
          crossFilter: 'single',
        },
      ],
    },
    [{ name: 'same', columns: [{ name: 'Gamma', type: 'string' }] }],
  );
  assert.equal(model.relationships.length, 0);
});

test('a relationship between columns that are still there is kept', () => {
  const model = reconcileModel(
    {
      ...MODEL,
      tables: [
        ...MODEL.tables,
        { name: 'other', columns: [{ name: 'X', type: 'number' }] },
      ],
      relationships: [
        {
          name: 'link',
          fromTable: 'same',
          fromColumn: 'Beta',
          toTable: 'other',
          toColumn: 'X',
          cardinality: 'many-to-one',
          crossFilter: 'single',
        },
      ],
    },
    [{ name: 'same', columns: [{ name: 'Beta', type: 'number' }] }],
  );
  assert.equal(model.relationships.length, 1);
});

test('a binding on a column that is gone is let go', () => {
  const spec: VisualSpec = {
    type: 'bar',
    bindings: [
      { slot: 'x', role: 'axis', field: 'same.Alpha' },
      { slot: 'y', role: 'value', field: 'same.Beta' },
    ],
  };
  const fields: FieldDescriptor[] = [
    { name: 'Gamma', table: 'same', kind: 'column', type: 'string' },
  ];
  assert.deepEqual(bindingsWithout(spec, fields), []);
});

test('a binding on a column that is still there is kept', () => {
  const spec: VisualSpec = {
    type: 'bar',
    bindings: [{ slot: 'x', role: 'axis', field: 'same.Gamma' }],
  };
  const fields: FieldDescriptor[] = [
    { name: 'Gamma', table: 'same', kind: 'column', type: 'string' },
  ];
  assert.equal(bindingsWithout(spec, fields).length, 1);
});

test('a binding on a measure is kept', () => {
  const spec: VisualSpec = {
    type: 'bar',
    bindings: [{ slot: 'y', role: 'value', field: 'Total' }],
  };
  const fields: FieldDescriptor[] = [
    { name: 'Total', table: '', kind: 'measure', type: 'number' },
  ];
  assert.equal(bindingsWithout(spec, fields).length, 1);
});
