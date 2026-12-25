import { expect, onTestFinished, test } from 'bun:test';
import type { ConversionResult } from '@heynixie/v1-import/extension';
import { createV1TestSource } from '@heynixie/v1-import/test-utils';
import { buildV1BudgetSQL } from './test-utils/build-v1-budget-sql.ts';
import type { V1BudgetRow } from './test-utils/build-v1-budget-sql.ts';
import { v1Spending } from './v1-spending.ts';

function setupTest(budgets: readonly V1BudgetRow[]) {
  const acts: unknown[] = [];

  const v1 = createV1TestSource({
    records: [],
    extraSQL: buildV1BudgetSQL(budgets),
  });

  onTestFinished(() => {
    v1.close();
  });

  const importer = v1Spending();

  return {
    acts,
    check: () => importer.check(v1.source),
    convert: (answer?: ConversionResult) =>
      importer.convert?.(v1.source, {
        act: (role, operation, input) => {
          acts.push({ role, operation, input });

          return Promise.resolve(answer ?? { kind: 'done', value: null });
        },
      }),
  };
}

test('it sets the allowance of each paid tool that v1 had a budget for', async () => {
  const ctx = setupTest([
    { id: 'search-day', counts: 'tool:web.search', micros: 2_500_000, period: 'day' },
    { id: 'draw-week', counts: 'tool:image.draw', micros: 1_000_000, period: 'week' },
    { id: 'call-day', counts: 'tool:call', micros: 3_000_000, period: 'day' },
  ]);

  const report = await ctx.convert();

  expect({ acts: ctx.acts, accounted: report?.accounted }).toStrictEqual({
    acts: [
      {
        role: 'owner',
        operation: 'spending.set-allowance',
        input: { tool: 'images.draw', period: 'week', dollars: 1 },
      },
      {
        role: 'owner',
        operation: 'spending.set-allowance',
        input: { tool: 'web.search', period: 'day', dollars: 2.5 },
      },
      {
        role: 'owner',
        operation: 'spending.set-allowance',
        input: { tool: 'calls.minute', period: 'day', dollars: 3 },
      },
    ],
    accounted: {
      budgets_in_force: {
        kind: 'rows',
        imported: 3,
        skipped: 0,
        pending: 0,
        unrepresentable: 0,
      },
    },
  });
});

test('it leaves a budget for recordings behind, and says that it was dropped', async () => {
  const ctx = setupTest([
    { id: 'listen-month', counts: 'tool:audio.listen', micros: 9_000_000, period: 'month' },
  ]);

  const report = await ctx.convert();

  expect({ acts: ctx.acts, report }).toStrictEqual({
    acts: [],
    report: {
      applied: [],
      pending: [],
      unrepresentable: [
        {
          what: 'budgets.listen-month',
          detail: 'dropped: v2 never stops a question about a recording for what it costs',
        },
      ],
      accounted: {
        budgets_in_force: {
          kind: 'rows',
          imported: 0,
          skipped: 0,
          pending: 0,
          unrepresentable: 1,
        },
      },
    },
  });
});

test('it takes the lowest of two budgets of one tool and period, and names each budget it leaves', async () => {
  const ctx = setupTest([
    { id: 'high', counts: 'tool:web.search', micros: 8_000_000, period: 'day' },
    { id: 'low', counts: 'tool:web.search', micros: 1_000_000, period: 'day' },
    { id: 'all-models', counts: 'spend', micros: 4_000_000, period: 'day' },
    { id: 'kettle', counts: 'tool:kettle.boil', micros: 4_000_000, period: 'day' },
  ]);

  const report = await ctx.convert();

  expect(report).toStrictEqual({
    applied: [{ what: 'budgets.low', detail: 'the allowance of web.search for a day' }],
    pending: [],
    unrepresentable: [
      {
        what: 'budgets.all-models',
        detail: 'v2 sets no cap on model spending: set one at the provider',
      },
      { what: 'budgets.kettle', detail: 'v2 has no paid tool for tool:kettle.boil' },
      {
        what: 'budgets.high',
        detail: 'left out, because the budget low of the same tool is lower',
      },
    ],
    accounted: {
      budgets_in_force: {
        kind: 'rows',
        imported: 1,
        skipped: 0,
        pending: 0,
        unrepresentable: 3,
      },
    },
  });
});

test.each([
  { answer: { kind: 'asked', questionShortID: 'q7' }, pending: 1, unrepresentable: 0 },
  { answer: { kind: 'refused', detail: 'no such tool' }, pending: 0, unrepresentable: 1 },
] as const)('it reports an allowance that ends as $answer.kind', async (row) => {
  const ctx = setupTest([
    { id: 'search-day', counts: 'tool:web.search', micros: 2_500_000, period: 'day' },
  ]);

  const report = await ctx.convert(row.answer);

  expect(report).toMatchObject({
    applied: [],
    accounted: {
      budgets_in_force: { imported: 0, pending: row.pending, unrepresentable: row.unrepresentable },
    },
  });
});

test('it refuses a budget whose period it does not know', async () => {
  const ctx = setupTest([
    { id: 'search-year', counts: 'tool:web.search', micros: 2_500_000, period: 'year' },
  ]);

  const refusals = await ctx.check();

  expect(refusals.map((refusal) => refusal.code)).toStrictEqual(['v1-budgets-unreadable']);
});
