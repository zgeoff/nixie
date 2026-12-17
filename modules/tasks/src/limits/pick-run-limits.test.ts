import { expect, test } from 'bun:test';
import { pickRunLimits } from './pick-run-limits.ts';

test.each([
  {
    title: 'the current default for a meter the job left out',
    job: { turns: null, dollars: null },
    bounds: { default: { turns: 40, dollars: 2 }, max: { turns: null, dollars: null } },
    isPriced: true,
    expected: { kind: 'limits', limits: { turns: 40, dollars: 2 } },
  },
  {
    title: 'a limit the job named, though the default is wider',
    job: { turns: 10, dollars: 1 },
    bounds: { default: { turns: 40, dollars: 2 }, max: { turns: null, dollars: null } },
    isPriced: true,
    expected: { kind: 'limits', limits: { turns: 10, dollars: 1 } },
  },
  {
    title: 'the current max in place of a wider limit the job named',
    job: { turns: 80, dollars: 4 },
    bounds: { default: { turns: null, dollars: null }, max: { turns: 50, dollars: 3 } },
    isPriced: true,
    expected: { kind: 'limits', limits: { turns: 50, dollars: 3 } },
  },
  {
    title: 'no limit for a meter with no limit and no default',
    job: { turns: null, dollars: null },
    bounds: { default: { turns: null, dollars: null }, max: { turns: 50, dollars: null } },
    isPriced: false,
    expected: { kind: 'limits', limits: { turns: null, dollars: null } },
  },
  {
    title: "a wait for prices for a job's own dollar limit",
    job: { turns: null, dollars: 1 },
    bounds: { default: { turns: 40, dollars: null }, max: { turns: null, dollars: null } },
    isPriced: false,
    expected: { kind: 'unpriced' },
  },
  {
    title: 'a wait for prices for a default dollar limit',
    job: { turns: 10, dollars: null },
    bounds: { default: { turns: null, dollars: 2 }, max: { turns: null, dollars: null } },
    isPriced: false,
    expected: { kind: 'unpriced' },
  },
])('#pickRunLimits gives $title', (row) => {
  expect(pickRunLimits(row.job, { ...row.bounds, isPriced: row.isPriced })).toStrictEqual(
    row.expected,
  );
});
