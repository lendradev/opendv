// Reading Arrow values as plain JavaScript.
//
// The engine speaks Arrow. A chart wants a number. The test covers the
// values the engine actually produces: a sum over whole numbers comes back
// as a 128-bit decimal, which is an object rather than a number.
import '../../tests/loader.mjs';

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { util } from 'apache-arrow';

import { plainValue, tableToRows } from '../../src/lib/engine/arrow';

const ARROW_DECIMAL = 7;

/**
 * Builds the 128-bit decimal Arrow produces for a whole number.
 *
 * The real Arrow type is used rather than a stand-in, so the test fails if
 * the way the value is read ever stops matching the way it is produced.
 */
function decimal(digits: bigint): unknown {
  const bytes = new Uint8Array(16);
  let rest = digits;
  for (let index = 0; index < 8; index += 1) {
    bytes[index] = Number(rest & 0xffn);
    rest >>= 8n;
  }
  return util.BN.decimal(bytes);
}

test('a decimal sum is read as the number it stands for', () => {
  const value = plainValue(decimal(131000n), {
    name: 'value_0',
    type: { typeId: ARROW_DECIMAL, scale: 0 },
  });

  assert.equal(value, 131000);
});

test('a decimal keeps its decimal places', () => {
  const value = plainValue(decimal(1055n), {
    name: 'value_0',
    type: { typeId: ARROW_DECIMAL, scale: 2 },
  });

  assert.equal(value, 10.55);
});

test('a missing value stays missing rather than becoming a zero', () => {
  assert.equal(
    plainValue(null, { name: 'value_0', type: { typeId: ARROW_DECIMAL, scale: 0 } }),
    null,
  );
  assert.equal(
    plainValue(undefined, { name: 'value_0', type: { typeId: ARROW_DECIMAL, scale: 0 } }),
    null,
  );
});

test('a value too large for a number is left out rather than rounded', () => {
  const tooLarge = {
    [Symbol.for('isArrowBigNum')]: true,
    valueOf() {
      throw new TypeError('9007199254740993000 is not safe to convert to a number.');
    },
  };

  const value = plainValue(tooLarge, {
    name: 'value_0',
    type: { typeId: ARROW_DECIMAL, scale: 0 },
  });

  assert.equal(value, null);
});

test('a plain value is handed over untouched', () => {
  assert.equal(
    plainValue('North', { name: 'group_0', type: { typeId: 5 } }),
    'North',
  );
  assert.equal(
    plainValue(42, { name: 'group_0', type: { typeId: 2 } }),
    42,
  );
});

test('a table is read row by row', () => {
  const table = {
    numRows: 2,
    schema: {
      fields: [
        { name: 'group_0', type: { typeId: 5 } },
        { name: 'value_0', type: { typeId: ARROW_DECIMAL, scale: 0 } },
      ],
    },
    get(index: number) {
      return index === 0
        ? { group_0: 'North', value_0: decimal(48200n) }
        : { group_0: 'South', value_0: decimal(31500n) };
    },
  };

  assert.deepEqual(tableToRows(table), [
    { group_0: 'North', value_0: 48200 },
    { group_0: 'South', value_0: 31500 },
  ]);
});
