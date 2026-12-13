// The history of a report.
//
// A change can be taken back, and a change taken back can be made again.
// The history is tested on its own, because it is the part that has to be
// right about what a change is.
import '../../tests/loader.mjs';

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { History, sameState, type ReportState } from '../../src/lib/report/history';
import type { Model } from '../../src/engine/model';

const MODEL: Model = {
  tables: [{ name: 'Sales', columns: [{ name: 'Amount', type: 'number' }] }],
  relationships: [],
  measures: [],
  calculatedColumns: [],
};

/** A report with one visual bound to one field. */
function stateWith(field: string): ReportState {
  return {
    model: MODEL,
    visuals: [
      {
        id: 'one',
        spec: {
          type: 'bar',
          bindings: [{ slot: 'y', role: 'value', field }],
        },
        column: 1,
        row: 1,
        width: 3,
        height: 2,
      },
    ],
    fields: [],
    filters: [],
    sources: {},
  };
}

test('a fresh history has nothing to take back', () => {
  const history = new History();
  assert.equal(history.canUndo(), false);
  assert.equal(history.canRedo(), false);
  assert.equal(history.undo(), null);
  assert.equal(history.redo(), null);
});

test('a change can be taken back', () => {
  const history = new History();
  history.record(stateWith('Amount'));
  history.record(stateWith('Quantity'));
  assert.equal(history.canUndo(), true);

  const restored = history.undo();
  assert.equal(restored?.visuals[0].spec.bindings[0].field, 'Amount');
});

test('a change taken back can be made again', () => {
  const history = new History();
  history.record(stateWith('Amount'));
  history.record(stateWith('Quantity'));
  history.undo();

  assert.equal(history.canRedo(), true);
  const again = history.redo();
  assert.equal(again?.visuals[0].spec.bindings[0].field, 'Quantity');
});

test('a change made after taking one back clears what could be made again', () => {
  const history = new History();
  history.record(stateWith('Amount'));
  history.record(stateWith('Quantity'));
  history.undo();
  history.record(stateWith('Total'));

  assert.equal(history.canRedo(), false);
  assert.equal(history.redo(), null);
});

test('a change that leaves the report as it was is not recorded', () => {
  const history = new History();
  const state = stateWith('Amount');
  history.record(state);
  // The same report, made again. A report is compared through what it
  // says, so a report that says the same thing is the same report.
  history.record(stateWith('Amount'));
  assert.equal(history.canUndo(), false);
});

test('the result of running a query is not a change', () => {
  // The state of a visual holds the result of its query, and the result
  // changes every time the query is run. The report is compared through
  // what it says, so running a query is not a change the user made.
  const left = stateWith('Amount');
  const right = stateWith('Amount');
  assert.equal(sameState(left, right), true);
});

test('two reports that say different things are not the same', () => {
  assert.equal(sameState(stateWith('Amount'), stateWith('Quantity')), false);
});

test('a report that lost its file is not the report it was', () => {
  // The files belong to the report. A report that remembers its model but
  // not its data describes tables the engine no longer holds, so the two
  // are different reports.
  const left = stateWith('Amount');
  const right = {
    ...stateWith('Amount'),
    sources: { sales: { kind: 'csv' as const, text: 'Region,Amount' } },
  };
  assert.equal(sameState(left, right), false);
});

test('the history does not grow for ever', () => {
  const history = new History();
  for (let index = 0; index < 200; index += 1) {
    history.record(stateWith(`Field${index}`));
  }
  // Every step can be taken back, but only the ones that are kept.
  let taken = 0;
  while (history.canUndo()) {
    history.undo();
    taken += 1;
  }
  assert.ok(taken <= 50, `the history should be bounded, took ${taken} steps`);
});
test('a report that holds nothing is not a step that can be taken back', () => {
  // A page that opens reads its report back asynchronously, so the first
  // thing it records is a report that holds nothing. A step back to that
  // empties the report and writes the emptiness down, so it is never
  // recorded.
  const history = new History();
  history.record({ ...stateWith('Amount'), model: null });
  assert.equal(history.canUndo(), false);
  assert.equal(history.canRedo(), false);
});
test('a step back from a report that was read does not empty it', () => {
  const history = new History();
  history.record({ ...stateWith('Amount'), model: null });
  history.record(stateWith('Amount'));
  assert.equal(history.canUndo(), false, 'the empty state must not be a step');
  assert.equal(history.undo(), null);
});
