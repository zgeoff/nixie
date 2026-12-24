import { expect, onTestFinished, test } from 'bun:test';
import { createV1TestSource } from '@heynixie/v1-import/test-utils';
import { buildV1BudgetSQL } from './build-v1-budget-sql.ts';

test('#buildV1BudgetSQL makes the table with a row per budget', () => {
  const v1 = createV1TestSource({
    records: [],
    extraSQL: buildV1BudgetSQL([
      { id: 'search-day', counts: 'tool:web.search', micros: 2_500_000, period: 'day' },
    ]),
  });

  onTestFinished(() => {
    v1.close();
  });

  expect(v1.source.all('select * from budgets_in_force')).toStrictEqual([
    {
      budget_id: 'search-day',
      counts: 'tool:web.search',
      limit_micros: 2_500_000,
      period: 'day',
      hash: 'plum',
      updated_sequence: 1,
    },
  ]);
});
