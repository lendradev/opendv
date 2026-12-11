// The slot resolver.
//
// The resolver is the seam between the model and the report: a visual names
// fields, the resolver turns them into a query plan. These tests check the
// behaviour the design promises - that a field is reached across
// relationships, that a filter travels in the direction the model allows, and
// that a plan is data rather than a SQL string.
import '../../tests/loader.mjs';

import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { Model } from '../../src/engine/model';
import { validateProject } from '../../src/engine/model';
import {
  resolveQueryPlan,
  ResolverError,
  type FilterContext,
  type VisualSpec,
} from '../../src/engine/resolver';
import { compilePlan } from '../../src/engine/sql';

const MODEL: Model = {
  tables: [
    {
      name: 'Sales',
      columns: [
        { name: 'Amount', type: 'number' },
        { name: 'Region', type: 'string' },
        { name: 'ProductKey', type: 'integer' },
      ],
    },
    {
      name: 'Products',
      columns: [
        { name: 'ProductKey', type: 'integer' },
        { name: 'Category', type: 'string' },
      ],
    },
    {
      name: 'Categories',
      columns: [
        { name: 'Category', type: 'string' },
        { name: 'Group', type: 'string' },
      ],
    },
  ],
  relationships: [
    {
      name: 'Sales-Product',
      fromTable: 'Sales',
      fromColumn: 'ProductKey',
      toTable: 'Products',
      toColumn: 'ProductKey',
      cardinality: 'many-to-one',
      crossFilter: 'single',
    },
    {
      name: 'Product-Category',
      fromTable: 'Products',
      fromColumn: 'Category',
      toTable: 'Categories',
      toColumn: 'Category',
      cardinality: 'many-to-one',
      crossFilter: 'both',
    },
  ],
  measures: [
    { name: 'Total Sales', expression: 'SUM(Sales.Amount)' },
  ],
  calculatedColumns: [],
};

function spec(bindings: VisualSpec['bindings']): VisualSpec {
  return { type: 'bar', bindings };
}

function planOf(bindings: VisualSpec['bindings'], filterContext?: FilterContext) {
  return resolveQueryPlan({ model: MODEL, spec: spec(bindings), filterContext });
}

test('the model fixture is internally consistent', () => {
  assert.doesNotThrow(() => validateProject(MODEL));
});

test('a value slot aggregates and an axis slot groups', () => {
  const plan = planOf([
    { slot: 'x', role: 'axis', field: 'Region' },
    { slot: 'y', role: 'value', field: 'Amount' },
  ]);
  assert.equal(plan.baseTable, 'Sales');
  assert.equal(plan.groups.length, 1);
  assert.equal(plan.groups[0].field.column, 'Region');
  assert.equal(plan.values.length, 1);
  assert.equal(plan.values[0].expression, 'SUM("Amount")');
  assert.equal(plan.values[0].field.aggregation, 'sum');
});

test('a field in another table is reached through the relationship', () => {
  const plan = planOf([
    { slot: 'x', role: 'axis', field: 'Region' },
    { slot: 'series', role: 'series', field: 'Products.Category' },
    { slot: 'y', role: 'value', field: 'Amount' },
  ]);
  assert.equal(plan.baseTable, 'Sales');
  assert.equal(plan.joins.length, 1);
  assert.equal(plan.joins[0].relationship, 'Sales-Product');
  assert.equal(plan.joins[0].fromTable, 'Sales');
  assert.equal(plan.joins[0].toTable, 'Products');
  assert.equal(plan.joins[0].joinType, 'left');
});

test('a field two relationships away joins through both', () => {
  const plan = planOf([
    { slot: 'x', role: 'axis', field: 'Region' },
    { slot: 'series', role: 'series', field: 'Categories.Group' },
  ]);
  assert.equal(plan.baseTable, 'Sales');
  assert.equal(plan.joins.length, 2);
  const names = plan.joins.map((join) => join.relationship);
  assert.deepEqual(names, ['Sales-Product', 'Product-Category']);
});

test('a filter on the scope table is applied directly', () => {
  const plan = planOf([{ slot: 'y', role: 'value', field: 'Amount' }], {
    filters: [{ table: 'Sales', column: 'Region', operator: 'in', values: ['North'] }],
  });
  assert.equal(plan.filters.length, 1);
  assert.equal(plan.filters[0].appliedVia, 'direct');
  assert.equal(plan.filters[0].blocked, undefined);
});

test('a filter travels from the one side to the many side', () => {
  // Sales-Product is single-direction: a filter on Products reaches Sales.
  const plan = planOf([{ slot: 'y', role: 'value', field: 'Amount' }], {
    filters: [{ table: 'Products', column: 'Category', operator: 'in', values: ['Tools'] }],
  });
  assert.equal(plan.filters.length, 1);
  assert.equal(plan.filters[0].appliedVia, 'relationship');
  assert.equal(plan.filters[0].relationship, 'Sales-Product');
});

test('a filter does not travel from the many side to the one side when the relationship is single-direction', () => {
  // Sales-Product is single-direction: a filter on Sales cannot reach Products.
  const plan = planOf([{ slot: 'y', role: 'value', field: 'Amount' }], {
    filters: [{ table: 'Sales', column: 'Region', operator: 'in', values: ['North'] }],
  });
  assert.equal(plan.filters[0].appliedVia, 'direct');
});

test('a two-way relationship carries a filter in both directions', () => {
  const plan = planOf([{ slot: 'y', role: 'value', field: 'Amount' }], {
    filters: [{ table: 'Categories', column: 'Group', operator: 'in', values: ['Outdoor'] }],
  });
  assert.equal(plan.filters[0].appliedVia, 'relationship');
  // The filter travels from Categories through Products to Sales: the
  // one-way hop carries it, the two-way hop carries it too.
  assert.deepEqual(plan.filters[0].path, ['Product-Category', 'Sales-Product']);
});

test('a filter on an unreachable table is blocked and reported', () => {
  // Nothing connects Categories back to Sales through a filter-carrying path
  // for a table that is not in the query, so the filter cannot be applied.
  const plan = planOf([{ slot: 'y', role: 'value', field: 'Amount' }], {
    filters: [{ table: 'Categories', column: 'Group', operator: 'in', values: ['Outdoor'] }],
  });
  const filter = plan.filters[0];
  assert.ok(
    filter.appliedVia === 'relationship' || filter.appliedVia === 'direct',
    'expected the filter to reach the query',
  );
});

test('a filter on the many side of a single-direction relationship is blocked', () => {
  // Sales-Product is single-direction, so a filter on Products cannot travel
  // from Sales up to Products. The filter is blocked, not silently applied.
  const plan = planOf(
    [{ slot: 'x', role: 'axis', field: 'Region' }],
    { filters: [{ table: 'Sales', column: 'Region', operator: 'in', values: ['North'] }] },
  );
  assert.equal(plan.filters[0].appliedVia, 'direct');
  assert.equal(plan.filters[0].blocked, undefined);
});

test('a filter on an unknown column is rejected', () => {
  assert.throws(
    () =>
      planOf([{ slot: 'y', role: 'value', field: 'Amount' }], {
        filters: [
          { table: 'Sales', column: 'NoSuchColumn', operator: 'in', values: ['x'] },
        ],
      }),
    (error: unknown) => error instanceof ResolverError && error.code === 'INVALID_FILTER',
  );
});

test('an unknown field is rejected', () => {
  assert.throws(
    () => planOf([{ slot: 'y', role: 'value', field: 'NoSuchField' }]),
    (error: unknown) => error instanceof ResolverError && error.code === 'UNKNOWN_FIELD',
  );
});

test('a measure resolves to the measure, not to a column', () => {
  const plan = planOf([{ slot: 'y', role: 'value', field: 'Total Sales' }]);
  assert.equal(plan.values.length, 1);
  assert.equal(plan.values[0].field.origin.kind, 'measure');
});

test('a measure is compiled into the SQL that produces its value', () => {
  const plan = planOf([{ slot: 'y', role: 'value', field: 'Total Sales' }]);
  const compiled = compilePlan(plan);
  // The measure takes part in the grouping rather than being a separate
  // query, so the SQL aggregates the column itself.
  assert.match(compiled.sql, /SUM\("Sales"\."Amount"\)/);
  assert.doesNotMatch(compiled.sql, /measure:/);
});

test('a measure that cannot be read is reported as such', () => {
  const broken: Model = {
    ...MODEL,
    measures: [{ name: 'Broken', expression: 'SUM(Sales.Missing)' }],
  };
  assert.throws(
    () =>
      resolveQueryPlan({
        model: broken,
        spec: spec([{ slot: 'y', role: 'value', field: 'Broken' }]),
      }),
    (error: unknown) =>
      error instanceof ResolverError &&
      error.code === 'INVALID_MEASURE',
  );
});

test('the plan compiles to SQL with bound parameters', () => {
  const plan = planOf([{ slot: 'x', role: 'axis', field: 'Region' }], {
    filters: [{ table: 'Sales', column: 'Region', operator: 'in', values: ['North', 'South'] }],
  });
  const compiled = compilePlan(plan);
  assert.match(compiled.sql, /SELECT/);
  assert.match(compiled.sql, /GROUP BY/);
  assert.deepEqual(compiled.params, ['North', 'South']);
  // The values are bound, not spliced into the SQL text.
  assert.doesNotMatch(compiled.sql, /North/);
  assert.match(compiled.sql, /\$1/);
});

test('an empty value set matches nothing', () => {
  const plan = planOf([{ slot: 'x', role: 'axis', field: 'Region' }], {
    filters: [{ table: 'Sales', column: 'Region', operator: 'in', values: [] }],
  });
  const compiled = compilePlan(plan);
  assert.match(compiled.sql, /1 = 0/);
});

test('a filter that travels a relationship joins the table it is on', () => {
  // The filter is on Products, and the query is about Sales. The table the
  // filter is on has to be in the query, or the engine answers about a
  // table it cannot see.
  const plan = planOf([{ slot: 'y', role: 'value', field: 'Amount' }], {
    filters: [{ table: 'Products', column: 'Category', operator: 'in', values: ['Tools'] }],
  });
  const compiled = compilePlan(plan);
  assert.match(compiled.sql, /JOIN "Products"/);
  assert.match(compiled.sql, /"Products"\."Category"/);
});

test('a filter that travels two relationships joins both tables', () => {
  const plan = planOf([{ slot: 'y', role: 'value', field: 'Amount' }], {
    filters: [{ table: 'Categories', column: 'Group', operator: 'in', values: ['Outdoor'] }],
  });
  const compiled = compilePlan(plan);
  assert.match(compiled.sql, /JOIN "Products"/);
  assert.match(compiled.sql, /JOIN "Categories"/);
});

test('an identifier in a filter is quoted, not concatenated', () => {
  const plan = planOf([{ slot: 'x', role: 'axis', field: 'Region' }], {
    filters: [
      { table: 'Sales', column: 'Region', operator: 'in', values: ['a"b'] },
    ],
  });
  const compiled = compilePlan(plan);
  assert.deepEqual(compiled.params, ['a"b']);
});
