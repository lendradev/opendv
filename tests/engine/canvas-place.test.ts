// Where a visual sits on the canvas.
//
// A visual covers the cells it spans, and a visual that covers another one
// hides it. A place on the canvas is therefore only free when every cell
// the visual would cover is free.
import '../../tests/loader.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nextFreeSpot } from '../../src/lib/report/canvas';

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

