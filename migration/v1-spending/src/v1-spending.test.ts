import { expect, onTestFinished, test } from 'bun:test';
import { createV1TestSource } from '@heynixie/v1-import/test-utils';
import { buildV1BudgetSQL } from './test-utils/build-v1-budget-sql.ts';
import type { V1BudgetRow } from './test-utils/build-v1-budget-sql.ts';
import { buildV1SearchCallsSQL } from './test-utils/build-v1-search-calls-sql.ts';
import { v1Spending } from './v1-spending.ts';

function setupTest(budgets: readonly V1BudgetRow[], searchDays: readonly string[] = []) {
  const acts: string[] = [];

  const v1 = createV1TestSource({
    records: [],
    extraSQL: [...buildV1BudgetSQL(budgets), ...buildV1SearchCallsSQL(searchDays)],
  });

  onTestFinished(() => {
    v1.close();
  });

  const importer = v1Spending();

  return {
    acts,
    check: () => importer.check(v1.source),
    convert: () =>
      importer.convert?.(v1.source, {
        act: (_role, operation) => {
          acts.push(operation);

          return Promise.resolve({ kind: 'done', value: null });
        },
      }),
  };
}

test('it sets nothing, and names each v1 budget that it dropped with the reason, one that v1 built in only once', async () => {
  const ctx = setupTest([
    { id: 'web.search-day', counts: 'tool:web.search', micros: 2_500_000, period: 'day' },
    { id: 'call-day', counts: 'tool:call', micros: 3_000_000, period: 'day' },
    { id: 'all-models', counts: 'spend', micros: 4_000_000, period: 'month' },
  ]);

  const report = await ctx.convert();

  const detail = 'dropped, because nixie shows costs and caps none: set a cap at the provider';

  const turnsDetail =
    'dropped if v1 had its spending stop on, because nixie limits no turns: a cap at the provider limits what they cost';

  const callsDetail =
    'dropped if v1 had voice on, because nixie shows costs and caps none: set a cap at the provider';

  expect({ acts: ctx.acts, report }).toStrictEqual({
    acts: [],
    report: {
      applied: [],
      pending: [],
      unrepresentable: [
        { what: 'budgets.all-models', detail },
        { what: 'budgets.audio.listen-day', detail },
        { what: 'budgets.audio.listen-month', detail },
        { what: 'budgets.call-day', detail },
        { what: 'budgets.call-month', detail: callsDetail },
        { what: 'budgets.image.draw-day', detail },
        { what: 'budgets.image.draw-month', detail },
        { what: 'budgets.web.search-day', detail },
        { what: 'budgets.web.search-month', detail },
        { what: 'search.daily_call_cap', detail },
        { what: 'models.limits.day.turns', detail: turnsDetail },
        { what: 'models.limits.month.turns', detail: turnsDetail },
      ],
      accounted: {
        budgets_in_force: {
          kind: 'rows',
          imported: 0,
          skipped: 0,
          pending: 0,
          unrepresentable: 3,
        },
        search_calls: {
          kind: 'rows',
          imported: 0,
          skipped: 0,
          pending: 0,
          unrepresentable: 0,
        },
      },
    },
  });
});

test("it names v1's built-in budgets and its limits on searches and turns from a v1 that set none, and accounts for the days v1 counted", async () => {
  const ctx = setupTest([], ['2026-11-02', '2026-11-03']);

  const report = await ctx.convert();

  expect(report).toStrictEqual({
    applied: [],
    pending: [],
    unrepresentable: [
      'budgets.audio.listen-day',
      'budgets.audio.listen-month',
      'budgets.call-day',
      'budgets.call-month',
      'budgets.image.draw-day',
      'budgets.image.draw-month',
      'budgets.web.search-day',
      'budgets.web.search-month',
      'search.daily_call_cap',
      'models.limits.day.turns',
      'models.limits.month.turns',
    ].map((what) => ({ what, detail: expect.stringMatching(/^dropped.* because /u) })),
    accounted: {
      budgets_in_force: {
        kind: 'rows',
        imported: 0,
        skipped: 0,
        pending: 0,
        unrepresentable: 0,
      },
      search_calls: { kind: 'rows', imported: 0, skipped: 2, pending: 0, unrepresentable: 0 },
    },
  });
});

test('it never refuses an import for a budget, which it drops anyway', async () => {
  const ctx = setupTest([
    { id: 'search-year', counts: 'tool:web.search', micros: 2_500_000, period: 'year' },
  ]);

  const refusals = await ctx.check();

  expect(refusals).toStrictEqual([]);
});
