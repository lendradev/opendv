// Turning a JSON file into a table.
//
// The engine reads a JSON file through an extension that is fetched from
// another host, and this application makes no connection to any host but
// its own. So a JSON file is turned into CSV here, in the tab, and the
// engine reads that.
//
// These tests check the conversion itself, because it is the part that can
// be wrong quietly: a file that is not a table has to be refused rather
// than turned into something that looks like one.

import '../../tests/loader.mjs';

import { test } from "node:test";
import assert from "node:assert/strict";

import { jsonToCsv } from "../../src/lib/report/json-table";

test("a JSON array of objects becomes a table", () => {
  const table = jsonToCsv(
    JSON.stringify([
      { Region: "North", Amount: 48200 },
      { Region: "South", Amount: 31500 },
    ]),
  );
  assert.ok(table);
  assert.deepEqual(table.columns, ["Region", "Amount"]);
  assert.equal(table.lines.length, 3);
  assert.equal(table.lines[0], "Region,Amount");
  assert.equal(table.lines[1], "North,48200");
});

test("a column that only some rows have is still a column", () => {
  const table = jsonToCsv(
    JSON.stringify([
      { Region: "North", Amount: 1 },
      { Region: "South" },
      { Region: "East", Amount: 3 },
    ]),
  );
  assert.ok(table);
  assert.deepEqual(table.columns, ["Region", "Amount"]);
  assert.equal(table.lines[2], "South,");
});

test("a file that is not an array of objects is not a table", () => {
  assert.equal(jsonToCsv(JSON.stringify({ Region: "North" })), null);
  assert.equal(jsonToCsv(JSON.stringify([1, 2, 3])), null);
  assert.equal(jsonToCsv(JSON.stringify([])), null);
  assert.equal(jsonToCsv("not json at all"), null);
  assert.equal(jsonToCsv(JSON.stringify([[1, 2]])), null);
});

test("a value that holds a comma is quoted", () => {
  const table = jsonToCsv(
    JSON.stringify([{ Region: "North, South", Amount: 1 }]),
  );
  assert.ok(table);
  assert.equal(table.lines[1], '"North, South",1');
});

test("a value that holds a quote is quoted and doubled", () => {
  const table = jsonToCsv(JSON.stringify([{ Region: 'the "north"', Amount: 1 }]));
  assert.ok(table);
  assert.equal(table.lines[1], '"the ""north""",1');
});

test("a value that would be read as a formula is quoted", () => {
  const table = jsonToCsv(
    JSON.stringify([{ Region: "=SUM(A1:A9)", Amount: 1 }]),
  );
  assert.ok(table);
  assert.equal(table.lines[1], '"=SUM(A1:A9)",1');
});

test("a negative number is not quoted", () => {
  const table = jsonToCsv(JSON.stringify([{ Amount: -42.5 }]));
  assert.ok(table);
  assert.equal(table.lines[1], "-42.5");
});

test("a value that is not text is kept as JSON", () => {
  const table = jsonToCsv(
    JSON.stringify([{ Tags: ["a", "b"], Meta: { x: 1 }, Amount: 1 }]),
  );
  assert.ok(table);
  assert.equal(table.lines[1], '"[""a"",""b""]","{""x"":1}",1');
});

test("a null value is an empty cell", () => {
  const table = jsonToCsv(JSON.stringify([{ Region: null, Amount: 1 }]));
  assert.ok(table);
  assert.equal(table.lines[1], ",1");
});
